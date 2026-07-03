import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLikelyNonJobImportedApplication,
  parseConfirmationText,
  parseGmailMessageToApplication,
  looksLikeApplicationConfirmation
} from '../extension/shared/emailParser.js';

test('detects application confirmation language', () => {
  assert.equal(looksLikeApplicationConfirmation('Thank you for applying to Acme for the Software Engineer role.', {
    from: 'Acme Careers <careers@acme.example>'
  }), true);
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

test('parses employment interest confirmations without application wording', () => {
  const application = parseConfirmationText({
    messageId: 'swarmbotics-1',
    subject: 'Thank you for your interest in employment at Swarmbotics AI',
    from: 'Swarmbotics AI <careers@swarmbotics.ai>',
    date: 'Thu, 02 Jul 2026 09:30:00 -0700',
    body: [
      'Hello Praharsh,',
      'Thank you for your interest in employment at Swarmbotics AI.',
      'If your qualifications match our needs, we will contact you to learn more about your fit in this position.',
      'Thanks again for your inquiry.',
      '- Swarmbotics AI'
    ].join('\n')
  });

  assert.equal(application.company, 'Swarmbotics AI');
  assert.equal(application.role, '');
  assert.equal(application.status, 'applied');
  assert.deepEqual(application.emailMessageIds, ['swarmbotics-1']);
});

test('parses company names from interest confirmation subjects', () => {
  const application = parseConfirmationText({
    messageId: 'neuralink-1',
    subject: 'Thank you for your interest in Neuralink, Praharsh',
    from: 'no-reply@us.greenhouse-mail.io',
    date: 'Tue, 12 May 2026 08:32:00 -0700',
    body: 'Thank you for your interest in Neuralink, Praharsh. Your application is under review for this position.'
  });

  assert.equal(application.company, 'Neuralink');
  assert.equal(application.role, '');
  assert.equal(application.status, 'applied');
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

test('cleans company and role from verbose confirmation emails', () => {
  const application = parseConfirmationText({
    messageId: 'atomic-1',
    subject: 'Thanks for applying!',
    from: 'Atomic Semi <jobs@atomicsemi.com>',
    date: 'Tue, 30 Jun 2026 15:39:00 -0700',
    body: [
      "Hi Praharsh, Thanks for applying to work at Atomic Semi - we're excited about the future.",
      'We are confirming we have received your application for the Automation Software Engineering Intern - Fall position.',
      'https://atomicsemi.com/careers'
    ].join('\n')
  });

  assert.equal(application.company, 'Atomic Semi');
  assert.equal(application.role, 'Automation Software Engineering Intern - Fall');
});

test('rejects education application deadline marketing emails', () => {
  const application = parseConfirmationText({
    messageId: 'iit-1',
    subject: 'The Fall 2026 Application Deadline Is Just Days Away',
    from: 'Illinois Tech <admissions@iit.edu>',
    date: 'Thu, 11 Jun 2026 07:28:00 -0700',
    body: [
      "The deadline to submit your application for Illinois Tech's fall 2026 graduate programs is June 15.",
      'Scholarships are available for qualified admitted international students.',
      'Apply Today'
    ].join('\n')
  });

  assert.equal(application, null);
});

test('rejects university admissions and graduate program advertisements', () => {
  const noisyEmails = [
    {
      subject: "You're Invited to an Upcoming Online Information Session",
      from: 'DePaul University <admission@cdm.depaul.edu>',
      body: 'Join our online information session to learn about DePaul graduate programs and submit your application.'
    },
    {
      subject: 'Praharsh, Apply This May with No Application Fee!',
      from: 'slate@brooklyn.cuny.edu',
      body: 'Brooklyn College is waiving the application fee for graduate students. Apply today.'
    },
    {
      subject: 'What postgraduate life at Essex could mean to you',
      from: 'University of Essex <pgadmit@essex.ac.uk>',
      body: 'Learn about postgraduate life, accommodation, scholarships, and how to apply to Essex.'
    },
    {
      subject: "It's time to apply!",
      from: 'Loyola University New Orleans Office of Graduate Admissions <admissions@graduate.loyno.edu>',
      body: 'Our graduate admissions team can help you find the right masters program.'
    }
  ];

  for (const email of noisyEmails) {
    assert.equal(parseConfirmationText({ ...email, date: '2026-07-01' }), null, email.subject);
  }
});

test('keeps legitimate university job application confirmations', () => {
  const application = parseConfirmationText({
    messageId: 'asu-job-1',
    subject: 'Application received for Software Engineer at Arizona State University',
    from: 'ASU Careers <hr@asu.edu>',
    date: 'Wed, 01 Jul 2026 12:00:00 -0700',
    body: [
      'We received your application for the Software Engineer position.',
      'Job ID: REQ-7788',
      'Location: Tempe, AZ'
    ].join('\n')
  });

  assert.equal(application.company, 'Arizona State University');
  assert.equal(application.role, 'Software Engineer');
  assert.equal(application.jobId, 'REQ-7788');
});

test('flags already imported university ads for Gmail cleanup', () => {
  assert.equal(isLikelyNonJobImportedApplication({
    company: 'Depaul',
    role: '',
    sourceUrl: 'https://grad.depaul.edu/go?r=optout',
    sourceDomain: 'grad.depaul.edu',
    contact: 'DePaul University <admission@cdm.depaul.edu>',
    notes: "Imported from Gmail confirmation: You're Invited to an Upcoming Online Information Session",
    emailMessageIds: ['gmail-ad-1']
  }), true);

  assert.equal(isLikelyNonJobImportedApplication({
    company: 'Arizona State University',
    role: 'Software Engineer',
    sourceDomain: 'asu.edu',
    contact: 'ASU Careers <hr@asu.edu>',
    notes: 'Imported from Gmail confirmation: Application received for Software Engineer at Arizona State University',
    emailMessageIds: ['gmail-job-1']
  }), false);
});

test('parses company from common confirmation subjects without polluted role text', () => {
  const figure = parseConfirmationText({
    messageId: 'figure-1',
    subject: 'Thank you for applying to Figure',
    from: 'Figure <noreply@figure.ai>',
    date: 'Tue, 30 Jun 2026 15:58:00 -0700',
    body: [
      'Thank you for applying to Figure. Your application has been received.',
      'https://drive.google.com/file/d/not-a-job-link',
      'https://www.figure.ai/careers/software-engineer'
    ].join('\n')
  });
  const sandisk = parseConfirmationText({
    messageId: 'sandisk-1',
    subject: 'Thank you for applying to Sandisk',
    from: 'Sandisk <jobs@smartrecruiters.com>',
    date: 'Sat, 18 Apr 2026 19:50:00 -0700',
    body: 'Thank you for your interest in the Summer 2026 Software Engineering Intern position.'
  });

  assert.equal(figure.company, 'Figure');
  assert.equal(figure.role, '');
  assert.equal(figure.sourceDomain, 'figure.ai');
  assert.equal(sandisk.company, 'Sandisk');
  assert.equal(sandisk.role, 'Summer 2026 Software Engineering Intern');
});

test('classifies lifecycle reply emails into application statuses', () => {
  const interview = parseConfirmationText({
    messageId: 'reply-1',
    subject: 'Next steps for your Software Engineer application',
    from: 'Recruiting <recruiting@acme.example.com>',
    date: 'Wed, 01 Jul 2026 12:00:00 -0700',
    body: 'We would like to move forward and schedule an interview for the Software Engineer position at Acme Robotics.'
  });
  const rejection = parseConfirmationText({
    messageId: 'reply-2',
    subject: 'Update regarding your Backend Engineer application',
    from: 'Beta Careers <careers@beta.example.com>',
    date: 'Wed, 01 Jul 2026 12:00:00 -0700',
    body: 'Unfortunately, we will not be moving forward with your application for the Backend Engineer role.'
  });

  assert.equal(interview.status, 'interviewing');
  assert.equal(interview.company, 'Acme Robotics');
  assert.equal(interview.role, 'Software Engineer');
  assert.equal(rejection.status, 'rejected');
  assert.equal(rejection.role, 'Backend Engineer');
});

test('rejects job alerts, newsletters, forwarded blasts, and logistics emails', () => {
  const noisyEmails = [
    {
      subject: 'Be the first to apply to Software Engineer Internship at Nuclearn',
      from: 'Lensa 24 <lensa24@lensa.com>',
      body: 'We found job leads you should apply to now.'
    },
    {
      subject: 'Codex Sites, Microsoft models, Anthropic cost backlash',
      from: 'TLDR AI <dan@tldrnewsletter.com>',
      body: 'Here are AI jobs and links to jobs.ashbyhq.com.'
    },
    {
      subject: 'I Compared 4 Python Web Frameworks',
      from: 'Medium Daily Digest <noreply@medium.com>',
      body: 'Today in Artificial Intelligence in Plain English.'
    },
    {
      subject: 'Fwd: Tiger Analytics || AIML - Off Campus',
      from: 'VIT Alumni <allalumni@vitstudent.ac.in>',
      body: '---------- Forwarded message --------- Off Campus Full-Time Recruitment. https://forms.gle/example'
    },
    {
      subject: 'Re: Logistics Survey and Check-in',
      from: 'Cheronda Mathews <cmathews@idtech.com>',
      body: 'Please fill this logistics survey. https://forms.gle/example'
    }
  ];

  for (const email of noisyEmails) {
    assert.equal(parseConfirmationText({ ...email, date: '2026-07-01' }), null, email.subject);
  }
});

test('keeps real ATS and employer application emails', () => {
  const greenhouse = parseConfirmationText({
    messageId: 'greenhouse-1',
    subject: 'Thank you for applying to Figure',
    from: 'no-reply@us.greenhouse-mail.io',
    date: 'Tue, 30 Jun 2026 15:58:00 -0700',
    body: 'Thank you for applying to Figure. Your application has been received.'
  });
  const pageUp = parseConfirmationText({
    messageId: 'pageup-1',
    subject: 'Application Received - UDX',
    from: '"noreply@universalorlando.com" <noreply-851@mail.pageuppeople.com>',
    date: 'Fri, 19 Jun 2026 16:28:00 -0700',
    body: 'Application Received - UDX. We received your application for the Software Engineering Intern position.'
  });

  assert.equal(greenhouse.company, 'Figure');
  assert.equal(greenhouse.status, 'applied');
  assert.equal(pageUp.company, 'UDX');
  assert.equal(pageUp.role, 'Software Engineering Intern');
});
