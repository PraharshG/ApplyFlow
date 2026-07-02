import { APPLICATION_STATUSES } from './shared/constants.js';
import { normalizeApplication } from './shared/normalizer.js';
import { upsertApplication } from './shared/storage.js';

const form = document.querySelector('#jobForm');
const statusLine = document.querySelector('#statusLine');
const captureButton = document.querySelector('#captureButton');
const syncButton = document.querySelector('#syncButton');
const dashboardButton = document.querySelector('#dashboardButton');
const optionsButton = document.querySelector('#optionsButton');
const statusSelect = form.elements.status;

for (const status of APPLICATION_STATUSES) {
  const option = document.createElement('option');
  option.value = status;
  option.textContent = labelize(status);
  statusSelect.append(option);
}

form.elements.appliedAt.value = new Date().toISOString().slice(0, 10);
form.elements.appliedTime.value = currentTimeValue();
statusSelect.value = 'applied';

captureButton.addEventListener('click', async () => {
  await withBusy(captureButton, 'Capturing...', async () => {
    setStatus('Reading the active tab...');
    const response = await sendMessage({ type: 'captureCurrentTab' });
    fillForm(response.result);
    setStatus('Captured page details. Review before saving.', 'success');
  });
});

syncButton.addEventListener('click', async () => {
  await withBusy(syncButton, 'Syncing...', async () => {
    setStatus('Connecting to Gmail...');
    const response = await sendMessage({ type: 'gmailSync', options: { interactive: true } });
    const summary = response.result;
    setStatus(`Gmail sync complete: ${summary.created} new, ${summary.updated} updated.`, 'success');
  });
});

dashboardButton.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
});

optionsButton.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  await withBusy(form.querySelector('[type="submit"]'), 'Saving...', async () => {
    const application = normalizeApplication(readForm());
    const result = await upsertApplication(application);
    const action = result.created ? 'Saved' : 'Updated';
    setStatus(`${action} ${application.role || 'application'} at ${application.company || 'company'}.`, 'success');
  });
});

function readForm() {
  return {
    jobId: form.elements.jobId.value,
    appliedAt: form.elements.appliedAt.value,
    appliedTime: form.elements.appliedTime.value,
    role: form.elements.role.value,
    company: form.elements.company.value,
    companyLocation: form.elements.companyLocation.value,
    salaryMin: form.elements.salaryMin.value,
    salaryMax: form.elements.salaryMax.value,
    salaryCurrency: form.elements.salaryCurrency.value,
    sourceUrl: form.elements.sourceUrl.value,
    status: form.elements.status.value,
    contact: form.elements.contact.value,
    resumeVariant: form.elements.resumeVariant.value,
    coverLetterVariant: form.elements.coverLetterVariant.value,
    keywords: form.elements.keywords.value,
    notes: form.elements.notes.value
  };
}

function fillForm(application) {
  const fields = [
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
    'status',
    'contact',
    'resumeVariant',
    'coverLetterVariant',
    'notes'
  ];
  for (const field of fields) {
    if (application[field] == null) continue;
    form.elements[field].value = application[field];
  }
  form.elements.keywords.value = (application.keywords || []).join(', ');
}

async function sendMessage(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.ok) throw new Error(response?.error || 'Extension request failed.');
  return response;
}

async function withBusy(button, label, work) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    await work();
  } catch (error) {
    setStatus(error.message || String(error), 'error');
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function setStatus(message, kind = '') {
  statusLine.textContent = message;
  statusLine.className = `status-line ${kind}`.trim();
}

function labelize(value) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function currentTimeValue() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}
