import { ACTIVE_STATUSES, APPLICATION_STATUSES, RESPONSE_STATUSES } from './constants.js';
import { daysSince, midpoint, monthKey, slugText } from './utils.js';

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
  'onsite'
]);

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
    ['applied', 'followed_up'].includes(application.status)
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
  const words = [];
  for (const application of applications) {
    words.push(...(application.keywords || []));
    words.push(...slugText(application.role).split(' '));
  }
  return topCounts(words.filter((word) => word && !STOPWORDS.has(word)), (word) => word, 12);
}

function buildInsights(applications, analytics) {
  const insights = [];
  const bestSource = analytics.bySource
    .filter((source) => source.count >= 2)
    .sort((a, b) => b.responseRate - a.responseRate || b.count - a.count)[0];
  if (bestSource) {
    insights.push(`${bestSource.label} has the strongest response signal at ${bestSource.responseRate}% across ${bestSource.count} applications.`);
  }

  if (analytics.followUpsDue.length) {
    insights.push(`${analytics.followUpsDue.length} application${analytics.followUpsDue.length === 1 ? '' : 's'} may be ready for a follow-up.`);
  }

  if (analytics.staleApplications.length) {
    insights.push(`${analytics.staleApplications.length} active application${analytics.staleApplications.length === 1 ? '' : 's'} have gone stale; consider moving them to ghosted or sending a nudge.`);
  }

  const companyConcentration = analytics.topCompanies[0];
  if (companyConcentration && applications.length >= 5 && companyConcentration.count / applications.length >= 0.3) {
    insights.push(`${companyConcentration.label} represents ${roundPercent(companyConcentration.count / applications.length)}% of your pipeline; diversify if you want broader market signal.`);
  }

  if (analytics.salary.count >= 2) {
    insights.push(`Tracked salary midpoints average ${formatCurrency(analytics.salary.average)} across ${analytics.salary.count} roles.`);
  }

  if (!insights.length) {
    insights.push('Add a few applications to unlock stronger source, salary, and follow-up insights.');
  }

  return insights;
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
