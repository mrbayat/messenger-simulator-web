'use strict';
// Smoke test of the simulator against the mock app, in both state modes:
// provision -> run -> analyze, and check nothing was lost.
const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./mock-app');

const ROOT = path.resolve(__dirname, '..');
const USERS = Number(process.env.SMOKE_USERS || 4);
const MESSAGES = 3;

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'simulator-smoke-'));
  const receiverLog = path.join(tmp, 'receiver.log');
  const server = await start({ receiverLog });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const appConfig = path.join(tmp, 'app.config.json');
  fs.writeFileSync(
    appConfig,
    JSON.stringify({
      baseUrl,
      chatUrlTemplate: null,
      qr: { requestUrlPattern: '/api/auth/v1/qr/request', completeUrlPattern: '/api/auth/v1/qr/complete' },
      selectors: {
        loggedIn: '#chat-list',
        searchInput: '#search',
        searchResult: ".result:has-text('{target}')",
        composer: '#composer',
        sendButton: null,
        sentMessage: ".msg.out:has-text('{text}')",
        ackedMessage: ".msg.out.acked:has-text('{text}')",
      },
    }),
  );

  let failed = false;
  try {
    for (const mode of ['profile', 'storage']) {
      fs.writeFileSync(receiverLog, '');
      const env = {
        ...process.env,
        APP_CONFIG: appConfig,
        APPROVE_HOOK: path.join(__dirname, 'mock-approve.js'),
        STATE_MODE: mode,
        STATE_DIR: path.join(tmp, mode),
        RESULTS_DIR: path.join(tmp, 'results'),
        RUN_ID: `smoke-${mode}`,
        USER_COUNT: String(USERS),
        MESSAGES: String(MESSAGES),
        INTERVAL_MS: '300',
        RAMP_SECONDS: '1',
        TARGET: 'receiver',
      };
      // Async on purpose: the mock server lives in this process's event loop.
      const node = async (script, ...args) => (await promisify(execFile)(process.execPath, [path.join(ROOT, script), ...args], { env })).stdout;
      console.log(`--- ${mode}: provision`);
      process.stdout.write(await node('src/provision.js'));
      console.log(`--- ${mode}: run`);
      await node('src/run.js');
      await new Promise((r) => setTimeout(r, 200)); // let the mock "deliver" the tail
      const messages = path.join(tmp, 'results', `smoke-${mode}`, 'messages.jsonl');
      const report = JSON.parse(await node('src/analyze.js', messages, receiverLog));
      console.log(`--- ${mode}: analyze`, JSON.stringify(report));
      const expected = USERS * MESSAGES;
      if (report.sentOk !== expected || report.received !== expected || report.lost || report.duplicates) {
        failed = true;
        console.error(`${mode}: FAILED, expected ${expected} sent and received`);
      }
    }
  } catch (err) {
    failed = true;
    console.error(err.stdout || '', err.stderr || err.message);
  } finally {
    server.closeAllConnections();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(failed ? 'SMOKE FAILED' : 'SMOKE OK');
  process.exit(failed ? 1 : 0);
}

main();
