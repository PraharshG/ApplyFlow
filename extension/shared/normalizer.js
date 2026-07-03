import { APPLICATION_STATUSES } from './constants.js';
import {
  canonicalUrl,
  createId,
  getDomain,
  normalizeWhitespace,
  normalizeTime,
  parseSalaryNumber,
  slugText,
  toArray,
  toIsoDate,
  unique,
  nowIso
} from './utils.js';

const DEFAULT_APPLICATION = {
  jobId: '',
  appliedAt: '',
  appliedTime: '',
  role: '',
  company: '',
  companyLocation: '',
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: 'USD',
  sourceUrl: '',
  sourceDomain: '',
  status: 'applied',
  contact: '',
  resumeVariant: '',
  coverLetterVariant: '',
  keywords: [],
  notes: '',
  emailMessageIds: []
};

export function normalizeApplication(input = {}, existing = {}) {
  const merged = { ...DEFAULT_APPLICATION, ...existing, ...input };
  const timestamp = nowIso();
  const sourceUrl = canonicalUrl(merged.sourceUrl);
  const sourceDomain = normalizeWhitespace(merged.sourceDomain) || getDomain(sourceUrl);
  const status = APPLICATION_STATUSES.includes(merged.status) ? merged.status : 'applied';

  return {
    id: normalizeWhitespace(merged.id) || createId('app'),
    jobId: normalizeWhitespace(merged.jobId),
    appliedAt: toIsoDate(merged.appliedAt || timestamp),
    appliedTime: normalizeTime(merged.appliedTime),
    role: normalizeWhitespace(merged.role),
    company: normalizeWhitespace(merged.company),
    companyLocation: normalizeWhitespace(merged.companyLocation),
    salaryMin: parseSalaryNumber(merged.salaryMin),
    salaryMax: parseSalaryNumber(merged.salaryMax),
    salaryCurrency: normalizeWhitespace(merged.salaryCurrency) || 'USD',
    sourceUrl,
    sourceDomain,
    status,
    contact: normalizeWhitespace(merged.contact),
    resumeVariant: normalizeWhitespace(merged.resumeVariant),
    coverLetterVariant: normalizeWhitespace(merged.coverLetterVariant),
    keywords: unique(toArray(merged.keywords)),
    notes: normalizeWhitespace(merged.notes),
    emailMessageIds: unique(toArray(merged.emailMessageIds)),
    createdAt: normalizeWhitespace(merged.createdAt) || timestamp,
    updatedAt: normalizeWhitespace(merged.updatedAt) || timestamp
  };
}

export function applicationDedupeKey(application) {
  const normalized = normalizeApplication(application);
  const jobOrUrl = normalized.jobId || normalized.sourceUrl;
  if (jobOrUrl) return slugText(`${normalized.sourceDomain} ${jobOrUrl}`);
  return slugText(`${normalized.company} ${normalized.role} ${normalized.appliedAt}`);
}

export function findDuplicateApplication(applications, candidate) {
  const normalizedCandidate = normalizeApplication(candidate);
  const candidateEmails = new Set(normalizedCandidate.emailMessageIds);
  const candidateKey = applicationDedupeKey(normalizedCandidate);

  return applications.find((application) => {
    if (application.id === normalizedCandidate.id) return true;
    if (candidateEmails.size && application.emailMessageIds?.some((id) => candidateEmails.has(id))) return true;
    if (normalizedCandidate.sourceUrl && application.sourceUrl === normalizedCandidate.sourceUrl) return true;
    if (candidateKey && applicationDedupeKey(application) === candidateKey) return true;

    const sameCompanyRole = normalizedCandidate.company
      && normalizedCandidate.role
      && application.company
      && application.role
      && slugText(application.company) === slugText(normalizedCandidate.company)
      && slugText(application.role) === slugText(normalizedCandidate.role);
    const sameDate = application.appliedAt === normalizedCandidate.appliedAt;
    const sameCompany = normalizedCandidate.company
      && slugText(application.company) === slugText(normalizedCandidate.company);
    const incomingStatusUpdate = normalizedCandidate.status && normalizedCandidate.status !== 'applied';
    const incomingEmailUpdate = normalizedCandidate.emailMessageIds.length > 0 || Boolean(normalizedCandidate.contact);
    if (sameCompany && incomingStatusUpdate && (!normalizedCandidate.role || !application.role)) return true;
    if (sameCompanyRole && (incomingStatusUpdate || incomingEmailUpdate)) return true;
    return sameCompanyRole && sameDate;
  }) || null;
}

export function mergeApplicationRecord(existing, incoming) {
  const base = normalizeApplication(existing);
  const candidate = normalizeApplication(incoming, base);
  const merged = { ...base };

  for (const [key, value] of Object.entries(candidate)) {
    if (key === 'id' || key === 'createdAt') continue;
    if (Array.isArray(value)) {
      merged[key] = unique([...(base[key] || []), ...value]);
      continue;
    }
    if (key === 'status' && value && value !== 'applied' && value !== base.status) {
      merged[key] = value;
      continue;
    }
    if ((merged[key] == null || merged[key] === '') && value != null && value !== '') {
      merged[key] = value;
    }
  }

  merged.emailMessageIds = unique([
    ...(base.emailMessageIds || []),
    ...(candidate.emailMessageIds || [])
  ]);
  merged.keywords = unique([
    ...(base.keywords || []),
    ...(candidate.keywords || [])
  ]);
  merged.updatedAt = nowIso();
  return normalizeApplication(merged);
}

export function mergeApplications(existingApplications = [], incomingApplications = []) {
  const applications = existingApplications.map((application) => normalizeApplication(application));
  let created = 0;
  let updated = 0;

  for (const incoming of incomingApplications) {
    const normalized = normalizeApplication(incoming);
    const duplicate = findDuplicateApplication(applications, normalized);
    if (!duplicate) {
      applications.push(normalized);
      created += 1;
      continue;
    }
    const index = applications.findIndex((application) => application.id === duplicate.id);
    applications[index] = mergeApplicationRecord(duplicate, normalized);
    updated += 1;
  }

  applications.sort((a, b) => (b.appliedAt || '').localeCompare(a.appliedAt || ''));
  return { applications, created, updated };
}
