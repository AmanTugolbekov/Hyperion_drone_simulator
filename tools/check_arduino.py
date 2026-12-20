"""
Проверка пульта без браузера: находит плату, читает поток и говорит,
что с ним не так. Запуск:  python tools/check_arduino.py

Монитор порта в Arduino IDE при этом должен быть закрыт.
"""
import sys, time, re

try:
    import serial
    from serial.tools import list_ports
except ImportError:
    sys.exit("Нет модуля pyserial. Установите:  pip install pyserial")

BAUD = 115200
LINE = re.compile(r"^J,(\d+),(\d+),(\d+),(\d+),(\d),(\d)$")
AXES = ["газ (A0)", "рыскание (A1)", "тангаж (A2)", "крен (A3)"]

# Описания портов, которые заведомо не Arduino
SKIP = ("bluetooth", "блютуз")
HINTS = ("arduino", "ch340", "ch341", "usb-serial", "usb serial", "wch", "ftdi", "cp210")


def find_port(wait_seconds=45):
    """Ждём появления платы: сначала по описанию, потом любой новый порт."""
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
        print("  …жду плату, подключите USB-кабель", end="\r", flush=True)
        time.sleep(1)


def main():
    port = sys.argv[1] if len(sys.argv) > 1 else None
    if port is None:
        print("Ищу плату…")
        found = find_port()
        if not found:
            print("\nПлата не найдена.")
            print("  • воткнут ли USB-кабель (и передаёт ли он данные, а не только заряд)")
            print("  • для клонов Uno/Nano нужен драйвер CH340")
            print("  • проверьте «Порты (COM и LPT)» в Диспетчере устройств")
            return 1
        port = found.device
        print(f"\nНашёл: {port} — {found.description}")

    try:
        ser = serial.Serial(port, BAUD, timeout=2)
    except serial.SerialException as e:
        print(f"Не удалось открыть {port}: {e}")
        print("Скорее всего порт занят: закройте монитор порта Arduino IDE и вкладку симулятора.")
        return 1

    with ser:
        print("Порт открыт. Uno перезагружается при открытии порта — жду 2 с…")
        time.sleep(2)
        ser.reset_input_buffer()

        good, junk, raw_examples = 0, 0, []
        mins = [1023] * 4
        maxs = [0] * 4
        buttons = [0, 0]
        t0 = time.time()
        print("Читаю 5 секунд. ПОКРУТИТЕ ОБА СТИКА ПО КРУГУ до упора и нажмите на них.\n")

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

        # ---- выводы ----
        print(f"Корректных строк: {good}  ({good / 5:.0f} в секунду)")
        if junk:
            print(f"Нераспознанных строк: {junk}, например: {raw_examples}")

        if good == 0:
            print("\nДанные не идут или идут в другом формате.")
            if junk:
                print("Строки есть, но формат не тот → залит другой скетч"
                      " или скорость не 115200.")
            else:
                print("Строк нет вообще → скетч не залит, либо порт не тот.")
            return 1

        if good < 150:
            print("Строк меньше ожидаемых ~250 — связь нестабильна"
                  " (длинные провода, плохой кабель или USB-хаб).")

        print()
        ok = True
        for i, name in enumerate(AXES):
            span = maxs[i] - mins[i]
            if span < 50:
                print(f"  ✗ {name:16} {mins[i]:4}..{maxs[i]:4}  — не реагирует!"
                      f" проверьте провод на A{i}")
                ok = False
            elif span < 600:
                print(f"  ! {name:16} {mins[i]:4}..{maxs[i]:4}  — ход маловат,"
                      f" возможно стик крутили не до упора")
            else:
                print(f"  ✓ {name:16} {mins[i]:4}..{maxs[i]:4}  — норма")

        print()
        for i, b in enumerate(buttons):
            side = "левая (D2)" if i == 0 else "правая (D3)"
            print(f"  {'✓' if b else '—'} кнопка {side}: "
                  f"{'нажатие поймано' if b else 'нажатие не замечено (или кнопка не подключена)'}")

        print("\nИтог:", "железо исправно, можно подключаться в браузере."
              if ok else "есть неподключённая ось — смотрите строки с ✗ выше.")
        return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
