import test from 'node:test';
import assert from 'node:assert/strict';
import { applicationsToCsv, csvEscape } from '../extension/shared/csv.js';

test('escapes CSV values with commas and quotes', () => {
  assert.equal(csvEscape('Engineer, Platform'), '"Engineer, Platform"');
  assert.equal(csvEscape('He said "yes"'), '"He said ""yes"""');
  assert.equal(csvEscape(['React', 'Remote']), 'React; Remote');
});

test('exports applications with stable headers', () => {
  const csv = applicationsToCsv([{
    id: 'app_1',
    role: 'Engineer, Platform',
    company: 'Acme',
    keywords: ['React', 'Remote'],
    notes: 'He said "yes"'
  }]);

  const lines = csv.trim().split('\n');
  assert.ok(lines[0].startsWith('id,jobId,appliedAt,appliedTime,role,company'));
  assert.ok(lines[1].includes('"Engineer, Platform"'));
  assert.ok(lines[1].includes('"He said ""yes"""'));
});
