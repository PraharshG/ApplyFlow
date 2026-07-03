import { normalizeApplication } from './normalizer.js';
import { getDomain, normalizeWhitespace, parseSalaryRange, safeText, toArray, toIsoDate, toTimeValue, unique } from './utils.js';

const APPLICATION_SIGNALS = [
  /thank you for applying/i,
  /application (?:has been )?(?:received|submitted|confirmed)/i,
  /we (?:have )?received your application/i,
  /your application (?:to|for|with)/i,
  /you applied (?:to|for)/i,
  /thanks for your interest/i,
  /thank you for your interest/i,
  /thank you for your interest in employment/i,
  /your interest in employment/i,
  /job application/i
];

const NON_JOB_APPLICATION_SIGNALS = [
  /deadline to submit your application/i,
  /application deadline/i,
  /graduate programs?/i,
  /admitted international students?/i,
  /scholarships? (?:are )?available/i,
  /\bapply today\b/i
];

const EMPLOYMENT_SIGNALS = [
  /\bjob\b/i,
  /\brole\b/i,
  /\bposition\b/i,
  /\bintern(?:ship)?\b/i,
  /\bengineer(?:ing)?\b/i,
  /\bdeveloper\b/i,
  /\bhiring\b/i,
  /\bcareers?\b/i,
  /\brecruit(?:er|ing)?\b/i,
  /\bemployment\b/i
];

const DIRECT_APPLICATION_SIGNALS = [
  /\byour application\b/i,
  /\byour .{1,80} application\b/i,
  /\bwe received your application\b/i,
  /\bthank you for applying\b/i,
  /\bthanks for applying\b/i,
  /\bthank you for your interest\b/i,
  /\bthanks for your interest\b/i,
  /\byour interest in employment\b/i,
  /\bif your qualifications match our needs\b/i,
  /\byour fit in this position\b/i,
  /\bapplication received\b/i,
  /\binterview confirmation\b/i,
  /\byour interview\b/i,
  /\bnot selected\b/i,
  /\bno longer under consideration\b/i
];

const LIFECYCLE_SIGNALS = [
  /\binterview\b/i,
  /\bschedule (?:a|an|your)?\s*(?:interview|call|conversation|meeting)\b/i,
  /\bnext steps?\b/i,
  /\bmove forward\b/i,
  /\bmoving forward\b/i,
  /\bnot selected\b/i,
  /\bno longer under consideration\b/i,
  /\bunfortunately\b/i,
  /\bassessment\b/i,
  /\bcoding challenge\b/i,
  /\brecruiter\b/i,
  /\boffer letter\b/i,
  /\bextend(?:ing)? an offer\b/i
];

const STATUS_PATTERNS = [
  {
    status: 'offer',
    patterns: [
      /\boffer letter\b/i,
      /\bextend(?:ing)? an offer\b/i,
      /\bpleased to offer\b/i,
      /\bcongratulations\b.*\boffer\b/i
    ]
  },
  {
    status: 'rejected',
    patterns: [
      /\bunfortunately\b/i,
      /\bnot selected\b/i,
      /\bno longer under consideration\b/i,
      /\bwill not be moving forward\b/i,
      /\bdecided to move forward with other candidates\b/i,
      /\bpursue other candidates\b/i,
      /\bposition has been filled\b/i
    ]
  },
  {
    status: 'interviewing',
    patterns: [
      /\binterview\b/i,
      /\bschedule (?:a|an|your)?\s*(?:call|conversation|meeting)\b/i,
      /\bnext steps?\b/i,
      /\bmove forward\b/i,
      /\bmoving forward\b/i,
      /\bassessment\b/i,
      /\bcoding challenge\b/i,
      /\bphone screen\b/i,
      /\brecruiter\b/i
    ]
  }
];

const GENERIC_ROLE_VALUES = new Set([
  'the',
  'this',
  'that',
  'your fit in this',
  'your application',
  'application',
  'job application'
]);

const BLOCKED_SENDER_OR_SOURCE_PATTERNS = [
  /\blensa\.com$/i,
  /\bmedium\.com$/i,
  /\btldrnewsletter\.com$/i,
  /\bcalendar\.app\.google$/i,
  /\bgmail\.com$/i,
  /\bforms\.gle$/i,
  /\bjotform\.com$/i,
  /\bvitstudent\.ac\.in$/i,
  /\bemail\.openai\.com$/i
];

