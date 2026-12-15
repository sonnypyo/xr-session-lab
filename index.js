import { installLab } from './docs/lab.js';

/** Attach to an already loaded Playwright page. No browser globals change outside that page. */
export async function createXRSessionLab(page, options = {}) {
  await page.evaluate(installLab, options);
  const methods = [
    'start',
    'end',
    'step',
    'loseTracking',
    'restoreTracking',
    'setMask',
    'flush',
    'snapshot',
    'dispose',
  ];
  return Object.fromEntries(
    methods.map((name) => [
      name,
      (...args) =>
        page.evaluate(
          ([method, params]) => {
            const lab = globalThis.__xrSessionLab;
            if (!lab) throw Error('Lab missing. Attach after navigation or install via addInitScript.');
            return lab[method](...params);
          },
          [name, args],
        ),
    ]),
  );
}

export { installLab };
