# Connecting and setting up the Arduino

A step-by-step guide, from the wires to a configured controller. Written to be
handed out in a lesson as it is. In Russian: [ARDUINO.ru.md](ARDUINO.ru.md).

---

## 1. What you need

| Part | Note |
|---|---|
| An Arduino board | Uno, Nano, Leonardo, Micro — anything with USB |
| 2 analogue joysticks | KY-023 / "PS2 joystick module", 5 pins: `GND`, `+5V`, `VRx`, `VRy`, `SW` |
| Jumper wires | 10 of them, or a breadboard |
| A USB cable | one that carries data, not just charge |
| Chrome or Edge | Web Serial does not exist in Firefox or Safari |

If your joysticks have 4 pins and no `SW`, everything still works: leave `D2`
and `D3` unconnected. The simulator does not use the buttons yet.

---

## 2. Wiring

The left joystick is throttle and yaw, the right one is tilt. This is "mode 2",
the layout most real transmitters use.

```
        LEFT joystick                        RIGHT joystick
     (throttle / yaw)                        (pitch / roll)

     GND  ──────────────► GND          GND  ──────────────► GND
     +5V  ──────────────► 5V           +5V  ──────────────► 5V
     VRy  ──────────────► A0           VRy  ──────────────► A2
     VRx  ──────────────► A1           VRx  ──────────────► A3
     SW   ──────────────► D2           SW   ──────────────► D3
```

The same thing in words:

| Wire | To | What it is |
|---|---|---|
| left `VRy` | `A0` | throttle — up/down |
| left `VRx` | `A1` | yaw — turning on the spot |
| left `SW` | `D2` | button (press the stick down) |
| right `VRy` | `A2` | pitch — forward/back |
| right `VRx` | `A3` | roll — sideways |
| right `SW` | `D3` | button |
| both `+5V` | `5V` | power |
| both `GND` | `GND` | ground |

On an Uno the digital pins are labelled with bare numbers, without a `D`: `D2`
and `D3` mean the sockets marked **2** and **3** in the `DIGITAL (PWM~)` header,
along the same edge as the USB connector. Never use `0` and `1` — the board
talks to the computer over them.

**About power.** On an Uno or a Nano use `5V`. On a 3.3 V board (a 3.3 V Pro
Micro, most ESP32 boards) connect the joystick's `+5V` to `3V3` instead,
otherwise the ADC saturates and half the stick travel does nothing. `GND` must
be connected: without a shared ground the readings drift on their own, even with
nobody touching the sticks.

An Uno has two `GND` pins next to each other, enough for both modules; if you
run short, join the joysticks' grounds together and run one wire to the board.
The same goes for `5V`. Two joysticks draw a fraction of a milliamp — they are
only a pair of potentiometers — so USB power is plenty.

---

## 3. Uploading the sketch

1. Open `arduino/drone_controller/drone_controller.ino` in the Arduino IDE.
2. **Tools → Board** — pick yours.
3. **Tools → Port** — pick the board's port.
   If no port appears: Nano clones need the CH340 driver, Uno clones CH341.
   In Windows Device Manager the board should appear and disappear under
   "Ports (COM & LPT)" as you plug the cable in and out.
4. Press **Upload**.
5. Open the **Serial Monitor** at **115200**. Lines should stream past:

   ```
   J,512,498,505,511,0,0
   J,511,498,506,511,0,0
   ```

   Move the sticks and the numbers should change. Press a stick down and one of
   the last two numbers turns from `0` into `1`.

6. **Close the serial monitor.** This step is not optional: only one program at
   a time can hold a COM port, and while the monitor is open the browser cannot
   have it.

### If the monitor shows the wrong thing

| What you see | Cause |
|---|---|
| nothing | wrong speed in the monitor — set 115200 |
| garbage characters | the same, the baud rate does not match |
| all four numbers near 512 and frozen | no ground connected, or `VRx`/`VRy` swapped with `5V` |
| one number stuck at `0` or `1023` | that wire is not seated, or is on the wrong pin |
| numbers drifting by ±30 on their own | no shared ground, or power from a weak USB hub |