const BLOCKED_CONTENT_PATTERNS = [
  /\bjob alerts?\b/i,
  /\bjob leads?\b/i,
  /\bbe the first to apply\b/i,
  /\b\d+\+ .+ jobs? in\b/i,
  /\bmedium daily digest\b/i,
  /\btldr ai\b/i,
  /\bforwarded message\b/i,
  /\bvia all alumni\b/i,
  /\bseasonal staff training\b/i,
  /\blogistics survey\b/i,
  /\bturn notes into next steps\b/i
];

const EDUCATION_MARKETING_PATTERNS = [
  /\badmissions?\b/i,
  /\badmit\b/i,
  /\benroll(?:ment)?\b/i,
  /\bgraduate admissions?\b/i,
  /\boffice of graduate programs?\b/i,
  /\bgraduate programs?\b/i,
  /\bgraduate studies\b/i,
  /\bpostgraduate\b/i,
  /\bmasters?\b/i,
  /\bmaster'?s\b/i,
  /\bonline information session\b/i,
  /\bvirtual information session\b/i,
  /\binformation session\b/i,
  /\bwebinar\b/i,
  /\bopen house\b/i,
  /\bapplication fee\b/i,
  /\bno application fee\b/i,
  /\bit'?s time to apply\b/i,
  /\bapply this (?:may|june|july|august|fall|spring|summer)\b/i,
  /\bapply today\b/i,
  /\bdeadline to submit your application\b/i,
  /\bscholarships?\b/i,
  /\bstudent life\b/i,
  /\bcampus\b/i,
  /\bdrive meaningful change at\b/i,
  /\bpostgraduate life\b/i,
  /\byour next step starts\b/i
];

const EDUCATION_SENDER_PATTERNS = [
  /\badmissions?\b/i,
  /\badmit\b/i,
  /\bgraduate\b/i,
  /\bgrad\b/i,
  /\bpostgraduate\b/i,
  /\benroll(?:ment)?\b/i,
  /\bslate@/i
];

const EDUCATION_SOURCE_PATTERNS = [
  /\bgrad\./i,
  /\bgraduate\./i,
  /\bwelcome\.[A-Za-z0-9.-]+\.edu\b/i,
  /\/graduate\b/i,
  /\/postgraduate\b/i,
  /\/admissions?\b/i,
  /\/graduate-studies\b/i
];

const TRUSTED_ATS_OR_EMPLOYER_DOMAINS = [
  'greenhouse.io',
  'greenhouse-mail.io',
  'smartrecruiters.com',
  'lever.co',
  'workdayjobs.com',
  'myworkday.com',
  'ashbyhq.com',
  'pageuppeople.com',
  'icims.com',
  'successfactors.com',
  'bamboohr.com',
  'jobvite.com',
  'atomicsemi.com',
  'agilityrobotics.com',
  'samsung.com',
  'sra.samsung.com',
  'universalorlando.com',
  'vectormarketing.com',
  'vectorlive.com',
  'idtech.com'
];

export function parseGmailMessageToApplication(message) {
  const headers = headersToObject(message?.payload?.headers || []);
  const subject = headers.subject || '';
  const from = headers.from || '';
  const date = headers.date || message?.internalDate || '';
  const body = extractPlainTextFromGmailMessage(message);

  return parseConfirmationText({
    messageId: message?.id || headers['message-id'] || '',
    subject,
    from,
    date,
    body
  });
}

