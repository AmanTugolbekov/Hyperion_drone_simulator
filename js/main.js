import * as THREE from 'three';
import { DroneBody, MODES } from './physics.js';
import { InputManager, WIZARD_STEPS } from './input.js';
import { buildScene, buildDrone, Course, COURSES } from './world.js';

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const { scene } = buildScene(renderer);
const drone = buildDrone();
scene.add(drone);

const body = new DroneBody();
const input = new InputManager();

let course = new Course(scene, 'free');

// ---------- cameras ----------
const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 500);
const CAM_MODES = ['chase', 'fpv', 'ground', 'top'];
let camMode = 0;
const camPos = new THREE.Vector3(0, 4, 8);
const groundCam = new THREE.Vector3(0, 2.2, 9);

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== w || canvas.height !== h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
}

function updateCamera(dt) {
  const mode = CAM_MODES[camMode];
  if (mode === 'fpv') {
    camera.fov = 90;
    // Sit the camera just ahead of the nose cone (it ends at -0.37),
    // otherwise the cone covers the bottom third of the frame.
    const offset = new THREE.Vector3(0, 0.12, -0.45).applyQuaternion(drone.quaternion);
    camera.position.copy(drone.position).add(offset);
    // A camera looks down its own -Z and the drone's nose points at -Z too,
    // so no extra turn is needed: the orientations already agree.
    camera.quaternion.copy(drone.quaternion);
  } else if (mode === 'chase') {
    camera.fov = 62;
    const yawOnly = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, body.euler.yaw, 0));
    const want = drone.position.clone().add(new THREE.Vector3(0, 1.6, 5.2).applyQuaternion(yawOnly));
    camPos.lerp(want, 1 - Math.pow(0.0025, dt));
    camera.position.copy(camPos);
    camera.lookAt(drone.position.clone().add(new THREE.Vector3(0, 0.3, 0)));
  } else if (mode === 'ground') {
    camera.fov = 48;
    camera.position.copy(groundCam);
    camera.lookAt(drone.position);
  } else {
    camera.fov = 62;
    camera.position.set(drone.position.x, drone.position.y + 22, drone.position.z + 0.01);
    camera.lookAt(drone.position);
  }
  camera.updateProjectionMatrix();
}

// ---------- wind ----------
let windStrength = 0;        // 0..1
const windVector = new THREE.Vector3();
let windPhase = 0;

// ---------- course run state ----------
const mission = { time: 0, running: false, gatesTotal: 0, best: {} };
try { mission.best = JSON.parse(localStorage.getItem('droneSimBest') || '{}'); } catch {}

const hud = {
  alt: document.getElementById('h-alt'),
  spd: document.getElementById('h-spd'),
  thr: document.getElementById('h-thr'),
  bat: document.getElementById('h-bat'),
  mode: document.getElementById('h-mode'),
  src: document.getElementById('h-src'),
  gates: document.getElementById('h-gates'),
  time: document.getElementById('h-time'),
  msg: document.getElementById('message'),
  hint: document.getElementById('hint-text'),
  bars: {
    throttle: document.getElementById('bar-throttle'),
    yaw: document.getElementById('bar-yaw'),
    pitch: document.getElementById('bar-pitch'),
    roll: document.getElementById('bar-roll'),
  },
  raw: document.getElementById('raw-values'),
  map: document.getElementById('map-view'),
  horizon: document.getElementById('horizon-inner'),
};

let messageTimer = 0;
function say(text, kind = 'info', seconds = 2.5) {
  hud.msg.textContent = text;
  hud.msg.className = `message ${kind} show`;
  messageTimer = seconds;
}

function loadCourse(key) {
  course.dispose();
  course = new Course(scene, key);
  mission.gatesTotal = course.gates.length;
  mission.time = 0;
  mission.running = false;
  hud.hint.textContent = COURSES[key].hint;
  document.querySelectorAll('[data-course]').forEach((b) =>
    b.classList.toggle('active', b.dataset.course === key));
  respawn();
  const b = mission.best[key];
  say(`${COURSES[key].name}${b ? ` · best ${b.toFixed(1)} s` : ''}`, 'info', 3);
}

function respawn() {
  body.reset(new THREE.Vector3(0, 0.25, 0));
  camPos.set(0, 4, 8);
  course.nextGate = 0;
  course.finished = false;
  course.gates.forEach((g) => (g.userData.passed = false));
  course.highlightNext();
  mission.time = 0;
  mission.running = false;
}

// ---------- UI ----------
document.querySelectorAll('[data-course]').forEach((btn) => {
  btn.addEventListener('click', () => loadCourse(btn.dataset.course));
});

const modeBtn = document.getElementById('btn-mode');
modeBtn.addEventListener('click', () => {
  body.mode = body.mode === MODES.ANGLE ? MODES.ACRO : MODES.ANGLE;
  say(body.mode === MODES.ANGLE ? 'Angle mode: the drone levels itself' : 'Acro mode: levelling is up to you', 'info', 3);
});

