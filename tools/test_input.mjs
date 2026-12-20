// Check the controller logic without a browser and without hardware.
// Run:  node tools/test_input.mjs
//
// We use a deliberately awkward controller: axes swapped and inverted every
// which way, to show that the setup wizard still sorts them out.

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
};
globalThis.window = { addEventListener() {} };
globalThis.performance = { now: () => Date.now() };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [] }, configurable: true });
globalThis.structuredClone ??= (o) => JSON.parse(JSON.stringify(o));

const { InputManager } = await import(new URL('../js/input.js', import.meta.url));

// The hardware: which command is really wired to which pin.
// A1 is the left stick's vertical axis (inverted), A0 its horizontal one;
// A3 is the right stick's vertical axis (inverted), A2 its horizontal one.
const HW = {
  throttle: { ch: 'a1', sign: -1 },
  yaw:      { ch: 'a0', sign: +1 },
  pitch:    { ch: 'a3', sign: -1 },
  roll:     { ch: 'a2', sign: +1 },
};
const CENTER = { a0: 518, a1: 510, a2: 531, a3: 502 };

const inp = new InputManager();
inp.connected = true;

/** Put the sticks in a given position (-1..1 per command). */
function pose(p = {}) {
  const v = { ...CENTER };
  for (const [cmd, hw] of Object.entries(HW)) {
    const d = (p[cmd] ?? 0) * hw.sign * 500;
    v[hw.ch] = Math.round(Math.max(0, Math.min(1023, CENTER[hw.ch] + d)));
  }
  inp._parseLine(`J,${v.a0},${v.a1},${v.a2},${v.a3},0,0`);
  inp.lastPacketAt = performance.now();
}

function cmd() {
  const c = inp.read(0.016);
  return { thr: +c.throttle.toFixed(2), yaw: +c.yaw.toFixed(2), pitch: +c.pitch.toFixed(2), roll: +c.roll.toFixed(2) };
}

// --- run the wizard ---
pose();
inp.startWizard();
const order = ['throttle', 'yaw', 'pitch', 'roll'];
for (const step of order) {
  pose({ [step]: 1 });          // deflect the stick the way the step asks
  for (let i = 0; i < 3; i++) inp.wizardTick();
  pose();                        // release it
  for (let i = 0; i < 3; i++) inp.wizardTick();
}

console.log('mapping after the wizard:', inp.describeMap());
console.log('matches the hardware    :',
  order.every((c) => inp.map[c].src === HW[c].ch && inp.map[c].sign === HW[c].sign));

// --- how the commands behave ---
pose();                       console.log('at rest        :', cmd());
pose({ throttle: 1 });        console.log('throttle up    :', cmd());
pose({ throttle: -1 });       console.log('throttle down  :', cmd());
pose({ pitch: 1 });           console.log('stick forward  :', cmd());
pose({ pitch: -1 });          console.log('stick back     :', cmd());
pose({ roll: 1 });            console.log('roll right     :', cmd());
pose({ roll: -1 });           console.log('roll left      :', cmd());
pose({ yaw: 1 });             console.log('yaw right      :', cmd());

// --- settings survive a page reload ---
const again = new InputManager();
console.log('after a page reload:', again.describeMap());

// --- the response curve: how much softer the centre is ---
console.log('\nroll response (stick → command):');
for (const s of [0.1, 0.25, 0.5, 0.75, 1.0]) {
  pose({ roll: s });
  const c = inp.read(0.016);
  console.log(`  stick ${(s * 100).toFixed(0).padStart(3)}%  →  ${c.roll.toFixed(2)}`);
}
pose({ throttle: 1 });
console.log('throttle at full travel (never softened):', inp.read(0.016).throttle.toFixed(2));
