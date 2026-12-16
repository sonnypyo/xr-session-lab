# XR Session Lab

Reproduce a lost pose, a late callback or a one-eye visibility mask in a browser test. Advance one frame at a time, with no headset or wall-clock sleeps.

[Open the playground](https://sonnypyo.github.io/xr-session-lab/) · [한국어](README.ko.md) · [Download](https://github.com/sonnypyo/xr-session-lab/releases/tag/v0.1.2) · [Contribute](CONTRIBUTING.md)

[![Two WebGL views in the XR Session Lab playground](https://raw.githubusercontent.com/sonnypyo/xr-session-lab/v0.1.2/docs/preview.png)](https://sonnypyo.github.io/xr-session-lab/)

## Reproduce a race

In the playground, press **Reproduce bug**. A delayed callback from a previous session changes the new image to orange. Press **Run with guard** to discard that callback. Expand the experiment by masking one eye, losing tracking or switching to mono. Export the last 80 events as JSON.

## Use with Playwright

Use Node 22+, a Playwright page and a browser. The package has zero runtime dependencies. Installation uses a GitHub release directly.

```sh
npm install --save-dev --ignore-scripts https://github.com/sonnypyo/xr-session-lab/releases/download/v0.1.2/xr-session-lab-0.1.2.tgz
```

For an existing Playwright test, attach after navigation. This example subscribes an application callback and checks what it actually received.

```js
import { test, expect } from '@playwright/test';
import { createXRSessionLab } from 'xr-session-lab';

test('rendering resumes on the next tracked frame', async ({ page }) => {
  const xr = await createXRSessionLab(page);
  await xr.start({ mode: 'stereo' });
  await page.evaluate(() => {
    const session = window.__xrSessionLab.session;
    window.views = [];
    function draw(time, frame) {
      window.views.push(frame.getViewerPose()?.views.length ?? 0);
      session.requestAnimationFrame(draw);
    }
    session.requestAnimationFrame(draw);
  });
  await xr.loseTracking();
  await xr.restoreTracking();
  await xr.end();
  expect(await page.evaluate(() => window.views)).toEqual([0, 2]);
});
```

### Test your own app

The default leaves `navigator.xr` untouched. Inject `window.__xrSessionLab.system` as the XR provider or listen on `window.__xrSessionLab.events` for `sessionstart` and pass `event.detail` to your render loop. To attach before app startup, use `await page.addInitScript(installLab, { exposeXR: true })` before navigating, then attach the controller. Import `installLab` from `xr-session-lab`. If an XR provider is present, exposure refuses to replace it by default. Use `replaceExisting: true` only in a dedicated test context. Call `dispose()` to restore the prior property on that page. Close the context to remove init scripts.

On the development branch, calling `dispose()` twice is safe. After disposal, attach a new controller before starting another session. Controllers that shared the old lab cannot end the new session.

| Controller method | Effect |
| --- | --- |
| `start({ mode, delayReferenceSpace })` | Creates a mono or stereo session. Optional delayed reference spaces complete on flush. |
| `step()` | Delivers queued animation callbacks once at a deterministic 90 Hz interval. |
| `loseTracking()` / `restoreTracking()` | Advances one frame with a null or valid viewer pose. |
| `setMask('left', true)` | Emits a triangular visibility mask. Use right or none for other views and false to clear. |
| `end()` | Cancels frames and ends the current generation. Start again to switch modes. |
| `flush()` / `snapshot()` | Delivers held callbacks or reads the event and session state. |

In page code, capture a callback with `lab.guard(fn)` while its owner is active. Queue it using `lab.defer(callback, 'image')`. End the session, start another and call `lab.flush()`. The event log distinguishes delivery from rejection by the guard. See the [executable tests](https://github.com/sonnypyo/xr-session-lab/blob/main/test/session.test.js).

The log records a frame or mask before invoking application callbacks. If a callback restarts the session, the old frame keeps its original session ID and the new session starts at frame zero. A nested flush delivers each pending callback at most once.

## Scope and development

This is a small deterministic simulation of session events, synthetic transforms and mask geometry. It omits device input, native layers, AR and full WebXR conformance. Validate real hardware separately. Use an independent browser context for full emulators such as IWER. Interoperability has not been tested.

For local tests, install Chrome, clone this repository, run `npm ci --ignore-scripts` and `npm test`. Run `python3 -m http.server 8080 -d docs` to serve the playground. Event simulation also works without WebGL.

[MIT](LICENSE) · Related tools [Can I Glass?](https://github.com/sonnypyo/caniglass) and [Release Rehearsal](https://github.com/sonnypyo/release-rehearsal)
