# ApplyFlow

ApplyFlow is a local-first Chrome extension for tracking job applications, importing Gmail confirmation emails, exporting CSV/JSON files, and learning which parts of the job search are working.

The extension is not published on the Chrome Web Store. It is designed to be loaded locally as an unpacked Manifest V3 extension.

## Features

- Capture job details from the active tab using `JobPosting` JSON-LD, meta tags, page titles, URL parameters, and common job-board hints.
- Auto-capture applications from job pages when you click application submit/apply actions or land on confirmation pages.
- Save and edit application records locally in `chrome.storage.local`.
- Sync Gmail application confirmations and direct employer/ATS replies through Chrome Identity and the Gmail API after you configure your own Google OAuth client.
- Export all records as CSV or JSON; import JSON backups back into the local store.
- View dashboard analytics for pipeline status, response rate, follow-ups, stale applications, source effectiveness, salary ranges, locations, companies, role keywords, variant performance, timing, keyword gaps, and market clusters.

## Tracked Data

Each application stores:

- `id`, `jobId`, `appliedAt`, `appliedTime`
- `role`, `company`, `companyLocation`
- `salaryMin`, `salaryMax`, `salaryCurrency`
- `sourceUrl`, `sourceDomain`
- `status`, `contact`
- `resumeVariant`, `coverLetterVariant`
- `keywords`, `notes`
- `emailMessageIds`, `createdAt`, `updatedAt`

## Privacy Model

ApplyFlow has no backend and does not use `chrome.storage.sync`. Your working database stays in local Chrome extension storage for the current browser profile. Use the dashboard's CSV and JSON buttons when you want downloadable files.

Gmail sync uses the read-only Gmail scope:

```text
https://www.googleapis.com/auth/gmail.readonly
```

The extension only requests the permissions declared in `extension/manifest.json`: `storage`, `activeTab`, `scripting`, `identity`, and Gmail API host access.

## Setup

Requirements:

- Google Chrome
- Node.js 20 or newer
- A Google account if you want Gmail sync

Clone the repo:

```bash
git clone https://github.com/PraharshG/ApplyFlow.git
cd ApplyFlow
```

Run tests:

```bash
npm test
```

### Load The Extension Locally

1. Open Chrome and go to `chrome://extensions`.
2. Enable Developer Mode.
3. Click Load unpacked.
4. Select the `extension/` folder in this repo.
5. Pin ApplyFlow from the Chrome toolbar.
6. Open a job page, click ApplyFlow, then use Capture Page.

The dashboard is available from the popup or by opening:

```text
chrome-extension://<your-extension-id>/dashboard.html
```

### Configure Gmail Sync

Gmail sync needs your own Chrome Extension OAuth client ID.