export function parseConfirmationText({ messageId = '', subject = '', from = '', date = '', body = '' } = {}) {
  const haystack = normalizeWhitespace(`${subject} ${body}`);
  const sourceUrl = extractBestSourceUrl(body);
  const sourceDomain = getDomain(sourceUrl) || inferDomainFromEmail(from);
  if (!looksLikeApplicationConfirmation(haystack, { subject, from, sourceDomain, sourceUrl })) return null;
  const status = inferApplicationStatus(haystack);

  const rawRole = firstMatch([
    subject,
    body
  ], [
    /job title\s*[:\-]\s*(.+?)(?:\n|\.|$)/i,
    /position\s*[:\-]\s*(.+?)(?:\n|\.|$)/i,
    /role\s*[:\-]\s*(.+?)(?:\n|\.|$)/i,
    /interview for\s+(?:the\s+)?([^.\n]{1,100}?)\s+(?:role|position|job)\b/i,
    /(?:regarding|about)\s+(?:the\s+)?([^.\n]{1,100}?)\s+(?:role|position|job)\b/i,
    /for your\s+([^.\n]{1,100}?)\s+application\b/i,
    /received your application for\s+(?:the\s+)?([^.\n]{1,100}?)\s+(?:role|position|job)\b/i,
    /applying\s+(?:for|to)\s+(?:the\s+)?([^.\n]{1,100}?)\s+(?:role|position|job)\b/i,
    /(?:application|applied)\s+(?:for|to)\s+(?:the\s+)?([^.\n]{1,100}?)\s+(?:role|position|job)\b/i,
    /interest in\s+(?:the\s+)?([^.\n]{1,100}?)\s+(?:role|position|job)\b/i,
    /\b(?:for|to)\b\s+(?:the\s+)?([^.\n]{1,100}?)\s+(?:position|role)\b/i,
    /your application for\s+(.+?)(?:\s+at\s+|\s+with\s+|\.|$)/i
  ]);
  const role = cleanRole(rawRole);

  const rawCompany = firstMatch([
    subject,
    body,
    from
  ], [
    /(?:company|employer)\s*[:\-]\s*(.+?)(?:\n|\.|$)/i,
    /thank you for applying to\s+(.+?)(?:[.!?]|$)/i,
    /thank you for your interest in employment at\s+(.+?)(?:[.!?]|$)/i,
    /thank you for your interest in\s+(?!the\s)([A-Z][A-Za-z0-9&' .-]{2,80})(?:[,!?.]|$)/i,
    /thanks for applying to work at\s+(.+?)(?:\s*[-–—.,]|\s+for\b|$)/i,
    /application received\s*[-:]\s*(.+?)(?:[.!?]|$)/i,
    /received your response for\s+(.+?)\s+job application/i,
    /\b(?:work at|at|with|to)\s+([A-Z][A-Za-z0-9&' ]{2,60})(?=\s*(?:[-–—.,]|for\b|has\b|was\b|$))/,
    /^"?([^"<]+?)"?\s*</
  ]);
  const company = cleanCompany(rawCompany) || companyFromDomain(sourceDomain);
  const jobId = firstMatch([body, subject], [
    /\b(?:job|requisition|req|posting)\s*(?:id|number|#)\s*[:#\-]?\s*([A-Za-z0-9._\-]+)/i,
    /\b(?:JR|REQ|R)-?\d{3,}\b/i
  ]);

  const companyLocation = firstMatch([body], [
    /(?:location|office)\s*[:\-]\s*(.+?)(?:\n|\.|$)/i
  ]);

  const salary = parseSalaryRange(body);
  const keywords = unique([
    ...role.split(/\s+/).filter((word) => word.length > 2),
    getDomain(sourceUrl)
  ]);

  return normalizeApplication({
    jobId,
    appliedAt: toIsoDate(date),
    appliedTime: toTimeValue(date),
    role,
    company: cleanCompany(company),
    companyLocation,
    salaryMin: salary.salaryMin,
    salaryMax: salary.salaryMax,
    salaryCurrency: salary.salaryCurrency || 'USD',
    sourceUrl,
    sourceDomain,
    status,
    contact: from,
    keywords,
    notes: `Imported from Gmail confirmation: ${subject}`.trim(),
    emailMessageIds: messageId ? [messageId] : []
  });
}

export function looksLikeApplicationConfirmation(text, metadata = {}) {
  const value = text || '';
  const subject = metadata.subject || '';
  const from = metadata.from || '';
  const sourceDomain = metadata.sourceDomain || inferDomainFromEmail(from);
  const sourceUrl = metadata.sourceUrl || '';
  if (isBlockedApplicationEmail({ text: value, subject, from, sourceDomain, sourceUrl })) return false;

  const hasApplicationSignal = APPLICATION_SIGNALS.some((pattern) => pattern.test(value));
  const hasLifecycleSignal = LIFECYCLE_SIGNALS.some((pattern) => pattern.test(value));
  if (!hasApplicationSignal && !hasLifecycleSignal) return false;
  const hasNonJobSignal = NON_JOB_APPLICATION_SIGNALS.some((pattern) => pattern.test(value));
  const hasEmploymentSignal = EMPLOYMENT_SIGNALS.some((pattern) => pattern.test(value));
  const trustedSource = isTrustedApplicationSource(sourceDomain, from);
  const directToUser = /\b(your|you|praharsh)\b/i.test(`${subject} ${value}`);
  const directApplication = DIRECT_APPLICATION_SIGNALS.some((pattern) => pattern.test(value));

  if (hasNonJobSignal && !hasEmploymentSignal) return false;
  return trustedSource || (directToUser && directApplication && hasEmploymentSignal) || (directApplication && hasEmploymentSignal && !isBulkSender(from));
}

export function isLikelyNonJobImportedApplication(application = {}) {
  const notes = normalizeWhitespace(application.notes);
  const importedFromGmail = /^Imported from Gmail confirmation:/i.test(notes)
    || toArray(application.emailMessageIds).length > 0;
  if (!importedFromGmail) return false;

  return isEducationAdmissionsMarketingEmail({
    text: [
      application.company,
      application.role,
      application.sourceUrl,
      application.sourceDomain,
      application.contact,
      toArray(application.keywords).join(' '),
      notes
    ].join(' '),
    subject: notes.replace(/^Imported from Gmail confirmation:\s*/i, ''),
    from: application.contact,
    sourceDomain: application.sourceDomain,
    sourceUrl: application.sourceUrl
  });
}

export function headersToObject(headers = []) {
  return headers.reduce((result, header) => {
    if (!header?.name) return result;
    result[header.name.toLowerCase()] = header.value || '';
    return result;
  }, {});
}

export function extractPlainTextFromGmailMessage(message) {
  const parts = collectParts(message?.payload || {});
  const plain = parts.find((part) => part.mimeType === 'text/plain' && part.data);
  const html = parts.find((part) => part.mimeType === 'text/html' && part.data);
  if (plain) return decodeBase64Url(plain.data);
  if (html) return stripHtml(decodeBase64Url(html.data));
  return safeText(message?.snippet);
}

function collectParts(part) {
  const parts = [];
  if (part.body?.data) {
    parts.push({
      mimeType: part.mimeType || '',
      data: part.body.data
    });
  }
  for (const child of part.parts || []) {
    parts.push(...collectParts(child));
  }
  return parts;
}

export function decodeBase64Url(value) {
  const normalized = safeText(value).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  if (!padded) return '';

  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf8');
  }

  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function stripHtml(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstMatch(values, patterns, options = {}) {
  for (const value of values) {
    const text = String(value || '');
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (!match) continue;
      return normalizeWhitespace(options.wholeMatch ? match[0] : (match[1] || match[0]));
    }
  }
  return '';
}

function cleanRole(value) {
  let text = normalizeWhitespace(value)
    .replace(/^your interest in\s+(?:the\s+)?/i, '')
    .replace(/^the\s+/i, '')
    .replace(/\s+(?:role|position|job)$/i, '')
    .replace(/\s*[-–—]\s*(?:we|we're|we are|thanks|thank you).*/i, '')
    .replace(/\s+(?:at|with)\s+[A-Z][A-Za-z0-9&' .-]{2,80}$/i, '')
    .trim();

  text = trimAtSentenceBoundary(text);
  if (!text || GENERIC_ROLE_VALUES.has(text.toLowerCase())) return '';
  if (text.length > 120 || text.split(/\s+/).length > 14) return '';
  if (/(application deadline|graduate program|scholarship|admission|fit in this)/i.test(text)) return '';
  return text;
}

function inferApplicationStatus(text) {
  for (const { status, patterns } of STATUS_PATTERNS) {
    if (patterns.some((pattern) => pattern.test(text))) return status;
  }
  return 'applied';
}

function cleanCompany(value) {
  let text = normalizeWhitespace(value)
    .replace(/^"?|"?$/g, '')
    .replace(/\s+(careers|jobs|talent acquisition)$/i, '')
    .replace(/\s*<.*$/, '')
    .trim();
  text = trimAtSentenceBoundary(text)
    .replace(/\s+(hiring team|recruiting team)$/i, '')
    .trim();
  if (!text || /@/.test(text) || /^(no-?reply|donotreply|notifications?)\b/i.test(text)) return '';
  if (text.length > 80 || text.split(/\s+/).length > 8) return '';
  return text;
}

function inferDomainFromEmail(from) {
  const domain = safeText(from).match(/@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/)?.[1] || '';
  return domain.replace(/^mail\./, '').replace(/^jobs\./, '').replace(/^careers\./, '');
}

function isBlockedApplicationEmail({ text, subject, from, sourceDomain, sourceUrl }) {
  const combined = `${subject} ${from} ${text}`;
  const domains = [sourceDomain, inferDomainFromEmail(from)].filter(Boolean);
  if (domains.some((domain) => BLOCKED_SENDER_OR_SOURCE_PATTERNS.some((pattern) => pattern.test(domain)))) return true;
  if (isEducationAdmissionsMarketingEmail({ text, subject, from, sourceDomain, sourceUrl })) return true;
  return BLOCKED_CONTENT_PATTERNS.some((pattern) => pattern.test(combined));
}

function isEducationAdmissionsMarketingEmail({ text, subject, from, sourceDomain, sourceUrl }) {
  const combined = normalizeWhitespace(`${subject} ${from} ${sourceDomain} ${sourceUrl} ${text}`);
  const senderLooksEducational = EDUCATION_SENDER_PATTERNS.some((pattern) => pattern.test(from || ''));
  const sourceLooksEducational = EDUCATION_SOURCE_PATTERNS.some((pattern) => pattern.test(`${sourceDomain} ${sourceUrl}`));
  const contentLooksEducational = EDUCATION_MARKETING_PATTERNS.some((pattern) => pattern.test(combined));
  const institutionContext = /\b(university|college|graduate|postgraduate|admissions?|student|campus)\b/i.test(combined)
    || /\.(?:edu|ac\.uk)\b/i.test(`${sourceDomain} ${sourceUrl}`);

  if (!contentLooksEducational || (!senderLooksEducational && !sourceLooksEducational && !institutionContext)) {
    return false;
  }

  return !hasStrongJobApplicationEvidence({ text: combined, from, sourceDomain, sourceUrl });
}

function hasStrongJobApplicationEvidence({ text, from, sourceDomain, sourceUrl }) {
  const combined = normalizeWhitespace(`${from} ${sourceDomain} ${sourceUrl} ${text}`);
  if (isTrustedApplicationSource(sourceDomain, from)) return true;
  return /\b(?:job|role|position|internship)\b.{0,80}\b(?:application|applied|received|submitted|confirmed)\b/i.test(combined)
    || /\b(?:application|applied|applying)\b.{0,80}\b(?:job|role|position|internship)\b/i.test(combined)
    || /\b(?:job|requisition|req|posting)\s*(?:id|number|#)\b/i.test(combined)
    || /\b(?:hiring team|recruiter|talent acquisition|human resources)\b/i.test(combined)
    || /\b(?:careers?|jobs?|employment|workdayjobs|greenhouse|lever|smartrecruiters|icims|ashby)\b/i.test(`${from} ${sourceDomain} ${sourceUrl}`);
}

function isTrustedApplicationSource(sourceDomain, from) {
  const domains = [sourceDomain, inferDomainFromEmail(from)].filter(Boolean);
  return domains.some((domain) => TRUSTED_ATS_OR_EMPLOYER_DOMAINS.some((trusted) => (
    domain === trusted || domain.endsWith(`.${trusted}`)
  )));
}

function isBulkSender(from) {
  return /(newsletter|digest|jobalert|no-?reply|donotreply|notification|via all alumni)/i.test(from || '');
}

function extractBestSourceUrl(text) {
  const urls = [...String(text || '').matchAll(/https?:\/\/[^\s<>"')]+/gi)]
    .map((match) => match[0].replace(/[.,;]+$/g, ''));
  if (!urls.length) return '';

  const useful = urls.filter((url) => !isUtilityUrl(url));
  return useful.find((url) => /(career|job|greenhouse|lever|workday|smartrecruiters|ashby|boards|apply)/i.test(url))
    || useful[0]
    || '';
}

function isUtilityUrl(url) {
  const domain = getDomain(url).toLowerCase();
  return [
    'drive.google.com',
    'docs.google.com',
    'google.com',
    'mail.google.com',
    'accounts.google.com',
    'gstatic.com',
    'googleusercontent.com',
    'list-manage.com'
  ].some((blocked) => domain === blocked || domain.endsWith(`.${blocked}`))
    || /unsubscribe|privacy|terms|preferences|tracking|utm_/i.test(url);
}

function trimAtSentenceBoundary(value) {
  return normalizeWhitespace(value)
    .replace(/\s+(?:your application|we have|we are|we're|thanks|thank you|if you|please)\b.*$/i, '')
    .replace(/[.!?]+$/g, '')
    .replace(/\s*[-–—]\s*$/g, '')
    .trim();
}

function companyFromDomain(domain) {
  const host = safeText(domain).toLowerCase();
  const known = {
    'agilityrobotics.com': 'Agility Robotics',
    'atomicsemi.com': 'Atomic Semi',
    'jotform.com': '',
    'sra.samsung.com': 'Samsung Research America',
    'universalorlando.com': 'Universal Orlando'
  };
  if (Object.hasOwn(known, host)) return known[host];
  const parts = host.split('.').filter(Boolean);
  const base = parts.length > 2 ? parts.at(-2) : parts[0];
  if (!base || ['google', 'drive', 'smartrecruiters', 'workdayjobs', 'greenhouse', 'lever'].includes(base)) return '';
  return base
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
