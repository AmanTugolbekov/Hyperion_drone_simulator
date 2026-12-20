/*
  drone_controller.ino — пульт для 3D-симулятора дрона.

  Два аналоговых джойстика (модули KY-023 / PS2-style) отдают в браузер
  сырые значения АЦП по USB-Serial. Калибровка, мёртвая зона и инверсия
  осей делаются в симуляторе — так ученик видит, что именно приходит
  с железа, и сам настраивает пульт.

  ---------------------------------------------------------------
  СХЕМА ПОДКЛЮЧЕНИЯ (Arduino Uno / Nano / Leonardo / Micro)
  ---------------------------------------------------------------
    Левый джойстик (газ и рыскание):
      VRy  -> A0      вертикаль = газ
      VRx  -> A1      горизонталь = рыскание (поворот вокруг оси)
      SW   -> D2      кнопка (нажатие на стик)
    Правый джойстик (наклоны):
      VRy  -> A2      вертикаль = тангаж (вперёд / назад)
      VRx  -> A3      горизонталь = крен (вбок)
      SW   -> D3      кнопка
    Оба модуля:
      +5V  -> 5V      (на 3.3-вольтовых платах — к 3V3!)
      GND  -> GND

  ---------------------------------------------------------------
  ФОРМАТ ДАННЫХ
  ---------------------------------------------------------------
    J,<газ>,<рыскание>,<тангаж>,<крен>,<кнопкаL>,<кнопкаR>\n
    Например:  J,512,498,505,511,0,0
    Значения 0..1023, кнопки 0/1 (1 = нажата). 50 строк в секунду.

  Открывать монитор порта Arduino IDE во время работы симулятора нельзя:
  порт занимает кто-то один.
*/

const uint8_t PIN_THROTTLE = A0;
const uint8_t PIN_YAW      = A1;
const uint8_t PIN_PITCH    = A2;
const uint8_t PIN_ROLL     = A3;
const uint8_t PIN_BTN_L    = 2;
const uint8_t PIN_BTN_R    = 3;

const unsigned long BAUD = 115200;
const unsigned long PERIOD_MS = 20;   // 50 Гц

// Сглаживание: экспоненциальное среднее, чтобы убрать дрожание АЦП.
// 0.0 — без сглаживания (дёргано), 0.8 — очень плавно, но с задержкой.
const float SMOOTH = 0.35f;

float sThrottle, sYaw, sPitch, sRoll;
unsigned long lastSend = 0;

// Медианa из трёх измерений — дешёвый способ выбросить случайные скачки.
int readAxis(uint8_t pin) {
  int a = analogRead(pin);
  int b = analogRead(pin);
  int c = analogRead(pin);
  int hi = max(a, max(b, c));
  int lo = min(a, min(b, c));
  return a + b + c - hi - lo;
}

void setup() {
  Serial.begin(BAUD);
  pinMode(PIN_BTN_L, INPUT_PULLUP);   // кнопки джойстиков замыкают на GND
  pinMode(PIN_BTN_R, INPUT_PULLUP);

  sThrottle = readAxis(PIN_THROTTLE);
  sYaw      = readAxis(PIN_YAW);
  sPitch    = readAxis(PIN_PITCH);
  sRoll     = readAxis(PIN_ROLL);
}

void loop() {
  unsigned long now = millis();
  if (now - lastSend < PERIOD_MS) return;
  lastSend = now;

  sThrottle += (readAxis(PIN_THROTTLE) - sThrottle) * (1.0f - SMOOTH);
  sYaw      += (readAxis(PIN_YAW)      - sYaw)      * (1.0f - SMOOTH);
  sPitch    += (readAxis(PIN_PITCH)    - sPitch)    * (1.0f - SMOOTH);
  sRoll     += (readAxis(PIN_ROLL)     - sRoll)     * (1.0f - SMOOTH);

  // INPUT_PULLUP: отпущена = HIGH, нажата = LOW. Инвертируем.
  int btnL = (digitalRead(PIN_BTN_L) == LOW) ? 1 : 0;
  int btnR = (digitalRead(PIN_BTN_R) == LOW) ? 1 : 0;

  Serial.print(F("J,"));
  Serial.print((int)(sThrottle + 0.5f)); Serial.print(',');
  Serial.print((int)(sYaw + 0.5f));      Serial.print(',');
  Serial.print((int)(sPitch + 0.5f));    Serial.print(',');
  Serial.print((int)(sRoll + 0.5f));     Serial.print(',');
  Serial.print(btnL);                    Serial.print(',');
  Serial.println(btnR);
}
