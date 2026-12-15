// Self-contained so Playwright can install this exact function before the app loads.
export function installLab({ exposeXR = false, replaceExisting = false } = {}) {
  const key = '__xrSessionLab';
  if (globalThis[key]) return false;
  const previous = Object.getOwnPropertyDescriptor(navigator, 'xr');
  if (exposeXR && navigator.xr && !replaceExisting) {
    throw Error('An XR runtime is present. Use replaceExisting only in a disposable test page.');
  }

  const system = new EventTarget();
  const events = new EventTarget();
  const waiting = new Map();
  const history = [];
  let active = null;
  let disposed = false;
  let generation = 0;
  let ticket = 0;
  const identity = (x) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]);
  function view(eye) {
    const x = eye === 'none' ? 0 : eye === 'left' ? -0.032 : 0.032;
    return {
      eye,
      projectionMatrix: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1.002, -1, 0, 0, -0.2, 0]),
      transform: {
        position: { x, y: 0, z: 0, w: 1 },
        matrix: identity(x),
        inverse: { matrix: identity(-x) },
      },
    };
  }
  function current() {
    if (!active) throw new DOMException('No active XR session', 'InvalidStateError');
    return active;
  }
  function snapshot() {
    return {
      id: generation,
      active: !!active,
      mode: active?.mode ?? null,
      tracking: active?.tracking ?? false,
      frame: active?.frame ?? 0,
      eyes: active ? [...active.eyes] : [],
      masks: active ? [...active.masks] : [],
      pending: waiting.size,
      events: history.slice(),
    };
  }
  function record(type, detail = '') {
    const entry = { id: generation, type, detail };
    history.push(entry);
    if (history.length > 80) history.shift();
    events.dispatchEvent(new CustomEvent('change', { detail: entry }));
    return snapshot();
  }
  function guard(callback) {
    const owner = current();
    return (...args) => {
      if (owner !== active) {
        record('stale-dropped', 'From session ' + owner.id);
        return;
      }
      return callback(...args);
    };
  }
  function defer(callback, label = 'callback') {
    const owner = current();
    const id = ++ticket;
    waiting.set(id, { owner, callback, label });
    record('pending', label);
    return id;
  }
  function flush() {
    for (const [id, job] of [...waiting]) {
      if (!waiting.delete(id)) continue;
      record(
        job.owner === active ? 'delivered' : 'stale-delivered',
        job.label + ' from session ' + job.owner.id,
      );
      job.callback();
    }
    return snapshot();
  }
  function start({ mode = 'stereo', delayReferenceSpace = false } = {}) {
    if (disposed) throw new DOMException('Lab disposed', 'InvalidStateError');
    if (active) throw new DOMException('End this session before starting another', 'InvalidStateError');
    if (!['mono', 'stereo'].includes(mode)) throw new TypeError('Expected mono or stereo');
    const session = new EventTarget();
    const state = {
      id: ++generation,
      session,
      mode,
      tracking: true,
      frame: 0,
      masks: new Set(),
      eyes: mode === 'mono' ? ['none'] : ['left', 'right'],
      frames: new Map(),
    };
    active = state;
    const ensureActive = () => {
      if (active !== state) throw new DOMException('This session ended', 'InvalidStateError');
    };
    Object.assign(session, {
      id: state.id,
      renderState: {},
      inputSources: [],
      updateRenderState(patch) {
        ensureActive();
        Object.assign(session.renderState, patch);
      },
      async requestReferenceSpace(type) {
        ensureActive();
        const space = Object.assign(new EventTarget(), { type, session });
        if (!delayReferenceSpace) return space;
        return new Promise((resolve) => defer(() => resolve(space), 'reference space'));
      },
      requestAnimationFrame(fn) {
        ensureActive();
        if (typeof fn !== 'function') throw new TypeError('Expected a callback');
        const id = ++ticket;
        state.frames.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        state.frames.delete(id);
      },
      async end() {
        if (active === state) end();
      },
    });
    record('start', mode);
    if (active === state) events.dispatchEvent(new CustomEvent('sessionstart', { detail: session }));
    return snapshot();
  }
  function end() {
    const state = current();
    state.frames.clear();
    active = null;
    record('end');
    state.session.dispatchEvent(new Event('end'));
    return snapshot();
  }
  function step() {
    const state = current();
    const pose = state.tracking ? { views: state.eyes.map(view) } : null;
    const frame = { session: state.session, getViewerPose: () => pose };
    const time = ++state.frame * (1000 / 90);
    const scheduled = [...state.frames];
    // A listener or frame callback may synchronously end and replace this session.
    record('frame', pose ? state.eyes.join(' + ') : 'null pose');
    for (const [id, fn] of scheduled) {
      if (state.frames.delete(id)) fn(time, frame);
    }
    return snapshot();
  }
  function track(value) {
    const state = current();
    state.tracking = value;
    record(value ? 'restored' : 'lost');
    return state === active ? step() : snapshot();
  }
  function setMask(eye, enabled = true) {
    const state = current();
    const index = state.eyes.indexOf(eye);
    if (index < 0) throw new RangeError('Eye unavailable in this session');
    if (enabled) state.masks.add(eye);
    else state.masks.delete(eye);
    const vertices = new Float32Array(enabled ? [-1, -1, -0.35, -1, -1, 1] : []);
    const indices = new Uint32Array(enabled ? [0, 1, 2] : []);
    record('mask', eye + (enabled ? ' on' : ' off'));
    if (active !== state) return snapshot();
    state.session.dispatchEvent(
      Object.assign(new Event('visibilitymaskchange'), { eye, index, vertices, indices }),
    );
    return snapshot();
  }
  system.isSessionSupported = async (type) => ['inline', 'immersive-vr'].includes(type);
  system.requestSession = async (type) => {
    if (!['inline', 'immersive-vr'].includes(type))
      throw new DOMException('Unsupported mode', 'NotSupportedError');
    const requested = generation + 1;
    start({ mode: type === 'inline' ? 'mono' : 'stereo' });
    if (active?.id !== requested) {
      throw new DOMException('The requested session ended during startup', 'InvalidStateError');
    }
    return active.session;
  };
  if (exposeXR) Object.defineProperty(navigator, 'xr', { configurable: true, value: system });
  const lab = {
    system,
    events,
    get session() {
      return active?.session ?? null;
    },
    start,
    end,
    step,
    setMask,
    guard,
    defer,
    flush,
    snapshot,
    loseTracking: () => track(false),
    restoreTracking: () => track(true),
    dispose() {
      if (disposed) return;
      // End listeners can run synchronously and must not restart this lab during teardown.
      disposed = true;
      waiting.clear();
      if (active) end();
      if (exposeXR && navigator.xr === system) {
        if (previous) Object.defineProperty(navigator, 'xr', previous);
        else delete navigator.xr;
      }
      if (globalThis[key] === lab) delete globalThis[key];
    },
  };
  globalThis[key] = lab;
  return true;
}
