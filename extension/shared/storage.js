import { DEFAULT_SETTINGS, STORAGE_KEYS } from './constants.js';
import { findDuplicateApplication, mergeApplications, normalizeApplication } from './normalizer.js';
import { nowIso } from './utils.js';

function requireChromeStorage() {
  if (!globalThis.chrome?.storage?.local) {
    throw new Error('chrome.storage.local is not available in this context.');
  }
  return globalThis.chrome.storage.local;
}

export async function getApplications() {
  const storage = requireChromeStorage();
  const result = await storage.get(STORAGE_KEYS.applications);
  return Array.isArray(result[STORAGE_KEYS.applications])
    ? result[STORAGE_KEYS.applications].map((application) => normalizeApplication(application))
    : [];
}

export async function saveApplications(applications) {
  const storage = requireChromeStorage();
  const normalized = applications.map((application) => normalizeApplication(application));
  await storage.set({ [STORAGE_KEYS.applications]: normalized });
  return normalized;
}

export async function upsertApplication(application) {
  const existing = await getApplications();
  const normalizedInput = normalizeApplication(application);
  const duplicate = findDuplicateApplication(existing, normalizedInput);
  const result = mergeApplications(existing, [normalizedInput]);
  await saveApplications(result.applications);
  const saved = result.applications.find((item) => item.id === (duplicate?.id || normalizedInput.id))
    || result.applications.find((item) => item.emailMessageIds?.some((id) => normalizedInput.emailMessageIds.includes(id)))
    || result.applications[0];
  return {
    application: saved,
    created: result.created,
    updated: result.updated
  };
}

export async function upsertApplications(applications) {
  const existing = await getApplications();
  const result = mergeApplications(existing, applications);
  await saveApplications(result.applications);
  return result;
}

export async function updateApplication(id, patch) {
  const applications = await getApplications();
  const index = applications.findIndex((application) => application.id === id);
  if (index === -1) throw new Error('Application not found.');
  applications[index] = normalizeApplication({ ...applications[index], ...patch, updatedAt: nowIso() });
  await saveApplications(applications);
  return applications[index];
}

export async function deleteApplication(id) {
  const applications = await getApplications();
  const nextApplications = applications.filter((application) => application.id !== id);
  await saveApplications(nextApplications);
  return { deleted: applications.length - nextApplications.length };
}

export async function importApplications(applications) {
  if (!Array.isArray(applications)) throw new Error('Import file must include an applications array.');
  const existing = await getApplications();
  const result = mergeApplications(existing, applications);
  await saveApplications(result.applications);
  return result;
}

export async function replaceApplications(applications) {
  if (!Array.isArray(applications)) throw new Error('Applications must be an array.');
  return saveApplications(applications);
}

export async function getSettings() {
  const storage = requireChromeStorage();
  const result = await storage.get(STORAGE_KEYS.settings);
  return mergeSettings(DEFAULT_SETTINGS, result[STORAGE_KEYS.settings] || {});
}

export async function saveSettings(settings) {
  const storage = requireChromeStorage();
  const merged = mergeSettings(DEFAULT_SETTINGS, settings);
  await storage.set({ [STORAGE_KEYS.settings]: merged });
  return merged;
}

export async function updateSettings(patch) {
  const settings = await getSettings();
  return saveSettings(mergeSettings(settings, patch));
}

export async function clearAllLocalData() {
  const storage = requireChromeStorage();
  await storage.remove([STORAGE_KEYS.applications, STORAGE_KEYS.settings]);
}

function mergeSettings(base, patch) {
  return {
    ...base,
    ...patch,
    gmail: {
      ...base.gmail,
      ...(patch.gmail || {})
    },
    dashboard: {
      ...base.dashboard,
      ...(patch.dashboard || {})
    }
  };
}
