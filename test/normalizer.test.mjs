import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeApplications, normalizeApplication } from '../extension/shared/normalizer.js';

test('normalizes application fields and canonicalizes source URLs', () => {
  const application = normalizeApplication({
    appliedAt: '2026-07-01',
    appliedTime: '9:05 pm',
    role: '  Senior Software Engineer  ',
    company: ' Acme ',
    salaryMin: '$120k',
    salaryMax: '$150k',
    sourceUrl: 'https://www.linkedin.com/jobs/view/123?utm_source=test#details',
    keywords: 'React, Remote, react'
  });

  assert.equal(application.role, 'Senior Software Engineer');
  assert.equal(application.appliedTime, '21:05');
  assert.equal(application.company, 'Acme');
  assert.equal(application.salaryMin, 120000);
  assert.equal(application.salaryMax, 150000);
  assert.equal(application.sourceDomain, 'linkedin.com');
  assert.equal(application.sourceUrl, 'https://www.linkedin.com/jobs/view/123');
  assert.deepEqual(application.keywords, ['React', 'Remote']);
});

test('merges duplicates by company, role, and applied date', () => {
  const existing = normalizeApplication({
    id: 'app_existing',
    appliedAt: '2026-07-01',
    role: 'Software Engineer',
    company: 'Acme',
    status: 'interviewing',
    notes: 'Phone screen scheduled'
  });

  const result = mergeApplications([existing], [{
    appliedAt: '2026-07-01',
    role: 'software engineer',
    company: 'ACME',
    emailMessageIds: ['gmail-1'],
    sourceUrl: 'https://jobs.acme.example/req/123'
  }]);

  assert.equal(result.applications.length, 1);
  assert.equal(result.created, 0);
  assert.equal(result.updated, 1);
  assert.equal(result.applications[0].id, 'app_existing');
  assert.equal(result.applications[0].status, 'interviewing');
  assert.deepEqual(result.applications[0].emailMessageIds, ['gmail-1']);
});

test('merges later company status replies into an existing application', () => {
  const existing = normalizeApplication({
    id: 'app_existing',
    appliedAt: '2026-07-01',
    role: 'Software Engineer',
    company: 'Acme',
    status: 'applied'
  });

  const result = mergeApplications([existing], [{
    appliedAt: '2026-07-05',
    role: '',
    company: 'Acme',
    status: 'interviewing',
    emailMessageIds: ['gmail-reply-1']
  }]);

  assert.equal(result.applications.length, 1);
  assert.equal(result.applications[0].id, 'app_existing');
  assert.equal(result.applications[0].status, 'interviewing');
  assert.deepEqual(result.applications[0].emailMessageIds, ['gmail-reply-1']);
});

test('merges same company and role replies from different emails on later dates', () => {
  const existing = normalizeApplication({
    id: 'app_existing',
    appliedAt: '2026-07-01',
    role: 'Software Engineer',
    company: 'Acme',
    status: 'applied',
    emailMessageIds: ['gmail-confirmation']
  });

  const result = mergeApplications([existing], [{
    appliedAt: '2026-07-09',
    role: 'software engineer',
    company: 'ACME',
    status: 'rejected',
    contact: 'Recruiting <recruiting@acme.example>',
    emailMessageIds: ['gmail-status-update']
  }]);

  assert.equal(result.applications.length, 1);
  assert.equal(result.created, 0);
  assert.equal(result.updated, 1);
  assert.equal(result.applications[0].id, 'app_existing');
  assert.equal(result.applications[0].status, 'rejected');
  assert.deepEqual(result.applications[0].emailMessageIds, ['gmail-confirmation', 'gmail-status-update']);
});
