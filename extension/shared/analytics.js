import { ACTIVE_STATUSES, APPLICATION_STATUSES, RESPONSE_STATUSES } from './constants.js';
import { daysSince, midpoint, monthKey, slugText } from './utils.js';

const NO_RESPONSE_STATUSES = new Set(['applied', 'followed_up', 'ghosted']);

const STOPWORDS = new Set([
  'and',
  'the',
  'for',
  'with',
  'senior',
  'junior',
  'staff',
  'principal',
  'engineer',
  'developer',
  'manager',
  'remote',
  'hybrid',
  'onsite',
  'role',
  'job'
]);

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday'
];

const TIME_BANDS = [
  { label: 'Morning', start: 6, end: 10 },
  { label: 'Midday', start: 11, end: 14 },
  { label: 'Afternoon', start: 15, end: 17 },
  { label: 'Evening', start: 18, end: 21 },
  { label: 'Late', start: 22, end: 5 }
];

export function computeAnalytics(applications = [], options = {}) {
  const now = options.now || new Date();
  const followUpAfterDays = options.followUpAfterDays ?? 7;
  const staleAfterDays = options.staleAfterDays ?? 21;
  const total = applications.length;
  const byStatus = countBy(applications, (application) => application.status || 'applied');
  const responded = applications.filter((application) => RESPONSE_STATUSES.has(application.status)).length;
  const active = applications.filter((application) => ACTIVE_STATUSES.has(application.status)).length;
  const responseRate = total ? roundPercent(responded / total) : 0;

  const followUpsDue = applications.filter((application) => (
    application.status === 'applied'
    && daysSince(application.appliedAt, now) >= followUpAfterDays
  ));

  const staleApplications = applications.filter((application) => (
    ACTIVE_STATUSES.has(application.status)
    && daysSince(application.appliedAt, now) >= staleAfterDays
  ));

  const salaryMidpoints = applications
    .map((application) => midpoint(application.salaryMin, application.salaryMax))
    .filter((value) => value != null);

  const analytics = {
    total,
    active,
    responded,
    responseRate,
    byStatus,
    funnel: APPLICATION_STATUSES.map((status) => ({
      status,
      count: byStatus[status] || 0,
      percentage: total ? roundPercent((byStatus[status] || 0) / total) : 0
    })),
    bySource: summarizeSources(applications),
    monthlyVelocity: summarizeMonths(applications),
    salary: summarizeSalary(salaryMidpoints),
    topLocations: topCounts(applications, (application) => application.companyLocation || 'Unspecified', 8),
    topCompanies: topCounts(applications, (application) => application.company || 'Unspecified', 8),
    topKeywords: summarizeKeywords(applications),
    variantPerformance: {
      resume: summarizeVariantPerformance(applications, 'resumeVariant'),
      coverLetter: summarizeVariantPerformance(applications, 'coverLetterVariant')
    },
    timing: summarizeTiming(applications),
    keywordGaps: summarizeKeywordGaps(applications),
    followUpRecommendations: summarizeFollowUpRecommendations(applications, {
      now,
      followUpAfterDays,
      staleAfterDays
    }),
    companySaturation: summarizeCompanySaturation(applications),
    marketMap: summarizeMarketMap(applications),
    followUpsDue,
    staleApplications,
    insights: []
  };

  analytics.insights = buildInsights(applications, analytics);
  return analytics;
}

function summarizeSources(applications) {
  return topCounts(applications, (application) => application.sourceDomain || 'manual', 20)
    .map((source) => {
      const sourceApplications = applications.filter((application) => (application.sourceDomain || 'manual') === source.label);
      const responses = sourceApplications.filter((application) => RESPONSE_STATUSES.has(application.status)).length;
      return {
        ...source,
        responses,
        responseRate: source.count ? roundPercent(responses / source.count) : 0
      };
    });
}

function summarizeMonths(applications) {
  return Object.entries(countBy(applications, (application) => monthKey(application.appliedAt) || 'Unknown'))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([month, count]) => ({ month, count }));
}