document.getElementById('btn-respawn').addEventListener('click', () => { respawn(); say('Back on the pad', 'info', 1.5); });
document.getElementById('btn-camera').addEventListener('click', () => { camMode = (camMode + 1) % CAM_MODES.length; });

const sensSlider = document.getElementById('sens');
const expoSlider = document.getElementById('expo');
const feelNote = document.getElementById('feel-note');

// Which preset is loaded matters enough to say out loud: the trainer softens
// the sticks, the ground station does not, and a pilot who practises on one
// and flies the other meets a responsiveness they have not trained for.
const FEEL_NOTES = {
  trainer: 'Softened near centre — forgiving for a first flight, but gentler ' +
    'than the real aircraft.',
  aircraft: 'Linear, full scale — exactly how the ground station drives the ' +
    'aircraft. Fly this before you fly the real thing.',
  custom: 'Custom — neither preset. The aircraft is linear at 100%.',
};

function syncFeelUi() {
  sensSlider.value = String(Math.round(input.feel.sensitivity * 100));
  expoSlider.value = String(Math.round(input.feel.expo * 100));
  document.getElementById('sens-label').textContent = `${sensSlider.value}%`;
  document.getElementById('expo-label').textContent = `${expoSlider.value}%`;
  const preset = input.feelPreset ?? 'custom';
  feelNote.textContent = FEEL_NOTES[preset];
  document.getElementById('btn-feel-trainer')
    .classList.toggle('active', preset === 'trainer');
  document.getElementById('btn-feel-aircraft')
    .classList.toggle('active', preset === 'aircraft');
}

sensSlider.addEventListener('input', () => {
  input.feel.sensitivity = Number(sensSlider.value) / 100;
  input.saveSettings();
  syncFeelUi();
});

expoSlider.addEventListener('input', () => {
  input.feel.expo = Number(expoSlider.value) / 100;
  input.saveSettings();
  syncFeelUi();
});

for (const [preset, id] of [['trainer', 'btn-feel-trainer'],
                            ['aircraft', 'btn-feel-aircraft']]) {
  document.getElementById(id).addEventListener('click', () => {
    input.setFeelPreset(preset);
    syncFeelUi();
    say(preset === 'aircraft' ? 'Sticks set to match the aircraft'
                              : 'Sticks set to trainer', 'info', 2);
  });
}

syncFeelUi();

const windSlider = document.getElementById('wind');
windSlider.addEventListener('input', () => {
  windStrength = Number(windSlider.value) / 100;
  document.getElementById('wind-label').textContent = `${Math.round(windStrength * 100)}%`;
});

const serialBtn = document.getElementById('btn-serial');
const serialState = document.getElementById('serial-state');
serialBtn.addEventListener('click', async () => {
  if (input.connected) {
    await input.disconnectSerial();
    serialBtn.textContent = 'Connect Arduino';
    serialState.textContent = 'not connected';
    serialState.className = 'state off';
    return;
  }
  try {
    serialState.textContent = 'opening port…';
    await input.connectSerial(Number(document.getElementById('baud').value));
    serialBtn.textContent = 'Disconnect';
    serialState.textContent = 'connected';
    serialState.className = 'state on';
    say('Arduino connected', 'good', 2);
  } catch (e) {
    serialState.textContent = e.message || 'error';
    serialState.className = 'state off';
  }
});
if (!input.serialSupported) {
  serialBtn.disabled = true;
  serialState.textContent = 'needs Chrome / Edge';
}

// ---------- stick setup wizard ----------
const wizEl = document.getElementById('wizard');
const wizText = document.getElementById('wiz-text');
const wizList = document.getElementById('wiz-list');

function renderWizList(current) {
  wizList.innerHTML = '';
  WIZARD_STEPS.forEach((st, i) => {
    const li = document.createElement('li');
    li.textContent = st.text;
    if (i < current) li.className = 'done';
    else if (i === current) li.className = 'current';
    wizList.appendChild(li);
  });
}

function startWizard() {
  if (!input.live) {
    say('Connect the Arduino first — the wizard needs live stick data', 'bad', 3.5);
    return;
  }
  const first = input.startWizard();
  wizText.textContent = first.text;
  renderWizList(0);
  wizEl.hidden = false;
}

function stopWizard() {
  input.cancelWizard();
  wizEl.hidden = true;
}

document.getElementById('btn-wizard').addEventListener('click', startWizard);
document.getElementById('wiz-cancel').addEventListener('click', () => {
  stopWizard();
  say('Setup cancelled', 'info', 2);
});

document.getElementById('btn-reset-input').addEventListener('click', () => {
  input.resetSettings();
  stopWizard();
  say('Controller settings reset', 'info', 2.5);
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyC') camMode = (camMode + 1) % CAM_MODES.length;
  if (e.code === 'KeyR') { respawn(); say('Back on the pad', 'info', 1.5); }
  if (e.code === 'KeyM') modeBtn.click();
  if (e.code === 'KeyH') document.body.classList.toggle('hide-panel');
});

// ---------- main loop ----------
const prevPos = new THREE.Vector3();
let last = performance.now();

