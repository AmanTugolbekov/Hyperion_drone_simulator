// Проверка обработки пульта без браузера и без железа.
// Запуск:  node tools/test_input.mjs
//
// Берём «злой» джойстик: оси перепутаны и перевёрнуты как угодно,
// и смотрим, что мастер настройки всё равно разложит всё правильно.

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

// Железо: какая команда к какому пину подключена на самом деле.
// A1 — вертикаль левого (перевёрнута), A0 — горизонталь левого,
// A3 — вертикаль правого, A2 — горизонталь правого (перевёрнута).
const HW = {
  throttle: { ch: 'a1', sign: -1 },
  yaw:      { ch: 'a0', sign: +1 },
  pitch:    { ch: 'a3', sign: -1 },
  roll:     { ch: 'a2', sign: +1 },
};
const CENTER = { a0: 518, a1: 510, a2: 531, a3: 502 };

const inp = new InputManager();
inp.connected = true;

/** Положить стики в заданное положение (-1..1 по каждой команде). */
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

// --- прогон мастера ---
pose();
inp.startWizard();
const order = ['throttle', 'yaw', 'pitch', 'roll'];
for (const step of order) {
  pose({ [step]: 1 });          // отклоняем стик в нужную сторону
  for (let i = 0; i < 3; i++) inp.wizardTick();
  pose();                        // отпускаем
  for (let i = 0; i < 3; i++) inp.wizardTick();
}

console.log('раскладка после мастера:', inp.describeMap());
console.log('совпала с железом      :',
  order.every((c) => inp.map[c].src === HW[c].ch && inp.map[c].sign === HW[c].sign));

// --- поведение команд ---
pose();                       console.log('покой          :', cmd());
pose({ throttle: 1 });        console.log('газ вверх      :', cmd());
pose({ throttle: -1 });       console.log('газ вниз       :', cmd());
pose({ pitch: 1 });           console.log('от себя        :', cmd());
pose({ pitch: -1 });          console.log('на себя        :', cmd());
pose({ roll: 1 });            console.log('вправо (крен)  :', cmd());
pose({ roll: -1 });           console.log('влево (крен)   :', cmd());
pose({ yaw: 1 });             console.log('вправо (поворот):', cmd());

// --- настройки переживают перезагрузку ---
const again = new InputManager();
console.log('после перезагрузки страницы:', again.describeMap());

// --- кривая отклика: насколько мягче стал отклик у центра ---
console.log('\nотклик по крену (стик → команда):');
for (const s of [0.1, 0.25, 0.5, 0.75, 1.0]) {
  pose({ roll: s });
  const c = inp.read(0.016);
  console.log(`  стик ${(s * 100).toFixed(0).padStart(3)}%  →  ${c.roll.toFixed(2)}`);
}
pose({ throttle: 1 });
console.log('газ на полном ходу (не смягчается):', inp.read(0.016).throttle.toFixed(2));
