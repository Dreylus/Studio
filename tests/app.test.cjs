// Tests mock only the native OS authentication result. Device prompts and
// native scrolling still require a physical-device check.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(fs.readFileSync(path.join(__dirname, '../web/index.html')));
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
    const url = `http://127.0.0.1:${server.address().port}`;
    const newContext = async ({ reducedMotion = 'reduce', seed } = {}) => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion });
      await context.route('https://**/*', r => r.abort());
      await context.addInitScript(seed => {
        window.requests = [];
        window.SmoreNative = { setDark() {}, setIcon() {}, authenticate(id) { window.requests.push(id); } };
        if (seed && !sessionStorage.getItem('test-seeded')) {
          for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, JSON.stringify(value));
          sessionStorage.setItem('test-seeded', 'true');
        }
      }, seed);
      return context;
    };
    const context = await newContext(), page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const count = () => page.evaluate(() => window.requests.length);
    const answer = (success, target = page) => target.evaluate(success => window.__studioAuthResult(window.requests.at(-1), success), success);
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('smore:profiles-v1')));
    const settings = async (target = page) => {
      const before = await target.evaluate(() => window.requests.length);
      await target.locator('#btn-me').click();
      assert.equal(await target.evaluate(() => window.requests.length), before + 1);
      await answer(true, target);
      await target.locator('[data-settings-section="profiles"]').waitFor({ state: 'visible' });
    };
    const section = async (name, target = page) => {
      if (!await target.locator(`[data-settings-section="${name}"]`).count()) await target.locator('[data-settings-home]').click();
      await target.locator(`[data-settings-section="${name}"]`).click();
      await target.locator('[data-settings-home]').waitFor({ state: 'visible' });
    };
    const close = async (target = page) => {
      await target.getByRole('button', { name: 'Done', exact: true }).click();
      await target.locator('#layer .sheet').waitFor({ state: 'detached' });
    };
    const noEditing = async (target = page) => {
      assert.equal(await target.locator('#view [data-inline],#view [data-pick],#view [data-edit],#top [data-inline],#top [data-pick]').count(), 0);
      assert.equal(await target.locator('[contenteditable="true"],[contenteditable="plaintext-only"]').count(), 0);
      assert.equal(await target.locator('#top-name').getAttribute('aria-label'), null);
      assert.equal(await target.locator('#top-icon').getAttribute('aria-label'), null);
    };
    const total = () => page.locator('#view [data-subs]').getAttribute('aria-label').then(label => Number(label.replace(/[^\d]/g, '')));
    const growth = before => page.waitForFunction(before => Number(document.querySelector('#view [data-subs]').getAttribute('aria-label').replace(/[^\d]/g, '')) > before, before);
    await page.goto(url);

    // Locked editing exposes no inline fields, image pickers or edit shortcuts.
    await noEditing(); await page.locator('#view [data-subs]').dblclick(); await noEditing();
    assert(!/Sample data/i.test(await page.locator('#view').innerText()));
    assert.equal(await page.locator('[data-home-period]').count(), 1);
    assert.equal(await page.locator('[data-home-period] svg').count(), 0);
    await page.locator('#btn-me').click(); assert.equal(await page.locator('[data-settings-section]').count(), 0);
    await answer(false); assert.equal(await page.locator('[data-settings-section]').count(), 0);
    await settings();
    const categories = await page.locator('[data-settings-section]').evaluateAll(nodes => nodes.map(n => n.dataset.settingsSection));
    for (const id of ['profiles', 'live', 'channel', 'appearance', 'editing', 'videos', 'security']) assert(categories.includes(id));
    assert.equal(await page.locator('#cfg-channel,#live-mode,#profile-name').count(), 0, 'Settings landing page must not show every setting at once');
    const menuAuthCount=await count();await section('security');
    assert.equal(await page.evaluate(()=>window.smoreBack()),true);
    await page.locator('[data-settings-section="profiles"]').waitFor({state:'visible'});
    assert.equal(await count(),menuAuthCount,'Back within Settings must keep the authenticated session');
    await close(); await settings();

    // Growth uses configurable random gains/pauses by default; off really stops.
    await section('live');
    assert.equal(await page.locator('[data-toggle-live]').getAttribute('aria-checked'), 'true');
    assert.equal(await page.locator('#live-mode').inputValue(), 'random');
    await page.locator('#live-max-gain').fill('10'); await page.locator('#live-min-gain').fill('10');
    await page.locator('#live-min-wait').fill('0.1'); await page.locator('#live-max-wait').fill('0.1');
    await growth(await total()); await page.locator('[data-toggle-live]').click();
    const stopped = await total(); await page.waitForTimeout(600); assert.equal(await total(), stopped);
    await page.locator('#live-mode').selectOption('steady');
    await page.locator('#live-amount').fill('10'); await page.locator('#live-seconds').fill('0.1');
    await page.locator('#live-mode').selectOption('random');

    // The opt-in restores actual editing, and opting out removes it completely.
    await section('editing'); assert.equal(await page.locator('[data-toggle-qe]').getAttribute('aria-checked'), 'false');
    await page.locator('[data-toggle-qe]').click(); await close();
    const inline = page.locator('#view [data-inline="channel"]');
    await inline.click(); await inline.fill('Edited inline'); await inline.press('Enter');
    assert.equal(await page.locator('#view h1').innerText(), 'Edited inline');
    await settings(); await section('editing'); await page.locator('[data-toggle-qe]').click(); await close();
    await noEditing(); await page.reload(); await noEditing();

    // Profiles isolate pictures, complete dashboard data, and growth preferences.
    await settings(); await section('channel');
    await page.locator('#cfg-channel').fill('Channel A'); await page.locator('#cfg-subs').fill('12345');
    await page.locator('#up-avatar').setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: fs.readFileSync(path.join(__dirname, '../ios/icons/AppIcon60x60@2x.png')) });
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('smore:profiles-v1')).items[0].cfg.avatar?.startsWith('data:'));
    await section('profiles'); await page.locator('#profile-name').fill('Second profile'); await page.locator('[data-new-profile]').click();
    await section('live');
    if (await page.locator('[data-toggle-live]').getAttribute('aria-checked') === 'true') await page.locator('[data-toggle-live]').click();
    await section('channel'); assert.notEqual(await page.locator('#cfg-channel').inputValue(), 'Channel A');
    await page.locator('#cfg-channel').fill('Channel B'); await page.locator('#cfg-subs').fill('500');
    await section('profiles'); const rows = page.locator('.profile-row'); assert.equal(await rows.count(), 2);
    await rows.first().getByRole('button', { name: 'Load', exact: true }).click();
    await section('channel'); assert.equal(await page.locator('#cfg-channel').inputValue(), 'Channel A');
    assert.equal(await page.locator('#cfg-subs').inputValue(), '12345');
    const all = await stored(); assert.equal(all.items[1].cfg.channel, 'Channel B');
    assert(all.items.every(p => Array.isArray(p.cfg.videos) && Array.isArray(p.cfg.comments)));
    assert(all.items[0].cfg.avatar.startsWith('data:')); assert.equal(all.items[1].cfg.avatar, null);
    assert.equal(all.items[0].cfg.liveSubs.minGain, 10); assert.equal(all.items[0].cfg.liveSubs.maxWait, 0.1);

    // Storage exhaustion prevents a switch without discarding the current edits.
    await page.locator('#cfg-channel').fill('Keep these unsaved edits');
    await page.evaluate(() => { window.originalSetItem = Storage.prototype.setItem; Storage.prototype.setItem = function(k, v) { if (k === 'smore:profiles-v1') throw new Error('Quota exceeded'); return window.originalSetItem.call(this, k, v); }; });
    await section('profiles'); await rows.last().getByRole('button', { name: 'Load', exact: true }).click();
    assert.equal((await stored()).active, all.active);
    await section('channel'); assert.equal(await page.locator('#cfg-channel').inputValue(), 'Keep these unsaved edits');
    await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
    await page.locator('#cfg-channel').fill('Channel A'); await section('profiles'); await page.locator('[data-save-profile]').click();
    await page.reload(); await settings(); await section('channel');
    assert.equal(await page.locator('#cfg-channel').inputValue(), 'Channel A'); assert.equal(await page.locator('#cfg-subs').inputValue(), '12345');
    await section('live'); assert.equal(await page.locator('#live-max-gain').inputValue(), '10');
    await page.locator('[data-toggle-live]').click(); await close(); await growth(await total()); await noEditing();
    await settings(); await section('live'); await page.locator('[data-toggle-live]').click(); await close();

    // No protected route or deep link bypasses native authentication.
    for (const target of ['content', 'analytics', 'community', 'earn']) {
      const before = await count(); await page.locator(`[data-tab="${target}"]`).click(); assert.equal(await count(), before + 1);
      assert.equal(await page.locator('[aria-current="page"]').getAttribute('data-tab'), 'dashboard'); await answer(false);
      await page.locator(`[data-tab="${target}"]`).click(); await answer(true);
      await page.waitForFunction(target => document.querySelector('[aria-current="page"]').dataset.tab === target, target); await noEditing();
      if (target === 'earn') assert(await page.locator('#view [data-sheet="period"] svg').count() > 0, 'Earn date-range arrow must remain');
      await page.locator('[data-tab="dashboard"]').click();
    }
    await page.evaluate(() => { location.hash = 'analytics'; }); await page.waitForFunction(() => location.hash === '#dashboard');
    assert.equal(await page.locator('[aria-current="page"]').getAttribute('data-tab'), 'dashboard'); await answer(false);
    await page.locator('#btn-me').click(); await page.evaluate(() => window.__studioRelock()); await answer(true);
    assert.equal(await page.locator('[data-settings-section]').count(), 0);

    // Confirmation, duplication and reset preserve the other saved profiles.
    await settings(); await section('profiles');
    await page.locator('[data-delete-profile]').last().click(); assert.equal(await rows.count(), 2);
    await page.locator('[data-delete-profile]').last().click(); assert.equal(await rows.count(), 1);
    await page.locator('#profile-name').fill('Copied profile'); await page.locator('[data-copy-profile]').click(); assert.equal(await rows.count(), 2);
    const copied = await stored();
    for (const field of ['channel', 'subs', 'avatar', 'videos', 'comments', 'quickEdit']) assert.deepEqual(copied.items[0].cfg[field], copied.items[1].cfg[field]);
    await page.locator('[data-reset]').click(); await page.locator('[data-reset]').click();
    await rows.first().getByRole('button', { name: 'Load', exact: true }).click();
    await section('channel'); assert.equal(await page.locator('#cfg-channel').inputValue(), 'Channel A');
    await page.locator('[data-settings-home]').click();
    if (process.env.STUDIO_SCREENSHOT) await page.screenshot({ path: process.env.STUDIO_SCREENSHOT });
    assert.deepEqual(errors, []);

    // Legacy upgrades retain data but turn the old editing default fully off.
    const migrationContext = await newContext({ seed: { 'smore:cfg': { appName: 'Youtube studio', channel: 'Existing channel', subs: 777, avatar: 'data:image/png;base64,legacy', videos: [], comments: [], currency: 'USD', quickEdit: true } } });
    const migrated = await migrationContext.newPage(); await migrated.goto(url);
    const legacy = await migrated.evaluate(() => JSON.parse(localStorage.getItem('smore:profiles-v1')).items[0].cfg);
    assert.equal(legacy.appName, 'Studio'); assert.equal(legacy.channel, 'Existing channel'); assert.equal(legacy.subs, 777);
    assert.equal(legacy.currency, 'USD'); assert.equal(legacy.avatar, 'data:image/png;base64,legacy'); assert.deepEqual(legacy.videos, []);
    assert.equal(legacy.quickEdit, false); assert.equal(legacy.liveSubs.enabled, true); assert.equal(legacy.liveSubs.mode, 'random'); await noEditing(migrated);

    // With motion enabled, updates animate individual digits rather than swap text.
    const motionContext = await newContext({ reducedMotion: 'no-preference', seed: { 'smore:cfg': { subs: 12345, quickEdit: false, editingControlVersion: 1, liveSubs: { enabled: true, mode: 'random', minGain: 1, maxGain: 1, minWait: 0.2, maxWait: 0.2 } } } });
    const animated = await motionContext.newPage(); await animated.goto(url);
    await animated.waitForFunction(() => document.querySelectorAll('#view [data-subs] .subscriber-digit').length > 0);
    await animated.waitForFunction(() => document.getAnimations().some(a => a.effect?.target?.closest?.('[data-subs]')));
    assert(await animated.locator('#view [data-subs] .digit-track').count() > 0); await noEditing(animated);

    const plain = await browser.newPage(); await plain.route('https://**/*', r => r.abort()); await plain.goto(url);
    await plain.locator('#btn-me').click(); assert.equal(await plain.locator('[data-settings-section]').count(), 0);
    await plain.locator('[data-tab="analytics"]').click(); assert.equal(await plain.locator('[aria-current="page"]').getAttribute('data-tab'), 'dashboard');
    console.log('PASS: locked editing defaults, categorized settings, animated/random subscribers, scoped cleanup, authentication and persistent profiles.');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
