import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAnalytics } from '../extension/shared/analytics.js';
import { normalizeApplication } from '../extension/shared/normalizer.js';

function app(fields) {
  return normalizeApplication({
    appliedAt: '2026-06-01',
    role: 'Software Engineer',
    company: 'Acme',
    sourceDomain: 'linkedin.com',
    status: 'applied',
    ...fields
  });
}

test('computes pipeline metrics and follow-up insights', () => {
  const applications = [
    app({
      appliedAt: '2026-06-22',
      appliedTime: '09:00',
      role: 'Frontend Engineer',
      company: 'Acme',
      sourceDomain: 'linkedin.com',
      status: 'applied'
    }),
    app({
      appliedAt: '2026-06-10',
      appliedTime: '11:30',
      role: 'Backend Engineer',
      company: 'Beta',
      sourceDomain: 'greenhouse.io',
      status: 'applied',
      salaryMin: 130000,
      salaryMax: 150000
    }),
    app({
      appliedAt: '2026-06-18',
      appliedTime: '16:45',
      role: 'Full Stack Engineer',
      company: 'Core',
      sourceDomain: 'linkedin.com',
      status: 'interviewing'
    }),
    app({
      appliedAt: '2026-05-20',
      appliedTime: '20:15',
      role: 'Platform Engineer',
      company: 'Delta',
      sourceDomain: 'workdayjobs.com',
      status: 'rejected'
    })
  ];

  const analytics = computeAnalytics(applications, {
    now: new Date('2026-07-02T12:00:00Z'),
    followUpAfterDays: 7,
    staleAfterDays: 21
  });

  assert.equal(analytics.total, 4);
  assert.equal(analytics.active, 3);
  assert.equal(analytics.responseRate, 50);
  assert.equal(analytics.followUpsDue.length, 2);
  assert.equal(analytics.staleApplications.length, 1);
  assert.equal(analytics.salary.average, 140000);
  assert.equal(analytics.bySource.find((source) => source.label === 'linkedin.com').count, 2);
  assert.ok(analytics.insights.length >= 1);
});

test('computes variant performance analytics', () => {
  const analytics = computeAnalytics([
    app({ resumeVariant: 'systems-v1', coverLetterVariant: 'short', status: 'interviewing' }),
    app({ resumeVariant: 'systems-v1', coverLetterVariant: 'short', status: 'offer' }),
    app({ resumeVariant: 'general-v1', coverLetterVariant: 'story', status: 'applied' }),
    app({ resumeVariant: 'general-v1', coverLetterVariant: 'story', status: 'rejected' })
  ]);

  const resume = analytics.variantPerformance.resume.find((item) => item.label === 'systems-v1');
  const coverLetter = analytics.variantPerformance.coverLetter.find((item) => item.label === 'short');

  assert.equal(resume.count, 2);
  assert.equal(resume.responses, 2);
  assert.equal(resume.offers, 1);
  assert.equal(resume.responseRate, 100);
  assert.equal(coverLetter.responseRate, 100);
});

test('computes weekday and time-band recommendations', () => {
  const analytics = computeAnalytics([
    app({ appliedAt: '2026-06-16', appliedTime: '09:00', status: 'applied' }),
    app({ appliedAt: '2026-06-16', appliedTime: '11:15', status: 'rejected' }),
    app({ appliedAt: '2026-06-17', appliedTime: '16:00', status: 'interviewing' }),
    app({ appliedAt: '2026-06-18', appliedTime: '23:30', status: 'applied' })
  ]);

  assert.equal(analytics.timing.bestWeekday.label, 'Wednesday');
  assert.equal(analytics.timing.bestWeekday.responseRate, 100);
  assert.equal(analytics.timing.bestTimeBand.label, 'Afternoon');
  assert.equal(analytics.timing.timeBands.find((item) => item.label === 'Late').count, 1);
});

test('computes keyword gaps between response-positive and no-response jobs', () => {
  const analytics = computeAnalytics([
    app({ role: 'React Frontend Engineer', keywords: ['react', 'typescript'], status: 'interviewing' }),
    app({ role: 'AI Platform Engineer', keywords: ['ai', 'python'], status: 'offer' }),
    app({ role: 'Legacy Java Engineer', keywords: ['java', 'legacy'], status: 'applied' }),
    app({ role: 'Legacy Support Engineer', keywords: ['support', 'legacy'], status: 'ghosted' })
  ]);

  assert.ok(analytics.keywordGaps.responseSignals.some((item) => item.label === 'react'));
  assert.ok(analytics.keywordGaps.noResponseSignals.some((item) => item.label === 'legacy'));
});

test('computes follow-up recommendations grouped by company and contact', () => {
  const analytics = computeAnalytics([
    app({
      appliedAt: '2026-06-20',
      company: 'Acme',
      contact: 'recruiter@acme.example',
      role: 'Frontend Engineer',
      status: 'applied'
    }),
    app({
      appliedAt: '2026-06-05',
      company: 'Acme',
      contact: 'recruiter@acme.example',
      role: 'Backend Engineer',
      status: 'followed_up'
    }),
    app({
      appliedAt: '2026-07-01',
      company: 'Beta',
      status: 'applied'
    })
  ], {
    now: new Date('2026-07-02T12:00:00Z'),
    followUpAfterDays: 7,
    staleAfterDays: 21
  });

  assert.equal(analytics.followUpRecommendations.length, 1);
  assert.equal(analytics.followUpRecommendations[0].company, 'Acme');
  assert.equal(analytics.followUpRecommendations[0].count, 2);
  assert.equal(analytics.followUpRecommendations[0].action, 'Final nudge');
});

test('computes company saturation warnings and market map clusters', () => {
  const analytics = computeAnalytics([
    app({ company: 'Acme', role: 'Frontend Engineer', companyLocation: 'Phoenix, AZ', salaryMin: 120000, salaryMax: 140000, status: 'interviewing' }),
    app({ company: 'Acme', role: 'Backend Engineer', companyLocation: 'Phoenix, AZ', salaryMin: 130000, salaryMax: 150000, status: 'applied' }),
    app({ company: 'Acme', role: 'Platform Engineer', companyLocation: 'Phoenix, AZ', salaryMin: 135000, salaryMax: 155000, status: 'offer' }),
    app({ company: 'Beta', role: 'Product Manager', companyLocation: 'Remote', salaryMin: 160000, salaryMax: 180000, status: 'rejected' }),
    app({ company: 'Core', role: 'Data Scientist', companyLocation: 'Remote', salaryMin: 180000, salaryMax: 210000, status: 'applied' })
  ]);

  const saturation = analytics.companySaturation.find((item) => item.label === 'Acme');
  const engineeringCluster = analytics.marketMap.find((item) => (
    item.location === 'Phoenix, AZ'
    && item.salaryBand === '120k-160k'
    && item.roleFamily === 'Engineering'
  ));

  assert.equal(saturation.count, 3);
  assert.equal(saturation.percentage, 60);
  assert.equal(engineeringCluster.count, 3);
  assert.equal(engineeringCluster.responseRate, 66.7);
});
