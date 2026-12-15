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

test('a frame that ends and replaces its session stays in the original timeline', async () => {
  await xr.start({ mode: 'mono' });
  await page.evaluate(() => {
    const lab = __xrSessionLab;
    lab.session.requestAnimationFrame(() => {
      lab.end();
      lab.start({ mode: 'stereo' });
    });
  });
  const state = await xr.step();
  assert.equal(state.id, 2);
  assert.equal(state.frame, 0);
  assert.deepEqual(
    state.events.map((e) => [e.id, e.type]),
    [
      [1, 'start'],
      [1, 'frame'],
      [1, 'end'],
      [2, 'start'],
    ],
  );
  assert.equal((await xr.step()).events.at(-1).detail, 'left + right');
});

test('a mask listener that restarts a session cannot move that mask to its successor', async () => {
  await xr.start();
  await page.evaluate(() => {
    const lab = __xrSessionLab;
    lab.session.addEventListener('visibilitymaskchange', () => {
      lab.end();
      lab.start({ mode: 'mono' });
    });
  });
  const state = await xr.setMask('right');
  assert.deepEqual(state.masks, []);
  assert.deepEqual(
    state.events.map((e) => [e.id, e.type]),
    [
      [1, 'start'],
      [1, 'mask'],
      [1, 'end'],
      [2, 'start'],
    ],
  );
});

test('a tracking change listener can replace a session without advancing the new session', async () => {
  await xr.start();
  await page.evaluate(() => {
    const lab = __xrSessionLab;
    lab.events.addEventListener('change', (e) => {
      if (e.detail.type !== 'lost') return;
      lab.end();
      lab.start();
    });
  });
  const state = await xr.loseTracking();
  assert.equal(state.id, 2);
  assert.equal(state.frame, 0);
  assert.equal(state.tracking, true);
});

test('a nested flush never runs the same delayed callback twice', async () => {
  await xr.start();
  await page.evaluate(() => {
    const lab = __xrSessionLab;
    window.calls = 0;
    lab.defer(() => lab.flush());
    lab.defer(() => window.calls++);
  });
  await xr.flush();
  assert.equal(await page.evaluate(() => window.calls), 1);
});

test('a synchronous sessionstart listener cannot swap the session returned to the caller', async () => {
  await assert.rejects(
    page.evaluate(async () => {
      const lab = __xrSessionLab;
      lab.events.addEventListener(
        'sessionstart',
        () => {
          lab.end();
          lab.start({ mode: 'mono' });
        },
        { once: true },
      );
      await lab.system.requestSession('immersive-vr');
    }),
    /ended during startup/,
  );
  assert.equal((await xr.snapshot()).mode, 'mono');
});

test('frame cancellation during delivery skips its target and defers newly registered callbacks', async () => {
  await xr.start();
  await page.evaluate(() => {
    const s = __xrSessionLab.session;
    window.trace = [];
    s.requestAnimationFrame(() => {
      trace.push('one');
      s.cancelAnimationFrame(cancel);
      s.requestAnimationFrame(() => trace.push('two'));
    });
    const cancel = s.requestAnimationFrame(() => trace.push('cancelled'));
  });
  await xr.step();
  assert.deepEqual(await page.evaluate(() => trace), ['one']);
  await xr.step();
  assert.deepEqual(await page.evaluate(() => trace), ['one', 'two']);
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

test('a stale in-page lab cannot tear down a replacement or start another session', async () => {
  await page.evaluate(() => {
    window.previousLab = __xrSessionLab;
    previousLab.start();
    previousLab.dispose();
  });
  const fresh = await createXRSessionLab(page);
  await fresh.start({ mode: 'mono' });
  await page.evaluate(() => previousLab.dispose());
  await xr.dispose();
  assert.equal((await fresh.snapshot()).mode, 'mono');
  await assert.rejects(
    page.evaluate(() => previousLab.start()),
    /disposed/,
  );
});

test('controllers stay bound to the installation they attached to', async () => {
  const sibling = await createXRSessionLab(page);
  await xr.start();
  await xr.dispose();
  const fresh = await createXRSessionLab(page, { exposeXR: true, replaceExisting: true });
  await fresh.start();
  await assert.rejects(sibling.step(), /disposed|replaced/);
  await sibling.dispose();
  await xr.dispose();
  await assert.rejects(xr.end(), /disposed/);
  assert.equal((await fresh.snapshot()).frame, 0);
  assert.equal(await page.evaluate(() => navigator.xr === __xrSessionLab.system), true);
});

test('disposal cannot leave an active session behind after an end listener', async () => {
  await xr.start();
  await page.evaluate(() => {
    const lab = (window.previousLab = __xrSessionLab);
    lab.session.addEventListener('end', () => {
      try {
        lab.start();
      } catch (error) {
        window.restartError = error.name;
      }
    });
  });
  await xr.dispose();
  assert.equal(await page.evaluate(() => previousLab.snapshot().active), false);
  assert.equal(await page.evaluate(() => window.restartError), 'InvalidStateError');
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
