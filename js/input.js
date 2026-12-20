// Control sources: Arduino over Web Serial, keyboard, gamepad.
// Arduino protocol, one line per frame at 50 Hz:
//   J,<A0>,<A1>,<A2>,<A3>,<btnL>,<btnR>\n
// Values are raw ADC counts 0..1023; buttons are 0/1.
//
// The simulator never guesses which pin drives which command: the setup wizard
// ("Set up sticks") works it out. The pilot moves a stick the way they want it
// to act, the simulator sees which channel moved and in which direction, and
// remembers that. So it does not matter how the joystick modules are turned in
// the frame, or in what order the wires were pushed onto the board.

export const CHANNELS = ['a0', 'a1', 'a2', 'a3'];
export const COMMANDS = ['throttle', 'yaw', 'pitch', 'roll'];

const SETTINGS_VERSION = 5;
const STORE_KEY = 'droneSimInput';

const DEFAULT_CAL = () => ({
  a0: { center: 512, min: 0, max: 1023, deadzone: 25 },
  a1: { center: 512, min: 0, max: 1023, deadzone: 25 },
  a2: { center: 512, min: 0, max: 1023, deadzone: 25 },
  a3: { center: 512, min: 0, max: 1023, deadzone: 25 },
});

// Until the wizard has run, assume the wiring from the build instructions.
const DEFAULT_MAP = () => ({
  throttle: { src: 'a0', sign: 1 },
  yaw:      { src: 'a1', sign: 1 },
  pitch:    { src: 'a2', sign: 1 },
  roll:     { src: 'a3', sign: 1 },
});

function norm(raw, c) {
  // Returns -1..1 around the centre, with a dead zone.
  let v = raw >= c.center
    ? (raw - c.center) / Math.max(1, c.max - c.center)
    : (raw - c.center) / Math.max(1, c.center - c.min);
  v = Math.max(-1, Math.min(1, v));
  const dz = c.deadzone / 512;
  if (Math.abs(v) < dz) return 0;
  return Math.sign(v) * (Math.abs(v) - dz) / (1 - dz);
}

// Wizard steps. The order matters: left stick first, then right.
export const WIZARD_STEPS = [
  { cmd: 'throttle', text: 'Left stick UP (throttle) — hold it' },
  { cmd: 'yaw',      text: 'Left stick RIGHT (yaw) — hold it' },
  { cmd: 'pitch',    text: 'Right stick FORWARD (pitch) — hold it' },
  { cmd: 'roll',     text: 'Right stick RIGHT (roll) — hold it' },
];

// How soft the controls feel.
//   expo — the response curve. At 0 the stick is linear; at 1 the middle of
//          its travel barely acts while the ends keep their full range, so
//          small hand movements stop jerking the aircraft without losing
//          authority at full deflection.
//   sensitivity — an overall multiplier on deflection (throttle is untouched).
//
// Two presets, because the trainer has two jobs and they pull apart. A first
// flight should be forgiving; a flight meant to prepare the pilot for the real
// aircraft should feel like the real aircraft, and the ground station applies
// no curve and no multiplier at all — a stick at half travel sends half
// deflection, linearly. Training on 'trainer' and then flying the aircraft is
// a step up in responsiveness the pilot has not practised, so the trainer says
// which one is loaded rather than leaving it to be discovered in the air.
export const FEEL_PRESETS = {
  trainer:  { expo: 0.6, sensitivity: 0.6 },
  aircraft: { expo: 0.0, sensitivity: 1.0 },
};

const DEFAULT_FEEL = { ...FEEL_PRESETS.trainer };

function applyExpo(v, expo) {
  return (1 - expo) * v + expo * v * v * v;
}

const MOVE_THRESHOLD = 220;   // ADC counts before a stick counts as deflected
const BACK_THRESHOLD = 90;    // and before it counts as back at centre

