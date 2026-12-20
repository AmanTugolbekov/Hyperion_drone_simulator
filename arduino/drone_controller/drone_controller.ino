/*
  drone_controller.ino — the stick controller for the Hyperion flight simulator.

  Two analogue joysticks (KY-023 / PS2-style modules) report their raw ADC
  readings to the browser over USB serial. Calibration, dead zone and axis
  direction are all handled in the simulator, so a student can see exactly what
  the hardware sends and set the controller up themselves.

  ---------------------------------------------------------------
  WIRING (Arduino Uno / Nano / Leonardo / Micro)
  ---------------------------------------------------------------
    Left joystick (throttle and yaw):
      VRy  -> A0      vertical   = throttle
      VRx  -> A1      horizontal = yaw (turn on the spot)
      SW   -> D2      button (press the stick down)
    Right joystick (tilt):
      VRy  -> A2      vertical   = pitch (forward / back)
      VRx  -> A3      horizontal = roll (sideways)
      SW   -> D3      button
    Both modules:
      +5V  -> 5V      (on a 3.3 V board use 3V3 instead!)
      GND  -> GND

  The wizard in the simulator works out the mapping from how the sticks move,
  so this wiring is a suggestion, not a requirement: swapped or rotated
  joysticks are sorted out in software.

  ---------------------------------------------------------------
  WIRE FORMAT
  ---------------------------------------------------------------
    J,<A0>,<A1>,<A2>,<A3>,<buttonL>,<buttonR>\n
    For example:  J,512,498,505,511,0,0
    Values are 0..1023, buttons 0/1 (1 = pressed), 50 lines per second.

  Do not keep the Arduino IDE serial monitor open while the simulator runs:
  only one program at a time can hold the port.
*/

const uint8_t PIN_THROTTLE = A0;
const uint8_t PIN_YAW      = A1;
const uint8_t PIN_PITCH    = A2;
const uint8_t PIN_ROLL     = A3;
const uint8_t PIN_BTN_L    = 2;
const uint8_t PIN_BTN_R    = 3;

const unsigned long BAUD = 115200;
const unsigned long PERIOD_MS = 20;   // 50 Hz

// Smoothing: an exponential moving average that takes the jitter out of the
// ADC. 0.0 is no smoothing (twitchy), 0.8 is very smooth but laggy.
const float SMOOTH = 0.35f;

float sThrottle, sYaw, sPitch, sRoll;
unsigned long lastSend = 0;

// Median of three readings — a cheap way to throw out stray spikes.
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
  pinMode(PIN_BTN_L, INPUT_PULLUP);   // the stick buttons pull the pin to GND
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

  // With INPUT_PULLUP a released button reads HIGH and a pressed one LOW.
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
