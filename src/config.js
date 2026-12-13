'use strict';
// All run-time settings: app.config.json describes the web client (URLs and
// selectors); environment variables describe the load.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function num(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
}

function load() {
  const file = path.resolve(process.env.APP_CONFIG || path.join(ROOT, 'app.config.json'));
  if (!fs.existsSync(file)) {
    throw new Error(`${file} not found. Copy app.config.example.json to app.config.json and fill it in.`);
  }
  const app = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const key of ['loggedIn', 'composer', 'sentMessage']) {
    if (!app.selectors || !app.selectors[key]) throw new Error(`app.config.json: selectors.${key} is required`);
  }
  if (!app.chatUrlTemplate && !(app.selectors.searchInput && app.selectors.searchResult)) {
    throw new Error('app.config.json: set chatUrlTemplate, or selectors.searchInput and selectors.searchResult');
  }
  const stateMode = process.env.STATE_MODE || 'profile';
  if (!['profile', 'storage'].includes(stateMode)) throw new Error('STATE_MODE must be "profile" or "storage"');

  return {
    root: ROOT,
    app,
    baseUrl: process.env.BASE_URL || app.baseUrl,
    // profile: one Chromium profile directory per user (keeps everything,
    //          including non-extractable CryptoKeys; one browser per user).
    // storage: one storageState JSON per user (cookies, localStorage,
    //          IndexedDB), all users share browser processes. Lighter, but
    //          only works if the client's keys survive JSON serialisation.
    stateMode,
    stateDir: path.resolve(process.env.STATE_DIR || path.join(ROOT, stateMode === 'profile' ? 'profiles' : 'states')),
    resultsDir: path.resolve(process.env.RESULTS_DIR || path.join(ROOT, 'results')),
    userStart: num('USER_START', 0),
    userCount: num('USER_COUNT', 10),
    target: process.env.TARGET || '',
    messages: num('MESSAGES', 10),
    intervalMs: num('INTERVAL_MS', 5000),
    rampSeconds: num('RAMP_SECONDS', 60),
    burst: process.env.BURST === '1',
    timeoutMs: num('TIMEOUT_MS', 30000),
    usersPerBrowser: num('USERS_PER_BROWSER', 25),
    provisionConcurrency: num('PROVISION_CONCURRENCY', 5),
    approveHook: path.resolve(process.env.APPROVE_HOOK || path.join(ROOT, 'hooks', 'approve-qr.js')),
    headless: process.env.HEADFUL !== '1',
    ignoreHTTPSErrors: process.env.IGNORE_HTTPS_ERRORS === '1',
  };
}

function userIds(cfg) {
  return Array.from({ length: cfg.userCount }, (_, i) => cfg.userStart + i);
}

module.exports = { load, userIds };