function summarizeSalary(values) {
  if (!values.length) {
    return { count: 0, min: null, max: null, average: null };
  }
  return {
    count: values.length,
    min: Math.min(...values),
    max: Math.max(...values),
    average: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
  };
}

function summarizeKeywords(applications) {
  return topCounts(extractKeywords(applications), (word) => word, 12);
}

function summarizeVariantPerformance(applications, field) {
  return topCounts(
    applications.filter((application) => application[field]),
    (application) => application[field],
    12
  ).map((variant) => {
    const variantApplications = applications.filter((application) => application[field] === variant.label);
    const responses = variantApplications.filter((application) => RESPONSE_STATUSES.has(application.status)).length;
    const offers = variantApplications.filter((application) => application.status === 'offer').length;
    return {
      ...variant,
      responses,
      offers,
      responseRate: variant.count ? roundPercent(responses / variant.count) : 0
    };
  });
}

function summarizeTiming(applications) {
  const weekdayRows = WEEKDAYS.map((weekday) => ({ label: weekday, count: 0, responses: 0, responseRate: 0 }));
  const timeBandRows = TIME_BANDS.map((band) => ({ label: band.label, count: 0, responses: 0, responseRate: 0 }));

  for (const application of applications) {
    const date = parseDateOnly(application.appliedAt);
    if (date) {
      const row = weekdayRows[date.getUTCDay()];
      row.count += 1;
      if (RESPONSE_STATUSES.has(application.status)) row.responses += 1;
    }

    const timeBand = getTimeBand(application.appliedTime);
    if (timeBand) {
      const row = timeBandRows.find((item) => item.label === timeBand);
      row.count += 1;
      if (RESPONSE_STATUSES.has(application.status)) row.responses += 1;
    }
  }

  for (const row of [...weekdayRows, ...timeBandRows]) {
    row.responseRate = row.count ? roundPercent(row.responses / row.count) : 0;
  }

  return {
    weekdays: weekdayRows,
    timeBands: timeBandRows,
    bestWeekday: bestResponseRow(weekdayRows),
    bestTimeBand: bestResponseRow(timeBandRows)
  };
}

function summarizeKeywordGaps(applications) {
  const responseApplications = applications.filter((application) => RESPONSE_STATUSES.has(application.status));
  const noResponseApplications = applications.filter((application) => NO_RESPONSE_STATUSES.has(application.status));
  const responseCounts = countBy(extractKeywords(responseApplications), (word) => word);
  const noResponseCounts = countBy(extractKeywords(noResponseApplications), (word) => word);
  const words = new Set([...Object.keys(responseCounts), ...Object.keys(noResponseCounts)]);
  const rows = [...words].map((word) => {
    const responseCount = responseCounts[word] || 0;
    const noResponseCount = noResponseCounts[word] || 0;
    return {
      label: word,
      responseCount,
      noResponseCount,
      lift: responseCount - noResponseCount
    };
  });

  return {
    responseSignals: rows
      .filter((row) => row.responseCount > 0 && row.lift > 0)
      .sort((a, b) => b.lift - a.lift || b.responseCount - a.responseCount || a.label.localeCompare(b.label))
      .slice(0, 8),
    noResponseSignals: rows
      .filter((row) => row.noResponseCount > 0 && row.lift < 0)
      .sort((a, b) => a.lift - b.lift || b.noResponseCount - a.noResponseCount || a.label.localeCompare(b.label))
      .slice(0, 8)
  };
}

