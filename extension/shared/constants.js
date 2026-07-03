export const APPLICATION_STATUSES = [
  'wishlist',
  'applied',
  'followed_up',
  'interviewing',
  'offer',
  'rejected',
  'ghosted',
  'withdrawn'
];

export const ACTIVE_STATUSES = new Set([
  'wishlist',
  'applied',
  'followed_up',
  'interviewing'
]);

export const RESPONSE_STATUSES = new Set([
  'interviewing',
  'offer',
  'rejected'
]);

export const DEFAULT_SETTINGS = {
  gmail: {
    daysBack: 90,
    maxResults: 5000,
    deepScan: true,
    lastSyncAt: null,
    lastSyncSummary: null
  },
  dashboard: {
    staleAfterDays: 21,
    followUpAfterDays: 7
  }
};

export const STORAGE_KEYS = {
  applications: 'applyflow.applications',
  settings: 'applyflow.settings'
};

export const CSV_FIELDS = [
  'id',
  'jobId',
  'appliedAt',
  'appliedTime',
  'role',
  'company',
  'companyLocation',
  'salaryMin',
  'salaryMax',
  'salaryCurrency',
  'sourceUrl',
  'sourceDomain',
  'status',
  'contact',
  'resumeVariant',
  'coverLetterVariant',
  'keywords',
  'notes',
  'emailMessageIds',
  'createdAt',
  'updatedAt'
];
