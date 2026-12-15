import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createXRSessionLab, installLab } from '../index.js';

let browser, page, xr;
before(async () => {
  browser = await chromium.launch({
    channel: process.env.LAB_CHANNEL || 'chrome',
    headless: true,
    args: ['--enable-unsafe-swiftshader'],
  });
});
after(() => browser?.close());
beforeEach(async () => {
  page = await browser.newPage();
  xr = await createXRSessionLab(page);
});
afterEach(() => page.close());

test('re-entry cancels old frames and sends a single end event', async () => {
  await xr.start({ mode: 'mono' });
  await page.evaluate(() => {
    const old = (window.old = __xrSessionLab.session);
    window.log = [];
    old.addEventListener('end', () => log.push('end'));
    old.requestAnimationFrame(() => log.push('late'));
  });
  await assert.rejects(xr.start(), /End this session/);
  await xr.end();
  assert.deepEqual((await xr.start()).eyes, ['left', 'right']);
  await page.evaluate(() => old.end());
  await xr.step();
  assert.deepEqual(await page.evaluate(() => log), ['end']);
  await assert.rejects(
    page.evaluate(() => old.requestAnimationFrame(() => {})),
    /ended/,
  );
});

test('null poses and per-eye transforms on successive frames', async () => {
  await xr.start();
  await page.evaluate(() => {
    window.poses = [];
    const s = __xrSessionLab.session;
    function next(_, f) {
      poses.push(f.getViewerPose()?.views.map((v) => v.transform.position.x) ?? null);
      s.requestAnimationFrame(next);
    }
    s.requestAnimationFrame(next);
    s.cancelAnimationFrame(s.requestAnimationFrame(() => poses.push('cancelled')));
  });
  await xr.loseTracking();
  await xr.restoreTracking();
  assert.deepEqual(await page.evaluate(() => poses), [null, [-0.032, 0.032]]);
});

test('a delayed reference and a late image completion cannot corrupt a guarded owner', async () => {
  await xr.start({ delayReferenceSpace: true });
  await page.evaluate(() => {
    const lab = __xrSessionLab;
    window.seen = [];
    lab.session.requestReferenceSpace('local').then(lab.guard(() => seen.push('space')));
    lab.defer(
      lab.guard(() => seen.push('image')),
      'image',
    );
    lab.defer(() => seen.push('unguarded'));
  });
  await xr.end();
  await xr.start();
  await xr.flush();
  assert.deepEqual(await page.evaluate(() => seen), ['unguarded']);
  const state = await xr.snapshot();
  assert.equal(state.events.filter((e) => e.type === 'stale-dropped').length, 2);
  assert.equal(state.pending, 0);
});

test('mask updates are independent and clear on restart', async () => {
  await xr.start();
  await page.evaluate(() => {
    window.updates = [];
    __xrSessionLab.session.addEventListener('visibilitymaskchange', (e) => {
      updates.push([e.index, e.eye, e.indices.length, e.vertices instanceof Float32Array]);
    });
  });
  await xr.setMask('left');
  await xr.setMask('right');
  assert.deepEqual((await xr.setMask('left', false)).masks, ['right']);
  assert.deepEqual(await page.evaluate(() => updates), [
    [0, 'left', 3, true],
    [1, 'right', 3, true],
    [0, 'left', 0, true],
  ]);
  await xr.end();
  assert.deepEqual((await xr.start({ mode: 'mono' })).masks, []);
  await assert.rejects(xr.setMask('right'), /unavailable/);
});

test('XR exposure requires explicit consent to replace another runtime', async () => {
  await xr.dispose();
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'xr', { configurable: true, value: { original: true } }),
  );
  await assert.rejects(createXRSessionLab(page, { exposeXR: true }), /runtime/);
  xr = await createXRSessionLab(page, { exposeXR: true, replaceExisting: true });
  await page.evaluate(() => navigator.xr.requestSession('inline'));
  assert.deepEqual((await xr.snapshot()).eyes, ['none']);
  await xr.dispose();
  assert.equal(await page.evaluate(() => navigator.xr.original), true);
});

test('bootstrap before navigation and reject unsupported modes', async () => {
  await page.addInitScript(installLab, { exposeXR: true, replaceExisting: true });
  await page.goto('data:text/html,<title>Lab</title>');
  await assert.rejects(
    page.evaluate(() => navigator.xr.requestSession('immersive-ar')),
    /Unsupported/,
  );
  await page.evaluate(() => navigator.xr.requestSession('immersive-vr'));
  assert.equal((await xr.snapshot()).mode, 'stereo');
  await xr.end();
  await assert.rejects(xr.step(), /No active/);
});