function summarizeFollowUpRecommendations(applications, { now, followUpAfterDays, staleAfterDays }) {
  const candidates = applications
    .map((application) => {
      const ageDays = daysSince(application.appliedAt, now);
      if (application.status === 'applied' && ageDays >= followUpAfterDays) {
        return { application, ageDays, action: 'First follow-up' };
      }
      if (application.status === 'followed_up' && ageDays >= staleAfterDays) {
        return { application, ageDays, action: 'Final nudge' };
      }
      return null;
    })
    .filter(Boolean);

  const grouped = new Map();
  for (const candidate of candidates) {
    const company = candidate.application.company || 'Unknown company';
    const contact = candidate.application.contact || '';
    const key = `${company.toLowerCase()}|${contact.toLowerCase()}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        company,
        contact,
        count: 0,
        oldestAgeDays: 0,
        oldestAppliedAt: candidate.application.appliedAt,
        action: candidate.action,
        roles: []
      });
    }
    const row = grouped.get(key);
    row.count += 1;
    row.oldestAgeDays = Math.max(row.oldestAgeDays, candidate.ageDays);
    if ((candidate.application.appliedAt || '') < (row.oldestAppliedAt || '9999-99-99')) {
      row.oldestAppliedAt = candidate.application.appliedAt;
    }
    if (candidate.action === 'Final nudge') row.action = candidate.action;
    row.roles.push(candidate.application.role || 'Untitled role');
  }

  return [...grouped.values()]
    .map((row) => ({ ...row, roles: [...new Set(row.roles)].slice(0, 3) }))
    .sort((a, b) => b.oldestAgeDays - a.oldestAgeDays || b.count - a.count)
    .slice(0, 8);
}

function summarizeCompanySaturation(applications) {
  const total = applications.length;
  if (!total) return [];

  return topCounts(applications, (application) => application.company || 'Unknown company', 20)
    .filter((company) => company.count >= 3 || company.count / total >= 0.25)
    .map((company) => {
      const companyApplications = applications.filter((application) => (application.company || 'Unknown company') === company.label);
      return {
        ...company,
        percentage: roundPercent(company.count / total),
        active: companyApplications.filter((application) => ACTIVE_STATUSES.has(application.status)).length,
        responses: companyApplications.filter((application) => RESPONSE_STATUSES.has(application.status)).length
      };
    });
}

function summarizeMarketMap(applications) {
  const grouped = new Map();
  for (const application of applications) {
    const location = application.companyLocation || 'Unspecified';
    const salary = midpoint(application.salaryMin, application.salaryMax);
    const salaryBand = salaryBandFor(salary);
    const roleFamily = roleFamilyFor(application);
    const key = `${location}|${salaryBand}|${roleFamily}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        label: `${roleFamily} / ${location} / ${salaryBand}`,
        location,
        salaryBand,
        roleFamily,
        count: 0,
        responses: 0,
        salaryValues: []
      });
    }
    const row = grouped.get(key);
    row.count += 1;
    if (RESPONSE_STATUSES.has(application.status)) row.responses += 1;
    if (salary != null) row.salaryValues.push(salary);
  }

  return [...grouped.values()]
    .map((row) => ({
      label: row.label,
      location: row.location,
      salaryBand: row.salaryBand,
      roleFamily: row.roleFamily,
      count: row.count,
      responses: row.responses,
      responseRate: row.count ? roundPercent(row.responses / row.count) : 0,
      averageSalary: row.salaryValues.length
        ? Math.round(row.salaryValues.reduce((sum, value) => sum + value, 0) / row.salaryValues.length)
        : null
    }))
    .sort((a, b) => b.count - a.count || b.responseRate - a.responseRate || a.label.localeCompare(b.label))
    .slice(0, 12);
}

