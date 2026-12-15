import { installLab } from './docs/lab.js';

// Controllers on the same page share a lifetime. Navigation may recreate the
// lab via addInitScript, so never keep a handle tied to one browser document.
const attachments = new WeakMap();

export async function createXRSessionLab(page, options = {}) {
  const installed = await page.evaluate(installLab, options);
  const attachment = installed ? {} : (attachments.get(page) ?? {});
  attachments.set(page, attachment);

  async function invoke(name, args) {
    if (attachments.get(page) !== attachment) {
      if (name === 'dispose') return;
      throw Error('Lab disposed or replaced. Attach a new controller.');
    }
    if (name === 'dispose') attachments.delete(page);
    return page.evaluate(
      ([method, params]) => {
        const lab = globalThis.__xrSessionLab;
        if (!lab && method === 'dispose') return;
        if (!lab) throw Error('Lab missing. Attach after navigation or install via addInitScript.');
        return lab[method](...params);
      },
      [name, args],
    );
  }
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
  return Object.fromEntries(methods.map((name) => [name, (...args) => invoke(name, args)]));
}

export { installLab };
