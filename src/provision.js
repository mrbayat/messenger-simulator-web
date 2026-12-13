'use strict';
// One-time setup: log every simulated user into the web client and save the
// resulting browser state. For each user it opens the web client, captures the
// QR login request the page makes, and hands it to the approve hook, which
// plays the primary (Android) device and approves the login.
const fs = require('fs');
const { load, userIds } = require('./config');
const { Browsers } = require('./browser');
const { pool } = require('./util');

async function provisionUser(cfg, browsers, approve, user) {
  const context = await browsers.open(user, { fresh: true });
  try {
    const page = context.pages()[0] || (await context.newPage());
    const qrSeen = page.waitForResponse(
      (res) => res.url().includes(cfg.app.qr.requestUrlPattern) && res.request().method() !== 'OPTIONS',
      { timeout: cfg.timeoutMs },
    );
    qrSeen.catch(() => {}); // reported below; avoid an unhandled rejection if goto fails first
    await page.goto(cfg.baseUrl, { waitUntil: 'domcontentloaded', timeout: cfg.timeoutMs });
    const res = await qrSeen;
    if (!res.ok()) throw new Error(`QR request failed with HTTP ${res.status()}`);
    const text = await res.text();
    let body = text;
    try {
      body = JSON.parse(text);
    } catch (_) {
      /* not JSON: pass the raw text */
    }

    await approve({ userIndex: user, page, qrResponse: { url: res.url(), status: res.status(), body }, config: cfg });

    await page.locator(cfg.app.selectors.loggedIn).first().waitFor({ timeout: cfg.timeoutMs });
    // Let the client finish writing keys and sessions to IndexedDB.
    await page.waitForLoadState('networkidle', { timeout: cfg.timeoutMs }).catch(() => {});
    await browsers.save(user, context);
  } finally {
    await context.close();
  }
}

async function main() {
  const cfg = load();
  if (!fs.existsSync(cfg.approveHook)) {
    throw new Error(`Approve hook ${cfg.approveHook} not found. Copy hooks/approve-qr.example.js and implement it.`);
  }
  const approve = require(cfg.approveHook);
  if (typeof approve !== 'function') throw new Error('The approve hook must export an async function');

  const browsers = new Browsers(cfg);
  const force = process.env.FORCE === '1';
  const todo = userIds(cfg).filter((u) => force || !browsers.hasState(u));
  console.log(`provisioning ${todo.length} user(s) (${cfg.userCount - todo.length} already done), mode=${cfg.stateMode}`);

  const failed = [];
  await pool(todo, cfg.provisionConcurrency, async (user) => {
    try {
      await provisionUser(cfg, browsers, approve, user);
      console.log(`user ${user}: ok`);
    } catch (err) {
      failed.push(user);
      console.error(`user ${user}: FAILED ${err.message.split('\n')[0]}`);
    }
  });
  await browsers.closeAll();
  console.log(`done: ${todo.length - failed.length} ok, ${failed.length} failed${failed.length ? ` (${failed.join(', ')})` : ''}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
