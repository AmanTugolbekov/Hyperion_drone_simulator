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

// --- does the trainer train for the real aircraft? ---------------------------
//
// The simulator and the ground station both turn a stick position into a
// command, and for a long time they did it differently without either saying
// so: the trainer softens the centre and scales everything to 60%, the ground
// station is linear at full scale. A pilot who learns on the first and then
// flies the second gets a step up in responsiveness they never practised.
//
// So the 'aircraft' preset exists, and these checks hold it to the protocol's
// own test vectors — tools/vectors.json, a copy of reference/vectors.json in
// the umbrella Hyperion repository. If they pass, a stick position in the
// trainer produces the same byte the aircraft would receive.

const vectors = JSON.parse(
  await (await import('node:fs/promises')).readFile(
    new URL('./vectors.json', import.meta.url), 'utf8'));

// The ground station's encoding, from docs/PROTOCOL.md §2.2.
//
// Math.round goes half up, which on this always-positive range is the same as
// Dart's "half away from zero". Worth stating: the Python reference needed a
// custom rounder for exactly this reason and disagreed on two vectors until it
// got one.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const encodeAxis = (v) => clamp(Math.round(clamp(v, -1, 1) * 127 + 128), 1, 255);
const encodeThrottle = (v) => clamp(Math.round(clamp(v, 0, 1) * 254) + 1, 1, 255);

const failures = [];
let checks = 0;
function expect(got, want, what) {
  checks++;
  if (got !== want) failures.push(`${what}: got ${got}, want ${want}`);
}

expect(vectors.protocol_version, '1.0', 'protocol version');

for (const c of vectors.axis_encoding) {
  expect(encodeAxis(c.stick), c.wire, `axis ${c.stick}`);
}
for (const c of vectors.throttle_encoding) {
  expect(encodeThrottle(c.stick), c.wire, `throttle ${c.stick}`);
}

// On the aircraft preset the stick position must pass through untouched: no
// curve, no multiplier, exactly as the ground station treats it. Measured as
// axis() against axisRaw() rather than against the ends of the wire range,
// because how far a particular stick travels is a property of that stick —
// this test's mock controller is deliberately off-centre (one channel centres
// at 531 of 1023), so its travel to one side really is short, and the trainer
// is right to report that rather than stretch it.
inp.setFeelPreset('aircraft');
for (const position of [-1, -0.5, -0.25, 0, 0.25, 0.5, 1]) {
  pose({ roll: position });
  const raw = inp.axisRaw('roll');
  expect(Math.abs(inp.axis('roll') - raw) < 1e-9, true,
    `aircraft preset passes the stick through at ${position}`);
}

pose();
expect(encodeAxis(inp.read(0.016).roll), 128, 'a centred roll stick is neutral');
expect(encodeThrottle(inp.read(0.016).throttle), 128,
  'a centred throttle stick means hover');

// Direction, which is the thing a mirrored implementation gets wrong: the
// protocol has 255 to the right and forward, 1 to the left and back.
pose({ roll: 1 });
expect(encodeAxis(inp.read(0.016).roll) > 128, true, 'right roll encodes above neutral');
pose({ roll: -1 });
expect(encodeAxis(inp.read(0.016).roll) < 128, true, 'left roll encodes below neutral');
pose({ pitch: 1 });
expect(encodeAxis(inp.read(0.016).pitch) > 128, true, 'forward pitch encodes above neutral');
pose({ yaw: 1 });
expect(encodeAxis(inp.read(0.016).yaw) > 128, true, 'right yaw encodes above neutral');
pose({ throttle: 1 });
expect(encodeThrottle(inp.read(0.016).throttle) > 128, true, 'up throttle climbs');
pose({ throttle: -1 });
expect(encodeThrottle(inp.read(0.016).throttle) < 128, true, 'down throttle descends');

// And the trainer preset is softer on purpose, not by accident. If this stops
// being true, someone has changed the defaults rather than the presets.
inp.setFeelPreset('trainer');
pose({ roll: 1 });
const soft = inp.read(0.016).roll;
expect(soft < 0.7 && soft > 0.5, true,
  `trainer preset softens full deflection (got ${soft.toFixed(2)})`);

inp.setFeelPreset('aircraft');
pose({ roll: 1 });
expect(Math.abs(inp.read(0.016).roll - 1) < 1e-6, true,
  'aircraft preset does not soften full deflection');

console.log('');
if (failures.length) {
  console.log(`FAILED — ${failures.length} of ${checks} protocol checks`);
  for (const f of failures) console.log(`  ${f}`);
  process.exit(1);
}
console.log(`ok — ${checks} protocol checks against version ${vectors.protocol_version}`);
