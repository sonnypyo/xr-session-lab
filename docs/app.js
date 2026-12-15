import { installLab } from './lab.js';
import { makeRenderer } from './scene.js';

installLab();
const lab = window.__xrSessionLab;
const $ = (id) => document.getElementById(id);
const figures = [...document.querySelectorAll('figure')];
const renderers = figures.map((figure) => {
  try {
    return makeRenderer(figure.querySelector('canvas'));
  } catch (error) {
    console.warn(error);
    return null;
  }
});
let mode = 'stereo';
let stale = false;
const pad = (n) => String(n).padStart(2, '0');

function paint() {
  const state = lab.snapshot();
  const { active, tracking, frame, masks } = state;
  $('session').textContent = 'Session ' + pad(state.id);
  $('signal').textContent = !active
    ? 'Ended'
    : !tracking
      ? 'Tracking lost'
      : stale
        ? 'Stale image'
        : 'Tracking';
  $('signal').classList.toggle('warn', !active || !tracking || stale);
  $('frame').textContent =
    `Frame ${pad(frame)} · ${state.eyes.length} ${state.eyes.length === 1 ? 'view' : 'views'} · ${masks.length} masked`;
  $('overlay').textContent = !active
    ? 'Session ended'
    : !tracking
      ? 'getViewerPose() returned null'
      : renderers.includes(null)
        ? 'WebGL unavailable. Event simulation is still active.'
        : '';
  $('overlay').hidden = !$('overlay').textContent;
  $('end').textContent = active ? 'End session' : 'Start session';
  $('tracking').textContent = tracking ? 'Lose tracking' : 'Restore tracking';
  for (const name of ['next', 'tracking', 'unsafe', 'safe']) $(name).disabled = !active;
  for (const name of ['stereo', 'mono']) $(name).setAttribute('aria-pressed', name === mode);
  figures.forEach((figure, i) => {
    const eye = state.eyes[i];
    const control = i ? $('second') : $('first');
    figure.hidden = mode === 'mono' && i === 1;
    control.disabled = !eye;
    control.setAttribute('aria-pressed', masks.includes(eye));
    if (!i) control.textContent = mode === 'mono' ? 'Mono' : 'Left eye';
    if (!eye || !tracking) return;
    const canvas = figure.querySelector('canvas');
    const width = mode === 'mono' ? 1050 : 520;
    if (canvas.width !== width) canvas.width = width;
    figure.querySelector('figcaption').textContent = eye === 'none' ? 'MONO' : eye.toUpperCase();
    renderers[i]?.({ eye, frame, masked: masks.includes(eye), stale });
  });
  $('events').replaceChildren(
    ...state.events.reverse().map(({ id, type, detail }) => {
      const row = document.createElement('li');
      const label = document.createElement('b');
      label.textContent = type;
      row.append('S' + pad(id), label, detail);
      return row;
    }),
  );
  $('events').scrollTop = 0;
}

function restart() {
  if (lab.session) lab.end();
  lab.start({ mode });
  lab.step();
  stale = false;
  $('raceNote').textContent = 'Start a new session, then deliver an old image callback.';
  $('raceNote').parentElement.parentElement.className = 'race';
}

function race(protectedCallback) {
  const update = () => {
    stale = true;
  };
  lab.defer(protectedCallback ? lab.guard(update) : update, 'image');
  restart();
  lab.flush();
  $('raceNote').textContent = stale
    ? 'Bug reproduced. An old callback changed the new scene to orange.'
    : 'Guard passed. The previous session’s callback was dropped.';
  $('raceNote').parentElement.parentElement.className = stale ? 'race bad' : 'race good';
}

const controls = {
  reset: () => {
    mode = 'stereo';
    restart();
  },
  next: lab.step,
  end: () => (lab.session ? lab.end() : restart()),
  tracking: () => (lab.snapshot().tracking ? lab.loseTracking() : lab.restoreTracking()),
  safe: () => race(true),
  unsafe: () => race(false),
};
for (const name of ['mono', 'stereo']) {
  controls[name] = () => {
    if (name !== mode) {
      mode = name;
      restart();
    }
  };
}
for (const [index, name] of ['first', 'second'].entries()) {
  controls[name] = () => {
    const { eyes, masks } = lab.snapshot();
    lab.setMask(eyes[index], !masks.includes(eyes[index]));
  };
}
for (const [name, fn] of Object.entries(controls)) {
  $(name).onclick = () => {
    fn();
    paint();
  };
}
$('export').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(lab.snapshot(), null, 2)], { type: 'application/json' }),
  );
  link.download = 'xr-session.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
restart();
paint();
