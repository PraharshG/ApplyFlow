import { CSV_FIELDS } from './constants.js';

export function csvEscape(value) {
  let text = Array.isArray(value) ? value.join('; ') : String(value ?? '');
  text = text.replace(/\r?\n/g, ' ');
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function applicationsToCsv(applications, fields = CSV_FIELDS) {
  const rows = [
    fields.map(csvEscape).join(',')
  ];

  for (const application of applications) {
    rows.push(fields.map((field) => csvEscape(application[field])).join(','));
  }

  return `${rows.join('\n')}\n`;
}

export function downloadTextFile(filename, contents, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportApplicationsJson(applications, settings = {}) {
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    schemaVersion: 1,
    applications,
    settings
  }, null, 2);
}
