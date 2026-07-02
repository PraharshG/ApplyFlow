import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const manifestPath = path.join(repoRoot, 'extension', 'manifest.json');
const envPaths = [
  path.join(repoRoot, '.env'),
  path.join(repoRoot, '.env.local')
];

function parseEnv(contents) {
  const values = {};
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    values[key] = rawValue.trim().replace(/^['"]|['"]$/g, '');
  }
  return values;
}

function loadEnv() {
  const merged = {};
  for (const envPath of envPaths) {
    if (!fs.existsSync(envPath)) continue;
    Object.assign(merged, parseEnv(fs.readFileSync(envPath, 'utf8')));
  }
  return merged;
}

const env = {
  ...loadEnv(),
  ...process.env
};

const clientId = env.APPLYFLOW_GOOGLE_OAUTH_CLIENT_ID || env.GOOGLE_OAUTH_CLIENT_ID;

if (!clientId || clientId.includes('your-chrome-extension-client-id')) {
  console.error('Missing APPLYFLOW_GOOGLE_OAUTH_CLIENT_ID.');
  console.error('Copy .env.example to .env.local, add your Chrome Extension OAuth client ID, then run npm run configure again.');
  process.exit(1);
}

if (!clientId.endsWith('.apps.googleusercontent.com')) {
  console.warn('Warning: OAuth client IDs usually end with .apps.googleusercontent.com. Continuing anyway.');
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.oauth2 = manifest.oauth2 || {};
manifest.oauth2.client_id = clientId;
manifest.oauth2.scopes = [
  'https://www.googleapis.com/auth/gmail.readonly'
];

fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Updated ${path.relative(repoRoot, manifestPath)} with the configured Google OAuth client ID.`);