---

## 4. Connecting to the simulator

1. Start the local server in the project folder:

```powershell
python tools/serve.py
```

2. Open <http://localhost:8000> in Chrome or Edge.
3. Press **"Connect Arduino"**.
4. The browser lists the ports — pick the board and connect. It asks for
   permission once per site and remembers afterwards.
5. The label underneath turns green: **connected**. The raw values line starts
   streaming numbers — exactly what the board sends. The HUD "input" field reads
   `Arduino 50 Hz`.

If the "Connect Arduino" button is greyed out and says "needs Chrome / Edge",
you are in Firefox or Safari, which have no Web Serial.

**A quirk of the Uno and the Nano.** The board reboots the moment the port is
opened — that is how the DTR auto-reset works. So data appears a second or two
after you press Connect, not instantly. Wait; do not press the button again.
Leonardo and Micro have no such reset and start immediately.

---

## 5. Setting up the controller

Press **"Set up sticks"** and follow the four prompts:

1. Left stick **up** (throttle), hold;
2. Left stick **right** (yaw), hold;
3. Right stick **forward** (pitch), hold;
4. Right stick **right** (roll), hold.

Release the stick after each one and the wizard moves on by itself.

The simulator watches which channel changed and in which direction, and
remembers the mapping. So it does not matter how the joysticks are turned in
their frame, whether `VRx` and `VRy` are swapped, or which axis is inverted:
nothing has to be re-soldered, inverted by hand or re-flashed. The sticks must
be released before you start — that is when their centres are recorded.

The resulting mapping is shown in the panel, for example
`thr=A1−  yaw=A0+  pitch=A3−  roll=A2+`: command, pin and sign. Settings are
stored in the browser and survive a reload; **"Reset"** clears them.

If the wizard refuses to start and says to connect the Arduino first, no data is
arriving — go back to section 4.

---

## 6. Fine tuning (optional)

### Feel

Two sliders in "Conditions" change how twitchy the aircraft is without touching
any code: **sensitivity** (an overall multiplier on deflection) and **softness
near centre** (the expo curve). For a first lesson, sensitivity around 35–40%
is calmer than the 60% default.

### Dead zone

If the drone still drifts after setup, widen the dead zone in
[js/input.js](js/input.js), in `DEFAULT_CAL` — the `deadzone` field, in ADC
counts, 25 by default:

```js
a1: { center: 512, min: 0, max: 1023, deadzone: 40 },
```

Too wide a dead zone makes the controls feel stepped; do not go past 60.

### Smoothing

If the values jitter, the sketch has:

```cpp
const float SMOOTH = 0.35f;   // 0.0 twitchy, 0.8 smooth but laggy
```

Raise it to `0.5`. Past `0.7` the lag is noticeable, which is bad for learning:
the student stops feeling the link between stick and aircraft.

### Update rate

```cpp
const unsigned long PERIOD_MS = 20;   // 50 Hz
```

50 Hz is plenty. Going below 10 ms is pointless: the screen only refreshes
60 times a second.

---

## 7. When something does not work

| Symptom | What to do |
|---|---|
| the browser lists no port | close the Arduino IDE serial monitor and anything else holding a COM port; check the cable carries data |
| "connected", but raw values show a dash | the board sends the wrong format or speed; disconnect in the browser, open the serial monitor and compare the lines with `J,512,…` |
| the input field reads "arduino (no data)" | the stream stopped — a wire came loose or the board reset; reconnect |
| everything works but lags by half a second | lower `SMOOTH` in the sketch |
| one stick is alive, the other is not | check the second module's power: usually `+5V` or `GND` is not seated |
| you have to reconnect after every page reload | that is by design; the browser does not keep the port across loads |

There is also a check that needs no browser:

```powershell
python tools/check_arduino.py
```

It finds the board, reads the stream for five seconds while you sweep the
sticks, and reports the travel of each axis and whether the buttons responded.
It names the pin to check for any axis that stays silent.

The raw values line is the main debugging tool. If numbers are arriving and they
change as the sticks move, the hardware is sound, and anything left is solved by
the setup wizard.