function buildInsights(applications, analytics) {
  const insights = [];
  const bestSource = analytics.bySource
    .filter((source) => source.count >= 2)
    .sort((a, b) => b.responseRate - a.responseRate || b.count - a.count)[0];
  if (bestSource) {
    insights.push(`${bestSource.label} has the strongest response signal at ${bestSource.responseRate}% across ${bestSource.count} applications.`);
  }

  const bestResume = analytics.variantPerformance.resume[0];
  if (bestResume) {
    insights.push(`${bestResume.label} is your strongest resume variant so far at ${bestResume.responseRate}% across ${bestResume.count} applications.`);
  }

  if (analytics.timing.bestWeekday) {
    insights.push(`${analytics.timing.bestWeekday.label} is your strongest weekday at ${analytics.timing.bestWeekday.responseRate}% across ${analytics.timing.bestWeekday.count} applications.`);
  }

  if (analytics.followUpRecommendations.length) {
    insights.push(`${analytics.followUpRecommendations.length} company/contact group${analytics.followUpRecommendations.length === 1 ? '' : 's'} need follow-up attention.`);
  }

  if (analytics.companySaturation.length) {
    const topCompany = analytics.companySaturation[0];
    insights.push(`${topCompany.label} is ${topCompany.percentage}% of your pipeline; watch for over-concentration.`);
  }

  if (analytics.staleApplications.length) {
    insights.push(`${analytics.staleApplications.length} active application${analytics.staleApplications.length === 1 ? '' : 's'} have gone stale; consider moving them to ghosted or sending a nudge.`);
  }

  if (analytics.salary.count >= 2) {
    insights.push(`Tracked salary midpoints average ${formatCurrency(analytics.salary.average)} across ${analytics.salary.count} roles.`);
  }

  if (!insights.length) {
    insights.push('Add a few applications to unlock stronger source, salary, timing, and variant insights.');
  }

  return insights;
}

function extractKeywords(applications) {
  const words = [];
  for (const application of applications) {
    words.push(...(application.keywords || []));
    words.push(...slugText(application.role).split(' '));
  }
  return words
    .map((word) => slugText(word))
    .filter((word) => word && !STOPWORDS.has(word) && word.length > 2);
}

function bestResponseRow(rows) {
  return rows
    .filter((row) => row.count > 0)
    .sort((a, b) => b.responseRate - a.responseRate || b.count - a.count || a.label.localeCompare(b.label))[0] || null;
}

function getTimeBand(appliedTime) {
  const match = String(appliedTime || '').match(/^(\d{2}):(\d{2})$/);
  if (!match) return '';
  const hour = Number(match[1]);
  const band = TIME_BANDS.find((item) => (
    item.start <= item.end
      ? hour >= item.start && hour <= item.end
      : hour >= item.start || hour <= item.end
  ));
  return band?.label || '';
}

function parseDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function salaryBandFor(value) {
  if (value == null) return 'Unknown';
  if (value < 80000) return '<80k';
  if (value < 120000) return '80k-120k';
  if (value < 160000) return '120k-160k';
  if (value < 220000) return '160k-220k';
  return '220k+';
}

function roleFamilyFor(application) {
  const text = slugText(`${application.role || ''} ${(application.keywords || []).join(' ')}`);
  const families = [
    ['Data/AI', /\b(data|machine|learning|ml|ai|analytics|scientist|model)\b/],
    ['Product', /\b(product|program|project|owner|pm)\b/],
    ['Design', /\b(design|designer|ux|ui|researcher|visual)\b/],
    ['Sales', /\b(sales|account|business development|bd)\b/],
    ['Marketing', /\b(marketing|growth|content|brand|seo)\b/],
    ['Operations', /\b(operations|ops|finance|people|hr|recruiting|talent)\b/],
    ['Engineering', /\b(engineer|developer|software|frontend|backend|full stack|platform|devops|security|cloud)\b/]
  ];
  return families.find(([, pattern]) => pattern.test(text))?.[0] || 'Other';
}

export function countBy(items, selector) {
  return items.reduce((counts, item) => {
    const key = selector(item) || 'Unknown';
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

export function topCounts(items, selector, limit = 10) {
  return Object.entries(countBy(items, selector))
    .sort(([, leftCount], [, rightCount]) => rightCount - leftCount)
    .slice(0, limit)
    .map(([label, count]) => ({ label, count }));
}

function roundPercent(value) {
  return Math.round(value * 1000) / 10;
}

function formatCurrency(value) {
  if (value == null) return 'unknown';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  }).format(value);
}