export class InputManager {
  constructor() {
    this.cal = DEFAULT_CAL();
    this.map = DEFAULT_MAP();
    this.raw = { a0: 512, a1: 512, a2: 512, a3: 512, btnL: 0, btnR: 0 };
    this.feel = { ...DEFAULT_FEEL };
    this.loadSettings();

    this.source = 'keyboard';
    this.connected = false;
    this.port = null;
    this.reader = null;
    this.lastPacketAt = 0;
    this.packetRate = 0;
    this._packetCount = 0;
    this._rateWindow = performance.now();
    this.buttonsEdge = { L: false, R: false };
    this._prevBtn = { L: 0, R: 0 };

    this.wizard = null;

    this.keys = new Set();
    this._keyThrottle = 0;
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  get serialSupported() { return 'serial' in navigator; }
  get live() { return this.connected && (performance.now() - this.lastPacketAt) < 500; }

  // ---------- Web Serial ----------

  async connectSerial(baud = 115200) {
    if (!this.serialSupported) throw new Error('This browser has no Web Serial. Use Chrome or Edge.');
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: baud });
    this.port = port;
    this.connected = true;
    this.source = 'arduino';
    this._readLoop();
    return port.getInfo();
  }

  async disconnectSerial() {
    this.connected = false;
    try { await this.reader?.cancel(); } catch {}
    try { await this.port?.close(); } catch {}
    this.reader = null; this.port = null;
    this.source = 'keyboard';
  }

  async _readLoop() {
    const decoder = new TextDecoderStream();
    this.port.readable.pipeTo(decoder.writable).catch(() => {});
    this.reader = decoder.readable.getReader();
    let buffer = '';
    try {
      while (this.connected) {
        const { value, done } = await this.reader.read();
        if (done) break;
        buffer += value;
        let nl;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          this._parseLine(buffer.slice(0, nl).trim());
          buffer = buffer.slice(nl + 1);
        }
        if (buffer.length > 512) buffer = '';
      }
    } catch (err) {
      console.warn('Serial read error:', err);
    } finally {
      this.connected = false;
      this.source = 'keyboard';
    }
  }

  _parseLine(line) {
    if (!line.startsWith('J,')) return;
    const n = line.split(',').map(Number);
    if (n.length < 5 || n.slice(1, 5).some(Number.isNaN)) return;
    this.raw.a0 = n[1];
    this.raw.a1 = n[2];
    this.raw.a2 = n[3];
    this.raw.a3 = n[4];
    this.raw.btnL = n[5] || 0;
    this.raw.btnR = n[6] || 0;

    this.lastPacketAt = performance.now();
    this._packetCount++;
    if (this.lastPacketAt - this._rateWindow > 1000) {
      this.packetRate = Math.round(this._packetCount * 1000 / (this.lastPacketAt - this._rateWindow));
      this._packetCount = 0;
      this._rateWindow = this.lastPacketAt;
    }
  }

  // ---------- commands ----------

  /** Raw axis position, -1..1, with no softening applied. */
  axisRaw(cmd) {
    const m = this.map[cmd];
    return norm(this.raw[m.src], this.cal[m.src]) * m.sign;
  }

  /** Loads one of [FEEL_PRESETS]; unknown names are ignored. */
  setFeelPreset(name) {
    const preset = FEEL_PRESETS[name];
    if (!preset) return false;
    this.feel = { ...preset };
    this.saveSettings();
    return true;
  }

  /** The preset the current feel matches, or null if the sliders have moved. */
  get feelPreset() {
    for (const [name, preset] of Object.entries(FEEL_PRESETS)) {
      if (Math.abs(preset.expo - this.feel.expo) < 1e-6 &&
          Math.abs(preset.sensitivity - this.feel.sensitivity) < 1e-6) {
        return name;
      }
    }
    return null;
  }

  /** Axis position after the response curve and the sensitivity multiplier. */
  axis(cmd) {
    const v = applyExpo(this.axisRaw(cmd), this.feel.expo);
    return v * this.feel.sensitivity;
  }

  /** @returns {{throttle:number, yaw:number, pitch:number, roll:number, live:boolean}} */
  read(dt) {
    const live = this.live;

    this.buttonsEdge.L = live && this.raw.btnL === 1 && this._prevBtn.L === 0;
    this.buttonsEdge.R = live && this.raw.btnR === 1 && this._prevBtn.R === 0;
    if (live) { this._prevBtn.L = this.raw.btnL; this._prevBtn.R = this.raw.btnR; }

    if (live) {
      // The left stick springs back to centre, so throttle is measured from
      // the bottom of its travel: -1 → 0, +1 → 1.
      return {
        throttle: Math.max(0, Math.min(1, (this.axisRaw('throttle') + 1) / 2)),
        yaw: this.axis('yaw'),
        pitch: this.axis('pitch'),
        roll: this.axis('roll'),
        live: true,
      };
    }

    const pads = navigator.getGamepads?.() || [];
    const pad = [...pads].find(Boolean);
    if (pad) {
      const dz = (v) => Math.abs(v) < 0.08 ? 0 : v;
      if (pad.axes.some((a) => Math.abs(a) > 0.12) || pad.buttons.some((b) => b.pressed)) {
        this.source = 'gamepad';
        return {
          throttle: Math.max(0, Math.min(1, (-dz(pad.axes[1]) + 1) / 2)),
          yaw: dz(pad.axes[0]), pitch: -dz(pad.axes[3] ?? 0), roll: dz(pad.axes[2] ?? 0), live: true,
        };
      }
    }

    this.source = this.connected ? 'arduino (no data)' : 'keyboard';
    const k = this.keys;
    if (k.has('KeyW')) this._keyThrottle += 0.9 * dt;
    if (k.has('KeyS')) this._keyThrottle -= 0.9 * dt;
    if (k.has('Space')) this._keyThrottle = 0.52;
    this._keyThrottle = Math.max(0, Math.min(1, this._keyThrottle));
    // Sensitivity applies to the keyboard too, so the simulator feels the
    // same whatever the pilot flies it with.
    const g = this.feel.sensitivity;
    return {
      throttle: this._keyThrottle,
      yaw: ((k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0)) * g,
      pitch: ((k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0)) * g,
      roll: ((k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0)) * g,
      live: false,
    };
  }

  // ---------- setup wizard ----------

  /** Step 0: record the centres. The sticks must be released. */
  startWizard() {
    for (const ch of CHANNELS) this.cal[ch].center = this.raw[ch];
    this.wizard = { step: 0, waitingCenter: false, used: [], map: {} };
    return WIZARD_STEPS[0];
  }

  cancelWizard() { this.wizard = null; }

  /**
   * Call once per frame while the wizard is running.
   * @returns {null | {kind:'assigned', cmd, src, sign, step} | {kind:'done', map}}
   */
  wizardTick() {
    const w = this.wizard;
    if (!w || !this.live) return null;

    const maxDev = Math.max(...CHANNELS.map((ch) => Math.abs(this.raw[ch] - this.cal[ch].center)));
    if (w.waitingCenter) {
      if (maxDev < BACK_THRESHOLD) w.waitingCenter = false;
      return null;
    }

    // the channel that moved most and is not spoken for yet
    let best = null;
    for (const ch of CHANNELS) {
      if (w.used.includes(ch)) continue;
      const dev = this.raw[ch] - this.cal[ch].center;
      if (Math.abs(dev) < MOVE_THRESHOLD) continue;
      if (!best || Math.abs(dev) > Math.abs(best.dev)) best = { ch, dev };
    }
    if (!best) return null;

    const step = WIZARD_STEPS[w.step];
    const sign = Math.sign(best.dev);
    w.map[step.cmd] = { src: best.ch, sign };
    w.used.push(best.ch);
    w.step++;
    w.waitingCenter = true;

    if (w.step >= WIZARD_STEPS.length) {
      this.map = w.map;
      this.wizard = null;
      this.saveSettings();
      return { kind: 'done', map: this.map };
    }
    return { kind: 'assigned', cmd: step.cmd, src: best.ch, sign, step: WIZARD_STEPS[w.step] };
  }

  /** Record the current stick position as the centre. */
  calibrateCenter() {
    for (const ch of CHANNELS) this.cal[ch].center = this.raw[ch];
    this.saveSettings();
  }

  // ---------- persistence ----------

  saveSettings() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ v: SETTINGS_VERSION, cal: this.cal, map: this.map, feel: this.feel }));
    } catch {}
  }

  loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (!s || s.v !== SETTINGS_VERSION) {
        localStorage.removeItem(STORE_KEY);   // settings from an older version
        return;
      }
      if (s.cal) for (const ch of CHANNELS) if (s.cal[ch]) Object.assign(this.cal[ch], s.cal[ch]);
      if (s.map) for (const c of COMMANDS) if (s.map[c]) this.map[c] = s.map[c];
      if (s.feel) Object.assign(this.feel, s.feel);
    } catch {}
  }

  resetSettings() {
    this.cal = DEFAULT_CAL();
    this.map = DEFAULT_MAP();
    this.feel = { ...DEFAULT_FEEL };
    this.wizard = null;
    try { localStorage.removeItem(STORE_KEY); } catch {}
  }

  /** A readable summary of the mapping, shown in the panel. */
  describeMap() {
    const label = { throttle: 'thr', yaw: 'yaw', pitch: 'pitch', roll: 'roll' };
    return COMMANDS.map((c) => `${label[c]}=${this.map[c].src.toUpperCase()}${this.map[c].sign < 0 ? '−' : '+'}`).join('  ');
  }
}
