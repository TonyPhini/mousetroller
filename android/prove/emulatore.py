"""Quello che serve a tutte le prove sull'emulatore: tocchi veri, bottoni delle finestre, figure. La cartella delle figure è l'ultimo argomento."""
import json, os, re, subprocess, sys, time
APP = "io.github.tonyphini.mousetroller"
QUI = os.path.dirname(os.path.abspath(__file__))
figure = sys.argv[-1]
A = ["adb", "-s", "emulator-5554"]
male = []


def adb(*x): return subprocess.run([*A, *x], capture_output=True, text=True).stdout
def shell(x): return adb("shell", x)
def figura(n): open(f"{figure}/{n}.png", "wb").write(subprocess.run([*A, "exec-out", "screencap", "-p"], capture_output=True).stdout)


def controlla(nome, ok, extra=""):
    print("ok " if ok else "NO ", nome, "" if ok else extra, flush=True)
    if not ok: male.append(nome)


def aspetta(f, s=12):
    fine = time.time() + s
    while time.time() < fine:
        if f(): return True
        time.sleep(.2)
    return False


def in_piedi():
    """La prova del computer lascia lo schermo sdraiato, e non sempre torna su al primo ordine."""
    def dritto(): return "mCurrentRotation=ROTATION_0" in shell("dumpsys window displays")
    def prova(): shell("wm user-rotation lock 0"); time.sleep(.5); return dritto()
    assert aspetta(prova), "lo schermo non torna in piedi"


w, h = map(int, re.findall(r"(\d+)x(\d+)", shell("wm size"))[-1])
d = int(re.findall(r"(\d+)", shell("wm density"))[-1]) / 160
u = min(w / d / 430, h / d / 932)
def punto(x, y): return round((w / d / 2 + x * u) * d), round(((h / d - 932 * u) / 2 + y * u) * d)
def tocca(x, y): a, b = punto(x, y); shell(f"input tap {a} {b}")
def tieni(x, y, ms, x2=None, y2=None): a, b = punto(x, y); c, e = punto(x2 if x2 is not None else x, y2 if y2 is not None else y); shell(f"input swipe {a} {b} {c} {e} {ms}")


def tasto_html(testo):
    """I bottoni delle finestre stanno nell'albero dell'accessibilità della pagina."""
    for _ in range(4):      # la prima lettura sveglia l'accessibilità della pagina e torna vuota
        shell("uiautomator dump /sdcard/u.xml")
        if m := re.search(r'text="' + re.escape(testo) + r'"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', shell("cat /sdcard/u.xml")): break
    else: return False
    a, b, c, e = map(int, m.groups()); shell(f"input tap {(a + c) // 2} {(b + e) // 2}"); return True


def apri_menu():
    """La barra del titolo sta sotto la tacca, che cambia da un telefono all'altro: si prova un po' più in giù ogni volta."""
    for x, y in ((60, 15), (w / d / 2, h / d / 2 - 932 * u / 2 + 24 * u), (60, 40), (60, 65)):      # la seconda è la targhetta del telecomando
        shell(f"input tap {round(x * d)} {round(y * d)}"); time.sleep(.6)
        shell("uiautomator dump /sdcard/u.xml")
        if 'text="TASTIERA"' in shell("cat /sdcard/u.xml"): return True
    return False


def dimentica_abbinamenti():
    """Toglie tutti i dispositivi abbinati nelle prove di prima (serve un'immagine dell'emulatore con «adb root»)."""
    adb("root"); time.sleep(1); adb("wait-for-device")
    shell("cmd bluetooth_manager disable; cmd bluetooth_manager wait-for-state:STATE_OFF; rm -f /data/misc/bluedroid/bt_config.*; cmd bluetooth_manager enable; cmd bluetooth_manager wait-for-state:STATE_ON")


def tasti_tv():
    """I tasti del telecomando della TV presi dal disegno (nome, x, y), così le prove li toccano tutti anche se cambiano: telecomando, numeri, zona."""
    disegno = json.loads(subprocess.run(["node", "--input-type=module", "-e", """
globalThis.Path2D = class { roundRect() {} arc() {} addPath() {} }; globalThis.DOMMatrix = class { translate() { return this; } rotate() { return this; } };
const { TV, TV_NUMERI } = await import(process.argv[1]);
console.log(JSON.stringify([TV, TV_NUMERI].map((m) => ({ dpad: m.dpad, point: m.point, keys: m.keys.map((k) => [k.act, k.x, k.y]) }))));
""", f"{QUI}/../../ricevitore/pagina/modelli.js"], capture_output=True, text=True, check=True).stdout)
    x, y, l = disegno[0]["dpad"]
    croce = [("up", x, y - l * .7), ("down", x, y + l * .7), ("left", x - l * .7, y), ("right", x + l * .7, y)]
    return ([tuple(k) for k in disegno[0]["keys"] if k[0] not in ("pagina", "app", "scrivi")] + croce,
            [tuple(k) for k in disegno[1]["keys"] if k[0][0] == "n" or k[0] in ("dash", "prech")], disegno[0]["point"])
def tocca_molti(quali): shell("; ".join("input tap %d %d; sleep 0.05" % punto(x, y) for _, x, y in quali))