1. Load the unpacked extension once from `chrome://extensions`.
2. Copy the extension ID shown on the ApplyFlow extension card.
3. Open the [Google Cloud Console](https://console.cloud.google.com/).
4. Create or select a project.
5. Enable the [Gmail API](https://developers.google.com/gmail/api).
6. Go to APIs & Services, then Credentials.
7. Create an OAuth client ID.
8. Choose Chrome Extension as the application type.
9. Paste the ApplyFlow extension ID from Chrome.
10. Copy the generated OAuth client ID.
11. Create `.env.local` from the example:

```bash
cp .env.example .env.local
```

12. Put your OAuth client ID in `.env.local`:

```text
APPLYFLOW_GOOGLE_OAUTH_CLIENT_ID=your-client-id.apps.googleusercontent.com
```

13. Inject it into the local manifest:

```bash
npm run configure
```

14. Return to `chrome://extensions` and reload ApplyFlow.
15. Open ApplyFlow Options and click Authorize or Sync Gmail.

The OAuth client ID is user-specific configuration. It is not a secret, but avoid committing your personal manifest change unless you intend to share that client ID.

### Gmail OAuth Troubleshooting

If Google shows an OAuth error page with request details like `scope=https://www.googleapis.com/auth/gmail.readonly`, check these items:

- The Google Cloud OAuth client application type must be Chrome Extension, not Web application or Desktop app.
- The extension ID in Google Cloud must exactly match the Extension ID shown on the ApplyFlow Options page.
- After changing `.env.local`, run `npm run configure`, then reload ApplyFlow in `chrome://extensions`.
- If your Google Cloud OAuth consent screen is in Testing mode, add your Gmail account under Audience/Test users.
- If you loaded ApplyFlow from a different folder or Chrome profile, Chrome may assign a different unpacked extension ID. Create a new Chrome Extension OAuth client for the new ID or keep using the same local path/profile.

Chrome's OAuth manifest docs also recommend setting an extension `key` when you need a stable extension ID during development.

## Usage

Capture a job from a website:

1. Open a job posting in Chrome.
2. Apply normally.
3. ApplyFlow will try to auto-save when you click an application submit/apply action or when the site shows an application confirmation page.
4. Use the popup Capture Page button only as a manual fallback when a site blocks or hides enough job details that auto-capture cannot infer them.
5. Review or edit the saved record in the dashboard.

Add resume and cover-letter variant names when you want ApplyFlow to compare which materials produce better response rates.

Use Gmail sync:

1. Finish the Gmail setup above.
2. Open the popup or Options page.
3. Keep Deep Scan enabled when you want the most complete import. It scans broad recent Gmail results first, then falls back to targeted job/recruiter searches.
4. Adjust Gmail Days and Gmail Max if needed. Gmail Max defaults to 5,000 and can be raised to 20,000 total discovered emails; Gmail itself is still paged in 500-message chunks.
5. Click Sync Gmail.
6. Review imported applications and status updates in the dashboard.

Gmail sync searches broad recent mail, confirmations, ATS senders, recruiter replies, interview/assessment messages, rejection updates, and offer messages. Multiple emails for the same company and role are merged into one application record when they represent later replies or status updates.

Graduate admissions and university-program marketing emails are filtered out during Gmail sync. When sync finds older imported rows that match those non-job patterns, it removes them from local ApplyFlow storage and reports the count in the Options status line.

Export data:

1. Open Dashboard.
2. Click CSV for a spreadsheet-ready export.
3. Click JSON for a backup file that can be imported later.

## Analytics Ideas

The dashboard currently computes:

- Application velocity by month.
- Pipeline funnel by status.
- Response rate across all applications.
- Source effectiveness by domain.
- Follow-up candidates after your configured threshold.
- Stale active applications after your configured threshold.
- Salary midpoint summary.
- Top locations, companies, and role keywords.
- Resume variant response rates and offer counts.
- Cover-letter variant response rates and offer counts.
- Best weekdays and time bands to apply.
- Keyword gaps between response-positive and no-response applications.
- Follow-up recommendations grouped by company/contact.
- Duplicate company saturation warnings.
- Market map clusters by location, salary band, and role family.

Future analytics worth adding:

- Trend comparisons between the current month and previous months.
- Source quality over time, not just lifetime performance.
- Suggested weekly application targets based on response goals.
- Interview conversion rates by role family and company type.
- Offer probability estimates once enough historical outcomes exist.

## Architecture

```text
extension/
  background/service-worker.js   MV3 message handling, tab capture, Gmail sync
  content/jobExtractor.js        Active-page job extraction helper
  shared/                        Storage, parsing, normalization, export, analytics
  popup.html/js                  Capture and quick save UI
  dashboard.html/js              Table, analytics, import/export
  options.html/js                Gmail and local settings
scripts/
  configure-extension.mjs        Injects OAuth client ID into manifest.json
test/
  *.test.mjs                     Dependency-free node:test coverage
```

## Development

Run the test suite:

```bash
npm test
```

Reload the extension in `chrome://extensions` after changing files under `extension/`.

Useful docs:

- [Chrome Extensions: load unpacked](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
- [Chrome Identity API](https://developer.chrome.com/docs/extensions/reference/api/identity)
- [Chrome OAuth2 manifest field](https://developer.chrome.com/docs/extensions/reference/manifest/oauth2)
- [Chrome storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)
- [Gmail API messages.list](https://developers.google.com/gmail/api/reference/rest/v1/users.messages/list)
- [Gmail API messages.get](https://developers.google.com/gmail/api/reference/rest/v1/users.messages/get)

## Roadmap

- Add richer job-board-specific extractors for LinkedIn, Greenhouse, Lever, Workday, Indeed, Ashby, and company ATS pages.
- Add inline application editing beyond status and notes.
- Add dashboard charts with trend comparisons.
- Add optional local file-backed storage using browser file picker APIs.
- Add Outlook support through a separate provider adapter.
