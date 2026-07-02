import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAnalytics } from '../extension/shared/analytics.js';
import { normalizeApplication } from '../extension/shared/normalizer.js';

test('computes pipeline metrics and follow-up insights', () => {
  const applications = [
    normalizeApplication({
      appliedAt: '2026-06-22',
      role: 'Frontend Engineer',
      company: 'Acme',
      sourceDomain: 'linkedin.com',
      status: 'applied'
    }),
    normalizeApplication({
      appliedAt: '2026-06-10',
      role: 'Backend Engineer',
      company: 'Beta',
      sourceDomain: 'greenhouse.io',
      status: 'applied',
      salaryMin: 130000,
      salaryMax: 150000
    }),
    normalizeApplication({
      appliedAt: '2026-06-18',
      role: 'Full Stack Engineer',
      company: 'Core',
      sourceDomain: 'linkedin.com',
      status: 'interviewing'
    }),
    normalizeApplication({
      appliedAt: '2026-05-20',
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
