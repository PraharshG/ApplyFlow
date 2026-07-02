import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseConfirmationText,
  parseGmailMessageToApplication,
  looksLikeApplicationConfirmation
} from '../extension/shared/emailParser.js';

test('detects application confirmation language', () => {
  assert.equal(looksLikeApplicationConfirmation('Thank you for applying to Acme.'), true);
  assert.equal(looksLikeApplicationConfirmation('Your weekly newsletter is ready.'), false);
});

test('parses a confirmation email into an application', () => {
  const application = parseConfirmationText({
    messageId: 'gmail-123',
    subject: 'Thank you for applying for the Software Engineer position at Acme Robotics',
    from: 'Acme Careers <careers@jobs.acme.example>',
    date: 'Wed, 01 Jul 2026 12:00:00 -0700',
    body: [
      'Company: Acme Robotics',
      'Job ID: REQ-123',
      'Location: Phoenix, AZ',
      'Salary range: $120k - $150k',
      'https://jobs.acme.example/roles/REQ-123'
    ].join('\n')
  });

  assert.equal(application.role, 'Software Engineer');
  assert.equal(application.company, 'Acme Robotics');
  assert.equal(application.jobId, 'REQ-123');
  assert.equal(application.companyLocation, 'Phoenix, AZ');
  assert.equal(application.salaryMin, 120000);
  assert.equal(application.salaryMax, 150000);
  assert.equal(application.sourceDomain, 'jobs.acme.example');
  assert.deepEqual(application.emailMessageIds, ['gmail-123']);
});

test('extracts plain text from a Gmail API message payload', () => {
  const body = 'We received your application for Product Designer position.\nCompany: Northstar Labs';
  const message = {
    id: 'gmail-456',
    internalDate: '1782950400000',
    payload: {
      headers: [
        { name: 'Subject', value: 'Application received' },
        { name: 'From', value: 'Northstar <jobs@northstar.example>' }
      ],
      parts: [
        {
          mimeType: 'text/plain',
          body: {
            data: Buffer.from(body, 'utf8').toString('base64url')
          }
        }
      ]
    }
  };

  const application = parseGmailMessageToApplication(message);
  assert.equal(application.role, 'Product Designer');
  assert.equal(application.company, 'Northstar Labs');
  assert.equal(application.sourceDomain, 'northstar.example');
});
