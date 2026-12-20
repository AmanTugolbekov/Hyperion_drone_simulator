# Hyperion — flight simulator

Part of the [Hyperion](https://github.com/AmanTugolbekov/Hyperion) project: a
trainer for learning to fly before anyone puts the real aircraft in the air.
The controller is two analogue sticks on an Arduino, in the same "mode 2"
layout the project's ground station uses.

![The simulator flying the slalom course](docs/screenshot.jpg)

A browser 3D quadcopter simulator. The Arduino sends stick positions over USB
and the page reads them through Web Serial. A keyboard and a gamepad work as
fallbacks, so the trainer is usable without any hardware at all.

## What is here

```
index.html                       the simulator page
css/style.css                    interface and HUD
js/main.js                       loop, cameras, courses, HUD
js/physics.js                    flight model (Angle and Acro modes)
js/world.js                      scene, drone model, obstacles, courses
js/input.js                      Web Serial, stick setup wizard, keyboard, gamepad
js/vendor/three.module.js        three.js r169, bundled so no network is needed
arduino/drone_controller/        the controller sketch
ARDUINO.md, ARDUINO.ru.md        wiring and setup guide, English and Russian
tools/serve.py                   local server that defeats module caching
tools/check_arduino.py           hardware check without the browser
tools/test_input.mjs             input logic and protocol conformance test
tools/vectors.json               protocol test vectors, shared with the aircraft
```

## Try it

The trainer runs from GitHub Pages, no install needed:
**<https://amantugolbekov.github.io/Hyperion_drone_simulator/>**

Fly it with the keyboard, or plug in an Arduino: Pages is served over HTTPS, so
Web Serial works there just as it does locally.

## Running it locally

ES modules do not load from `file://`, so a local server is needed:

```powershell
python tools/serve.py
```

Then open <http://localhost:8000> in **Chrome or Edge** — Web Serial exists only
there. Firefox and Safari will run the simulator, but will not connect the
Arduino, leaving the keyboard.

`tools/serve.py` is an ordinary static server with caching disabled. Plain
`python -m http.server` also works, but browsers hold on to old copies of
`js/*.js` and edits stay invisible even after a hard reload.

## Connecting the Arduino

The step-by-step guide, with the wiring diagram, the setup wizard and the usual
mistakes, is in [ARDUINO.md](ARDUINO.md) — also in Russian, for teaching, as
[ARDUINO.ru.md](ARDUINO.ru.md). In short:

1. Wire it up (pinout at the top of the sketch): left joystick to `A0`/`A1` and
   `D2`, right to `A2`/`A3` and `D3`, power to `5V`/`GND`.
2. Upload `arduino/drone_controller/drone_controller.ino`.
3. **Close the Arduino IDE serial monitor** — only one program can hold a port.
4. On the page press "Connect Arduino" and pick the board's port.
5. Press "Set up sticks" and follow the four prompts.

The raw values line shows what the board actually sends, which makes debugging
quick: a dash means no data; numbers that never change mean a wire is on the
wrong pin.

## Controls

| Stick | Axis | Effect |
|---|---|---|
| left, up/down | throttle | climb and descend |
| left, left/right | yaw | turn on the spot |
| right, up/down | pitch | forward / back |
| right, left/right | roll | sideways |

This is "mode 2", the layout most real transmitters use.

The setup wizard decides which pin feeds which command by watching the sticks
move, so the modules can be mounted at any angle and the wires can be in any
order. Nothing has to be re-soldered or re-flashed.

Keyboard: `W`/`S` throttle, `Space` jumps straight to hover throttle, `A`/`D`
yaw, arrows tilt, `C` camera, `R` respawn, `M` mode, `H` hides the panel.

## Flight modes

- **Angle** — the stick asks for a tilt angle; release it and the drone levels
  itself. Everyone starts here; crashing is hard.
- **Acro** — the stick asks for a rotation rate and levelling is up to you.
  This is how racing drones fly; move on to it once hovering is steady.

Switch with the "Angle / Acro" button or the `M` key.

## Courses

- **Free flight** — an open field with a couple of buildings and trees. Take
  off, hold a hover, land in the yellow circle.
- **Slalom** — five gates in a zigzag, timed.
- **Corridor** — a narrow gap between walls with gates at different heights.
- **Spot landing** — fly the gates, come back and touch down below 1 m/s.

A gate counts only when the drone passes through the ring. Clipping a ring, a
tree or a wall is a crash; `R` puts the drone back on the pad. The best time per
course is kept in the browser.

The wind slider adds drift and gusts, which shows plainly why roll corrections
are needed. Cameras cycle through chase, FPV, ground and top-down.

## Tuning the feel

### Two presets, and why it matters which one you train on

The trainer softens the sticks by default. The ground station does not: it
sends stick position to the aircraft linearly, at full scale, with no curve
and no multiplier. For a long time neither side said so, which meant a pilot
could practise until hovering felt easy and then meet an aircraft noticeably
more responsive than anything they had flown.

So "Conditions" has two presets:

| | sensitivity | softness | for |
|---|---|---|---|
| **Trainer** | 60% | 60% | first flights — forgiving, hard to over-control |
| **As the aircraft** | 100% | 0% | exactly how the ground station drives the real aircraft |

Learn on **Trainer**; before flying the real thing, fly **As the aircraft**
until that feels ordinary too. The panel says which preset is loaded, and says
"Custom" as soon as either slider is moved off one.

That the second preset really does match is checked, not asserted:
`node tools/test_input.mjs` encodes the trainer's own stick output into
protocol frames and compares them against
[`tools/vectors.json`](tools/vectors.json), a copy of the test vectors from the
[umbrella repository](https://github.com/AmanTugolbekov/Hyperion/tree/main/reference)
that the ground station is held to as well.

### The sliders

Two sliders in "Conditions" decide how twitchy the aircraft is:

- **sensitivity** — an overall multiplier on stick deflection. Around 35–40%
  suits a complete beginner, 80% an assured one. Throttle is never scaled.
- **softness near centre** — the expo curve. At 60% a quarter of stick travel
  produces only 0.06 of command, while full deflection keeps its full range, so
  an unsteady hand stops jerking the aircraft.

Settings are stored in the browser and survive a reload. "Reset" restores them.

## How it works — for a lesson

The model in `js/physics.js` is deliberately plain and readable, and it repays
being walked through with students: thrust points along the drone's own "up", so
tilting sends part of it sideways and leaves less holding the aircraft up —
hence the rule "tilt, then add throttle". Angle mode is a PD controller (`kP`,
`kD` in the code); raise `kP` and the aircraft starts to oscillate, which is
worth showing once.

The airframe parameters — mass, thrust-to-weight ratio, drag, tilt limit — are
all in the `DroneBody` constructor and are easy to play with.

`node tools/test_input.mjs` exercises the input path without a browser or any
hardware: it runs the wizard against a deliberately scrambled controller,
prints the response curve, and then checks the stick output against the
project's protocol vectors. It exits non-zero if those checks fail.

## Limits

This is a teaching model, not an accurate simulator: there is no gyroscopic
precession, no ground effect, no per-motor RPM and no propeller aerodynamics.
That is enough to build the basic stick-to-aircraft coordination, but FPV racing
skill does not transfer from it in full.
