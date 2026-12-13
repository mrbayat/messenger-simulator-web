'use strict';
// Load run: every provisioned user opens the real web client, opens the chat
// with TARGET and sends MESSAGES messages. Phases:
//   1. connect  users come online spread over RAMP_SECONDS
//   2. send     once everyone is ready, each user sends one message every
//               INTERVAL_MS (BURST=1: the first message of all users goes out
//               at the same instant, otherwise sends are staggered)
const fs = require('fs');
const path = require('path');
const { load, userIds } = require('./config');
const { Browsers } = require('./browser');
const { sleep, stats, token } = require('./util');

const fill = (template, vars) => template.replace(/\{(\w+)\}/g, (m, key) => (key in vars ? vars[key] : m));

async function connect(cfg, browsers, user, metrics) {
  const started = Date.now();
  const context = await browsers.open(user);
  const page = context.pages()[0] || (await context.newPage());

  page.on('websocket', (ws) => {
    metrics.wsOpened += 1;
    ws.on('close', () => (metrics.wsClosed += 1));
    ws.on('socketerror', () => (metrics.wsErrors += 1));
  });
  page.on('response', (res) => {
    const status = res.status();
    if (status === 429 || status >= 500) {
      const key = `${status} ${new URL(res.url()).pathname}`;
      metrics.httpErrors[key] = (metrics.httpErrors[key] || 0) + 1;
    }
  });
  page.on('crash', () => (metrics.pageCrashes += 1));

  const sel = cfg.app.selectors;
  const url = cfg.app.chatUrlTemplate ? new URL(fill(cfg.app.chatUrlTemplate, { target: cfg.target }), cfg.baseUrl).href : cfg.baseUrl;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: cfg.timeoutMs });
  await page.locator(sel.loggedIn).first().waitFor({ timeout: cfg.timeoutMs });
  const onlineMs = Date.now() - started;

  if (!cfg.app.chatUrlTemplate) {
    await page.locator(sel.searchInput).first().fill(cfg.target, { timeout: cfg.timeoutMs });
    await page.locator(fill(sel.searchResult, { target: cfg.target })).first().click({ timeout: cfg.timeoutMs });
  }
  await page.locator(sel.composer).first().waitFor({ timeout: cfg.timeoutMs });
  return { page, onlineMs, chatReadyMs: Date.now() - started };
}

async function sendOne(cfg, page, runId, user, seq) {
  const sel = cfg.app.selectors;
  const sentAt = Date.now();
  const text = token(runId, user, seq, sentAt);
  const record = { runId, user, seq, sentAt, ok: false };
  try {
    await page.locator(sel.composer).first().fill(text, { timeout: cfg.timeoutMs });
    if (sel.sendButton) await page.locator(sel.sendButton).first().click({ timeout: cfg.timeoutMs });
    else await page.locator(sel.composer).first().press('Enter', { timeout: cfg.timeoutMs });
    // uiEchoMs: the client encrypted the message and showed it as outgoing.
    await page.locator(fill(sel.sentMessage, { text })).first().waitFor({ timeout: cfg.timeoutMs });
    record.uiEchoMs = Date.now() - sentAt;
    // ackMs: the client shows the server accepted it (sent tick), if configured.
    if (sel.ackedMessage) {
      await page.locator(fill(sel.ackedMessage, { text })).first().waitFor({ timeout: cfg.timeoutMs });
      record.ackMs = Date.now() - sentAt;
    }
    record.ok = true;
  } catch (err) {
    record.error = err.message.split('\n')[0];
  }
  return record;
}