function tick(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  resize();

  const cmd = input.read(dt);

  if (input.wizard) {
    const ev = input.wizardTick();
    if (ev?.kind === 'assigned') {
      wizText.textContent = ev.step.text;
      renderWizList(input.wizard.step);
    } else if (ev?.kind === 'done') {
      wizEl.hidden = true;
      say('Sticks configured: ' + input.describeMap(), 'good', 5);
    }
  }

  // wind: a slow drift plus gusts
  windPhase += dt;
  const gust = 0.6 + 0.4 * Math.sin(windPhase * 0.7) * Math.sin(windPhase * 0.23 + 1.3);
  windVector.set(
    Math.sin(windPhase * 0.31) * 3.2 * windStrength * gust,
    Math.sin(windPhase * 0.9) * 0.6 * windStrength * gust,
    Math.cos(windPhase * 0.27) * 3.2 * windStrength * gust
  );

  prevPos.copy(body.position);
  body.step(cmd, dt, { windVector });

  if (!body.crashed) {
    const hit = course.checkCollision(body.position, drone.userData.radius);
    if (hit) { body.crash(hit); say(`Crash: ${hit}. Press R to restart`, 'bad', 4); }
  }

  if (!body.crashed && !course.finished) {
    if (!mission.running && course.gates.length && body.position.y > 0.5) {
      mission.running = true;
    }
    if (mission.running) mission.time += dt;

    const ev = course.checkGates(prevPos, body.position);
    if (ev === 'gate') say(`Gate ${course.nextGate} of ${course.gates.length}`, 'good', 1.2);
    if (ev === 'finish') finish();

    if (course.requireLanding && course.nextGate >= course.gates.length) {
      const onPad = Math.hypot(body.position.x, body.position.z) < 2.0;
      if (body.landed && onPad && body.speed < 1.0 && cmd.throttle < 0.2) finish('Landed on the pad!');
    }
  }

  // visuals
  drone.position.copy(body.position);
  drone.quaternion.copy(body.quaternion);
  for (const r of drone.userData.rotors) r.group.rotation.y = body.rotorSpin * r.dir * 6;
  if (body.crashed) drone.rotation.z += 0.0;

  updateCamera(dt);
  renderer.render(scene, camera);
  updateHud(cmd, dt);
  requestAnimationFrame(tick);
}

function finish(text = 'Course complete!') {
  if (course.finished) return;
  course.finished = true;
  mission.running = false;
  const t = mission.time;
  const prev = mission.best[course.key];
  const record = !prev || t < prev;
  if (record) {
    mission.best[course.key] = t;
    try { localStorage.setItem('droneSimBest', JSON.stringify(mission.best)); } catch {}
  }
  say(`${text} Time ${t.toFixed(1)} s${record ? ' — new best!' : ` (best ${prev.toFixed(1)} s)`}`, 'good', 6);
}

function updateHud(cmd, dt) {
  hud.alt.textContent = body.altitude.toFixed(1);
  hud.spd.textContent = body.speed.toFixed(1);
  hud.thr.textContent = Math.round(cmd.throttle * 100);
  hud.bat.textContent = Math.round(body.batteryWh);
  hud.mode.textContent = body.mode === MODES.ANGLE ? 'Angle' : 'Acro';
  hud.src.textContent = input.connected && cmd.live
    ? `Arduino ${input.packetRate} Hz`
    : (input.source === 'gamepad' ? 'gamepad' : 'keyboard');
  hud.gates.textContent = course.gates.length ? `${course.nextGate}/${course.gates.length}` : '—';
  hud.time.textContent = course.gates.length ? mission.time.toFixed(1) : '—';

  hud.bars.throttle.style.height = `${cmd.throttle * 100}%`;
  hud.bars.yaw.style.transform = `translateX(${cmd.yaw * 42}px)`;
  hud.bars.pitch.style.transform = `translateY(${-cmd.pitch * 42}px)`;
  hud.bars.roll.style.transform = `translateX(${cmd.roll * 42}px)`;

  hud.raw.textContent = input.connected
    ? `A0 ${input.raw.a0}  A1 ${input.raw.a1}  A2 ${input.raw.a2}  A3 ${input.raw.a3}`
    : '—';
  hud.map.textContent = input.describeMap();

  const rollDeg = THREE.MathUtils.radToDeg(body.euler.roll);
  const pitchDeg = THREE.MathUtils.radToDeg(body.euler.pitch);
  hud.horizon.style.transform = `translateY(${pitchDeg * 1.6}px) rotate(${rollDeg}deg)`;

  if (messageTimer > 0) {
    messageTimer -= dt;
    if (messageTimer <= 0) hud.msg.className = 'message';
  }

  document.getElementById('bat-fill').style.width = `${body.batteryWh}%`;
  if (body.batteryWh < 15 && !body.crashed) hud.bat.classList.add('warn');
  else hud.bat.classList.remove('warn');
}

loadCourse('free');
requestAnimationFrame(tick);

// For debugging and lessons: the live state is reachable from the console as window.sim
window.sim = { body, drone, input, get course() { return course; }, THREE };
