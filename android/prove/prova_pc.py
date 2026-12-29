#!/usr/bin/env python3
"""L'app col computer, nell'emulatore e senza Bluetooth: permesso, spiegazioni, tastiera, trackpad, controller, pause e cadute.

Al posto del Bluetooth un canale TCP lento uguale (MT_BLU) verso `mousetroller --finto`, che scrive quello che riceve. Serve la versione di prova
dell'app (assembleDebug) già installata, dati azzerati. Uso: prova_pc.py <mousetroller> <cartella delle figure>
"""
import os, re, subprocess, sys, tempfile, time
PROGRAMMA, FIGURE = sys.argv[1], sys.argv[2]
A = ["adb", "-s", "emulator-5554"]; APP = "io.github.tonyphini.mousetroller"; male = 0


def shell(x): return subprocess.run([*A, "shell", x], capture_output=True, text=True).stdout
def figura(n): open(f"{FIGURE}/{n}.png", "wb").write(subprocess.run([*A, "exec-out", "screencap", "-p"], capture_output=True).stdout)
def controlla(nome, ok, extra=""):
    global male; print("ok " if ok else "NO ", nome, "" if ok else str(extra)[-600:], flush=True); male += not ok
def tocca(x, y): shell(f"input tap {round(x * 1.5)} {round(y * 1.5)}")   # in punti della pagina: 1280 x 800
def schermo(testo, sec=10):
    fine = time.time() + sec
    while time.time() < fine:
        shell("uiautomator dump /sdcard/u.xml"); x = shell("cat /sdcard/u.xml")
        if m := re.search(r'text="(?:' + testo + r')"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x): return (int(m[1]) + int(m[3])) / 3, (int(m[2]) + int(m[4])) / 3
    return None
def premi(testo, sec=10):
    if p := schermo(testo, sec): tocca(*p)
    return bool(p)


class Pc:
    casa = tempfile.mkdtemp()
    def __init__(s):
        s.f = tempfile.NamedTemporaryFile("w+", delete=False); s.da = 0
        s.p = subprocess.Popen([PROGRAMMA, "--finto"], stdout=s.f, stderr=s.f, env={**os.environ, "XDG_CONFIG_HOME": s.casa, "MT_PORTA": "47837", "MT_BLU": "47847,28", "MT_NOME": "Legion", "MT_SISTEMA": "linux"})
    def nuovo(s, sec=.5): time.sleep(sec); t = open(s.f.name).read()[s.da:]; s.da += len(t); return t
    def dice(s, t, sec=8):
        fine = time.time() + sec
        while time.time() < fine:
            if t in open(s.f.name).read()[s.da:]: return True
            time.sleep(.05)
        return False
    def via(s): s.p.kill(); s.p.wait()
def tasti(t): return "".join(m[2] or f"<{m[1]}>" for m in re.finditer(r'Key \{ mods: \d+, key: (\d+), text: "([^"]*)"', t))


APRI = f"am start -W -n {APP}/.MainActivity"
from emulatore import dimentica_abbinamenti
dimentica_abbinamenti()   # un computer finto rimasto abbinato cambierebbe quello che l'app dice
shell("wm size 1200x1920; wm density 240; settings put system accelerometer_rotation 0; settings put system user_rotation 1; settings put secure immersive_mode_confirmations confirmed; logcat -c")
time.sleep(1); shell("wm user-rotation lock 1"); shell(APRI)
for _ in range(20):   # a volte l'emulatore si gira in ritardo, e allora i tocchi cadrebbero altrove
    if "cur=1920x1200" in shell("dumpsys window displays"): break
    time.sleep(.5)
else: sys.exit("lo schermo dell'emulatore non si gira")
controlla("senza permesso lo spiega", bool(schermo("Permesso", 15))); figura("pc_permesso")
controlla("e lo chiede ad Android", premi("Dai il permesso") and premi("Allow|Consenti", 8))
controlla("dato il permesso, dice che cosa manca", bool(schermo("Bluetooth spento|Abbina il computer", 15))); figura("pc_abbina")

pc = Pc(); shell(f"am force-stop {APP}"); shell(f"{APRI} --es finto 10.0.2.2:47847")
controlla("si collega", pc.dice("telefono collegato", 15)); time.sleep(1.5); figura("pc_tastiera"); pc.nuovo()
# i tasti sono spostati a destra dalla tacca del telefono dell'emulatore (1080x2400)
for _ in range(4):
    for x, y in [(893, 475), (454, 475), (821, 475), (509, 651), (253, 563)]: tocca(x, y)
t = tasti(pc.nuovo(1.5)); controlla("scrive «prova» quattro volte in fretta, senza perdere tasti", t == "prova" * 4, t)
shell("input swipe 300 200 1200 260 700"); t = pc.nuovo(); xs = [int(m[1]) for m in re.finditer(r"x: (\d+), y", t)]
# 600 punti sono 9500 centesimi di mm; l'emulatore disegna una ventina di volte al secondo e perde l'ultimo tratto (a pieno ritmo lo prova prova_app.mjs)
controlla("il trackpad sopra la tastiera segue il dito", len(xs) > 10 and 8000 < xs[-1] - xs[0] < 10000, (len(xs), xs[:1], xs[-1:]))
tocca(60, 15); time.sleep(.6); figura("pc_menu")
controlla("dal menu apre un controller", premi("XBOX 360", 15)); time.sleep(.8); figura("pc_controller"); pc.nuovo()
def pulsanti(t): return [int(m[1]) for m in re.finditer(r"buttons: (\d+), lx", t)]
tocca(1068, 370); t = pulsanti(pc.nuovo()); controlla("A si preme e si lascia", 1 in t and t[-1] == 0, t)
shell("input swipe 317 463 440 463 500"); t = pc.nuovo(); lx = [int(m[1]) for m in re.finditer(r"lx: (-?\d+)", t)]
controlla("la levetta va a destra e torna al centro", max(lx, default=0) > 25000 and lx[-1] == 0, lx)

pc.nuovo(); shell("input keyevent 3"); controlla("in secondo piano lascia il computer", pc.dice("telefono scollegato", 3)); pc.nuovo()
shell(APRI); controlla("al ritorno si ricollega", pc.dice("telefono collegato", 6)); pc.nuovo()
pc.via(); time.sleep(1); figura("pc_caduto"); pc = Pc()
controlla("programma riavviato: torna da sola", pc.dice("telefono collegato", 12))
e = [l for l in subprocess.run([*A, "logcat", "-d"], capture_output=True, text=True).stdout.splitlines() if f"Process: {APP}" in l or "chromium" in l and ("Uncaught" in l or "Error" in l)]
controlla("nessun errore nel registro", not e, e[:5]); pc.via()
shell("wm size reset; wm density reset; wm user-rotation lock 0")
print(f"{male} prove fallite" if male else "tutte superate"); sys.exit(male)