async function main() {
  const cfg = load();
  if (!cfg.target) throw new Error('TARGET is required: what to type in search (or put in chatUrlTemplate) to reach the receiving user');
  const browsers = new Browsers(cfg);
  const users = userIds(cfg);
  const missing = users.filter((u) => !browsers.hasState(u));
  if (missing.length) throw new Error(`${missing.length} user(s) are not provisioned (first: ${missing[0]}). Run "npm run provision" first.`);

  const runId = process.env.RUN_ID || new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const outDir = path.join(cfg.resultsDir, runId);
  fs.mkdirSync(outDir, { recursive: true });
  const log = fs.createWriteStream(path.join(outDir, 'messages.jsonl'));
  const metrics = { wsOpened: 0, wsClosed: 0, wsErrors: 0, pageCrashes: 0, httpErrors: {} };
  const connectTimes = { onlineMs: [], chatReadyMs: [] };
  const connectFailures = [];
  const records = [];
  const startedAt = Date.now();

  let stopping = false;
  process.on('SIGINT', () => {
    if (stopping) process.exit(130);
    stopping = true;
    console.log('\nstopping after in-flight sends (Ctrl+C again to abort)');
  });

  console.log(`run ${runId}: ${users.length} users (${users[0]}..${users[users.length - 1]}) -> "${cfg.target}", ${cfg.messages} msg/user`);

  // Phase 1: connect.
  const gap = users.length > 1 ? (cfg.rampSeconds * 1000) / users.length : 0;
  const sessions = (
    await Promise.all(
      users.map(async (user, i) => {
        await sleep(i * gap);
        if (stopping) return null;
        try {
          const session = await connect(cfg, browsers, user, metrics);
          connectTimes.onlineMs.push(session.onlineMs);
          connectTimes.chatReadyMs.push(session.chatReadyMs);
          return { user, page: session.page };
        } catch (err) {
          connectFailures.push({ user, error: err.message.split('\n')[0] });
          return null;
        }
      }),
    )
  ).filter(Boolean);
  console.log(`connected ${sessions.length}/${users.length} in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);

  // Phase 2: send.
  const progress = setInterval(() => {
    const ok = records.filter((r) => r.ok).length;
    console.log(`  sent ${records.length}/${sessions.length * cfg.messages} (ok ${ok}, failed ${records.length - ok})`);
  }, 5000);
  const sendStartedAt = Date.now();
  await Promise.all(
    sessions.map(async ({ user, page }, i) => {
      if (!cfg.burst) await sleep((i / sessions.length) * cfg.intervalMs);
      for (let seq = 0; seq < cfg.messages && !stopping; seq++) {
        const tick = Date.now();
        const record = await sendOne(cfg, page, runId, user, seq);
        records.push(record);
        log.write(JSON.stringify(record) + '\n');
        if (seq < cfg.messages - 1) await sleep(Math.max(0, cfg.intervalMs - (Date.now() - tick)));
      }
    }),
  );
  clearInterval(progress);
  const sendSeconds = (Date.now() - sendStartedAt) / 1000;

  await new Promise((resolve) => log.end(resolve));
  // Sockets closed by our own teardown are not failures: snapshot first.
  const wsClosedDuringRun = metrics.wsClosed;
  await browsers.closeAll();

  const ok = records.filter((r) => r.ok);
  const errors = {};
  for (const r of records) if (!r.ok) errors[r.error] = (errors[r.error] || 0) + 1;
  const summary = {
    runId,
    target: cfg.target,
    users: { requested: users.length, connected: sessions.length, connectFailures },
    connect: { onlineMs: stats(connectTimes.onlineMs), chatReadyMs: stats(connectTimes.chatReadyMs) },
    messages: {
      attempted: records.length,
      ok: ok.length,
      failed: records.length - ok.length,
      perSecond: sendSeconds > 0 ? Number((ok.length / sendSeconds).toFixed(2)) : 0,
      uiEchoMs: stats(ok.map((r) => r.uiEchoMs)),
      ackMs: stats(ok.map((r) => r.ackMs)),
      errors,
    },
    transport: { wsOpened: metrics.wsOpened, wsClosedDuringRun, wsErrors: metrics.wsErrors, pageCrashes: metrics.pageCrashes, httpErrors: metrics.httpErrors },
  };
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
  console.log(`results: ${outDir}`);
  process.exit(summary.messages.failed || connectFailures.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
