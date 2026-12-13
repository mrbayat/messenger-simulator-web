'use strict';
// Opens one isolated browser context per simulated user and restores (or
// saves) that user's client-side state, which is where the E2EE keys live.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ARGS = [
  '--disable-dev-shm-usage',
  // Keep timers and rendering at full speed in pages that are never focused,
  // otherwise Chromium throttles them and the client looks slower than it is.
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
];

class Browsers {
  constructor(cfg) {
    this.cfg = cfg;
    this.shared = []; // storage mode: [{ browser, users }]
    this.contexts = new Set();
  }

  statePath(user) {
    const name = this.cfg.stateMode === 'profile' ? `user-${user}` : `user-${user}.json`;
    return path.join(this.cfg.stateDir, name);
  }

  hasState(user) {
    const file = this.statePath(user);
    return this.cfg.stateMode === 'profile' ? fs.existsSync(path.join(file, '.provisioned')) : fs.existsSync(file);
  }

  async open(user, { fresh = false } = {}) {
    const { cfg } = this;
    const options = { ignoreHTTPSErrors: cfg.ignoreHTTPSErrors, viewport: { width: 1280, height: 800 } };
    const file = this.statePath(user);
    let context;
    if (cfg.stateMode === 'profile') {
      if (fresh) fs.rmSync(file, { recursive: true, force: true });
      fs.mkdirSync(file, { recursive: true });
      context = await chromium.launchPersistentContext(file, { ...options, headless: cfg.headless, args: ARGS });
    } else {
      const browser = await this.sharedBrowser();
      context = await browser.newContext(fresh ? options : { ...options, storageState: file });
    }
    this.contexts.add(context);
    context.on('close', () => this.contexts.delete(context));
    return context;
  }

  // Persist a freshly logged-in user's state so later runs skip the login.
  async save(user, context) {
    const file = this.statePath(user);
    if (this.cfg.stateMode === 'profile') {
      fs.writeFileSync(path.join(file, '.provisioned'), new Date().toISOString());
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await context.storageState({ path: file, indexedDB: true });
    }
  }

  async sharedBrowser() {
    let slot = this.shared.find((s) => s.users < this.cfg.usersPerBrowser);
    if (!slot) {
      slot = { users: 0, browser: null };
      this.shared.push(slot);
      slot.browser = chromium.launch({ headless: this.cfg.headless, args: ARGS });
    }
    slot.users += 1;
    return slot.browser;
  }

  async closeAll() {
    await Promise.allSettled([...this.contexts].map((c) => c.close()));
    await Promise.allSettled(this.shared.map(async (s) => (await s.browser).close()));
  }
}

module.exports = { Browsers };
