// Browser integration tests mock only the native OS authentication result.
// Face ID/device-credential prompts still need a physical-device check.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(fs.readFileSync(path.join(__dirname, '../web/index.html')));
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('https://**/*', r => r.abort());
    await context.addInitScript(() => {
      window.requests = [];
      window.SmoreNative = { setDark() {}, setIcon() {}, authenticate(id) { window.requests.push(id); } };
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const url = `http://127.0.0.1:${server.address().port}`;
    const count = () => page.evaluate(() => window.requests.length);
    const answer = success => page.evaluate(success => window.__studioAuthResult(window.requests.at(-1), success), success);
    const settings = async () => {
      const before = await count(); await page.locator('#btn-me').click();
      assert.equal(await count(), before + 1); await answer(true);
      await page.locator('#cfg-channel').waitFor();
    };
    const close = async () => { await page.getByRole('button', { name: 'Done', exact: true }).click(); await page.locator('#cfg-channel').waitFor({ state: 'detached' }); };
    await page.goto(url);

    // Settings are never rendered on cancellation; every entry asks again.
    await page.locator('#btn-me').click();
    assert.equal(await page.locator('#cfg-channel').count(), 0);
    await answer(false); assert.equal(await page.locator('#cfg-channel').count(), 0);
    await settings(); await close();
    await settings();

    // Rate changes affect the visible count without rerendering away inputs.
    assert.equal(await page.locator('[data-toggle-live]').getAttribute('aria-checked'), 'true');
    await page.locator('#live-amount').fill('10'); await page.locator('#live-seconds').fill('0.1');
    const beforeGrowth = Number(await page.locator('#cfg-subs').inputValue());
    await page.waitForFunction(n => +document.querySelector('[data-subs]').textContent.replaceAll(',', '') > n, beforeGrowth);
    await page.locator('[data-toggle-live]').click();
    const stopped = await page.locator('#layer [data-subs]').textContent();
    await page.waitForTimeout(600); assert.equal(await page.locator('#layer [data-subs]').textContent(), stopped);

    // Switching autosaves edits, comments, videos and pictures in each profile.
    await page.locator('#cfg-channel').fill('Channel A');
    await page.locator('#cfg-subs').fill('12345');
    await page.locator('#up-avatar').setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: fs.readFileSync(path.join(__dirname, '../ios/icons/AppIcon60x60@2x.png')) });
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('smore:profiles-v1')).items[0].cfg.avatar?.startsWith('data:'));
    await page.locator('#profile-name').fill('Second profile');
    await page.locator('[data-new-profile]').click();
    assert.notEqual(await page.locator('#cfg-channel').inputValue(), 'Channel A');
    await page.locator('#cfg-channel').fill('Channel B');
    await page.locator('#cfg-subs').fill('500');
    const rows = page.locator('.profile-row'); assert.equal(await rows.count(), 2);
    await rows.first().getByRole('button', { name: 'Load', exact: true }).click();
    assert.equal(await page.locator('#cfg-channel').inputValue(), 'Channel A');
    assert.equal(await page.locator('#cfg-subs').inputValue(), '12345');
    assert.equal(await page.locator('[data-toggle-live]').getAttribute('aria-checked'), 'false');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('smore:profiles-v1')));
    assert.equal(stored.items[1].cfg.channel, 'Channel B');
    assert(stored.items.every(p => Array.isArray(p.cfg.videos) && Array.isArray(p.cfg.comments)));
    assert(stored.items[0].cfg.avatar.startsWith('data:'));
    assert.equal(stored.items[1].cfg.avatar, null);
    // A storage failure must not discard edits or switch to another profile.
    await page.locator('#cfg-channel').fill('Keep these unsaved edits');
    await page.evaluate(() => { window.originalSetItem = Storage.prototype.setItem; Storage.prototype.setItem = function(k, v) { if (k === 'smore:profiles-v1') throw new Error('Quota exceeded'); return window.originalSetItem.call(this, k, v); }; });
    await rows.last().getByRole('button', { name: 'Load', exact: true }).click();
    assert.equal(await page.locator('#cfg-channel').inputValue(), 'Keep these unsaved edits');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('smore:profiles-v1')).active), stored.active);
    await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
    await page.locator('#cfg-channel').fill('Channel A');
    await page.locator('[data-save-profile]').click();
    await page.reload(); await settings();
    assert.equal(await page.locator('#cfg-channel').inputValue(), 'Channel A');
    // Live growth remains visible when tap-to-edit has been turned off.
    await page.locator('[data-toggle-qe]').click();
    await page.locator('[data-toggle-live]').click();
    await close();
    const homeTotal = await page.locator('#view [data-subs]').textContent();
    await page.waitForFunction(n => document.querySelector('#view [data-subs]').textContent !== n, homeTotal);
    await settings(); await page.locator('[data-toggle-live]').click();
    assert(Number(await page.locator('#cfg-subs').inputValue()) > 12345);
    await close();

    // All protected tabs stay on Home until successful native authentication.
    for (const target of ['content', 'analytics', 'community', 'earn']) {
      const before = await count(); await page.locator(`[data-tab="${target}"]`).click();
      assert.equal(await count(), before + 1);
      assert.equal(await page.locator('[aria-current="page"]').getAttribute('data-tab'), 'dashboard');
      await answer(false);
      await page.locator(`[data-tab="${target}"]`).click(); await answer(true);
      await page.waitForFunction(target => document.querySelector('[aria-current="page"]').dataset.tab === target, target);
      await page.locator('[data-tab="dashboard"]').click();
    }
    // Direct hashes cannot bypass the gate or flash protected page contents.
    await page.evaluate(() => { location.hash = 'analytics'; });
    await page.waitForFunction(() => location.hash === '#dashboard');
    assert.equal(await page.locator('[aria-current="page"]').getAttribute('data-tab'), 'dashboard');
    await answer(false);
    // Backgrounding invalidates an in-flight unlock; a late success is ignored.
    await page.locator('#btn-me').click();
    await page.evaluate(() => window.__studioRelock()); await answer(true);
    assert.equal(await page.locator('#cfg-channel').count(), 0);
    assert.equal(await page.locator('[aria-current="page"]').getAttribute('data-tab'), 'dashboard');
    await settings();
    await page.locator('[data-delete-profile]').last().click();
    assert.equal(await rows.count(), 2);
    await page.locator('[data-delete-profile]').last().click();
    assert.equal(await rows.count(), 1);
    assert.equal(await page.locator('#cfg-channel').inputValue(), 'Channel A');
    await page.locator('#profile-name').fill('Copied profile'); await page.locator('[data-copy-profile]').click();
    assert.equal(await rows.count(),2);
    const copied = await page.evaluate(() => JSON.parse(localStorage.getItem('smore:profiles-v1')));
    assert.deepEqual(copied.items[0].cfg,copied.items[1].cfg);
    await page.locator('[data-reset]').click(); await page.locator('[data-reset]').click();
    await rows.first().getByRole('button',{name:'Load',exact:true}).click();
    assert.equal(await page.locator('#cfg-channel').inputValue(),'Channel A');
    if (process.env.STUDIO_SCREENSHOT) await page.screenshot({ path: process.env.STUDIO_SCREENSHOT });
    assert.deepEqual(errors, []);

    // Browser-only builds fail closed instead of offering a fake biometric gate.
    const plain = await browser.newPage(); await plain.goto(url);
    await plain.locator('#btn-me').click();
    assert.equal(await plain.locator('#cfg-channel').count(), 0);
    await plain.locator('[data-tab="analytics"]').click();
    assert.equal(await plain.locator('[aria-current="page"]').getAttribute('data-tab'), 'dashboard');
    // Upgrading preserves a legacy dashboard and enables growth by default.
    const migrated = await context.newPage();
    await migrated.addInitScript(() => { localStorage.removeItem('smore:profiles-v1'); localStorage.setItem('smore:cfg', JSON.stringify({appName:'Youtube studio',channel:'Existing channel',subs:777,avatar:'data:image/png;base64,legacy',videos:[],comments:[],currency:'USD'})); });
    await migrated.goto(url);
    const legacy = await migrated.evaluate(() => JSON.parse(localStorage.getItem('smore:profiles-v1')).items[0].cfg);
    assert.equal(legacy.appName, 'Studio'); assert.equal(legacy.channel, 'Existing channel'); assert.equal(legacy.subs,777);
    assert.equal(legacy.currency,'USD'); assert.equal(legacy.avatar,'data:image/png;base64,legacy'); assert.deepEqual(legacy.videos,[]); assert.equal(legacy.liveSubs.enabled,true);
    console.log('PASS: authentication gates, cancellation, stale results, all routes, profiles, persistence and live rates.');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
