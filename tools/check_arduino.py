"""
Check the controller without the browser: finds the board, reads the stream
and says what is wrong with it.  Run:  python tools/check_arduino.py

The Arduino IDE serial monitor must be closed while this runs.
"""
import sys, time, re

try:
    import serial
    from serial.tools import list_ports
except ImportError:
    sys.exit("pyserial is missing. Install it with:  pip install pyserial")

BAUD = 115200
LINE = re.compile(r"^J,(\d+),(\d+),(\d+),(\d+),(\d),(\d)$")
AXES = ["throttle (A0)", "yaw (A1)", "pitch (A2)", "roll (A3)"]

# Port descriptions that are certainly not an Arduino
SKIP = ("bluetooth",)
HINTS = ("arduino", "ch340", "ch341", "usb-serial", "usb serial", "wch", "ftdi", "cp210")


def find_port(wait_seconds=45):
    """Wait for the board: first by description, then any newly appeared port."""
    known = {p.device for p in list_ports.comports()}
    deadline = time.time() + wait_seconds
    while True:
        ports = list_ports.comports()
        for p in ports:
            d = (p.description or "").lower()
            if any(s in d for s in SKIP):
                continue
            if any(h in d for h in HINTS):
                return p
        for p in ports:
            if p.device not in known and not any(s in (p.description or "").lower() for s in SKIP):
                return p
        if time.time() > deadline:
            return None
        print("  …waiting for the board, plug in the USB cable", end="\r", flush=True)
        time.sleep(1)


def main():
    port = sys.argv[1] if len(sys.argv) > 1 else None
    if port is None:
        print("Looking for the board…")
        found = find_port()
        if not found:
            print("\nNo board found.")
            print("  • is the USB cable plugged in (and does it carry data, not just power)")
            print("  • Uno/Nano clones need the CH340 driver")
            print("  • check 'Ports (COM & LPT)' in Device Manager")
            return 1
        port = found.device
        print(f"\nFound: {port} — {found.description}")

    try:
        ser = serial.Serial(port, BAUD, timeout=2)
    except serial.SerialException as e:
        print(f"Could not open {port}: {e}")
        print("The port is most likely busy: close the Arduino IDE serial monitor and the simulator tab.")
        return 1

    with ser:
        print("Port open. An Uno reboots when the port opens — waiting 2 s…")
        time.sleep(2)
        ser.reset_input_buffer()

        good, junk, raw_examples = 0, 0, []
        mins = [1023] * 4
        maxs = [0] * 4
        buttons = [0, 0]
        t0 = time.time()
        print("Reading for 5 seconds. SWEEP BOTH STICKS to their limits and press them down.\n")

        while time.time() - t0 < 5:
            try:
                line = ser.readline().decode("utf-8", "replace").strip()
            except serial.SerialException:
                break
            if not line:
                continue
            m = LINE.match(line)
            if not m:
                junk += 1
                if len(raw_examples) < 3:
                    raw_examples.append(line)
                continue
            good += 1
            vals = [int(m.group(i)) for i in range(1, 5)]
            for i, v in enumerate(vals):
                mins[i] = min(mins[i], v)
                maxs[i] = max(maxs[i], v)
            buttons[0] |= int(m.group(5))
            buttons[1] |= int(m.group(6))

        # ---- verdict ----
        print(f"Valid lines: {good}  ({good / 5:.0f} per second)")
        if junk:
            print(f"Unrecognised lines: {junk}, for example: {raw_examples}")

        if good == 0:
            print("\nNo data, or data in another format.")
            if junk:
                print("Lines arrive but the format is wrong → a different sketch is"
                      " loaded, or the baud rate is not 115200.")
            else:
                print("No lines at all → the sketch is not loaded, or this is the wrong port.")
            return 1

        if good < 150:
            print("Fewer lines than the expected ~250 — the link is unsteady"
                  " (long wires, a poor cable or a USB hub).")

        print()
        ok = True
        for i, name in enumerate(AXES):
            span = maxs[i] - mins[i]
            if span < 50:
                print(f"  x {name:16} {mins[i]:4}..{maxs[i]:4}  — no response!"
                      f" check the wire on A{i}")
                ok = False
            elif span < 600:
                print(f"  ! {name:16} {mins[i]:4}..{maxs[i]:4}  — small travel,"
                      f" the stick may not have reached its limits")
            else:
                print(f"  v {name:16} {mins[i]:4}..{maxs[i]:4}  — fine")

        print()
        for i, b in enumerate(buttons):
            side = "left (D2)" if i == 0 else "right (D3)"
            print(f"  {'v' if b else '-'} {side} button: "
                  f"{'press detected' if b else 'no press seen (or not wired)'}")

        print("\nVerdict:", "the hardware is fine, connect it in the browser."
              if ok else "an axis is not connected — see the lines marked x above.")
        return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
