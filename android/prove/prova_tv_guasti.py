#!/usr/bin/env python3
"""I casi brutti del telecomando TV: TV che sparisce, che torna, che ha un altro certificato, che nega il permesso. Avvia da sé la TV finta.

Uso: prova_tv_guasti.py <cartella del certificato già noto all'app>. Va lanciata dopo prova_tv.py, con la TV finta spenta.
"""
import os, re, subprocess, sys, tempfile, time
QUI = os.path.dirname(os.path.abspath(__file__)); A = ["adb", "-s", "emulator-5554"]; male = 0


def shell(x): return subprocess.run([*A, "shell", x], capture_output=True, text=True).stdout
class Finta:
    def __init__(s, *x):
        s.f = tempfile.NamedTemporaryFile("w+", delete=False); s.p = subprocess.Popen([sys.executable, "-u", f"{QUI}/tv_finta.py", *x], stdout=s.f)
    def dice(s, t, sec=12):
        fine = time.time() + sec
        while time.time() < fine:
            if t in open(s.f.name).read(): return True
            time.sleep(.2)
        return False
    def quante(s, t): return open(s.f.name).read().count(t)
    def via(s): s.p.kill(); s.p.wait()
def schermo(testo, sec=14):
    fine = time.time() + sec
    while time.time() < fine:
        shell("uiautomator dump /sdcard/u.xml"); x = shell("cat /sdcard/u.xml")
        m = re.search(r'text="' + testo + r'"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x)
        if m: return [(int(m[1]) + int(m[3])) // 2, (int(m[2]) + int(m[4])) // 2]
    return None
def controlla(nome, ok):
    global male; print("ok " if ok else "NO ", nome, flush=True); male += not ok


apri = "am start -W -n io.github.tonyphini.mousetroller/.MainActivity"
shell("am force-stop io.github.tonyphini.mousetroller")
f = Finta("--cartella", sys.argv[1]); time.sleep(1); shell(apri)
controlla("si collega alla TV nota", f.dice("gettone giusto")); f.via()
f = Finta("--cartella", sys.argv[1]); controlla("TV spenta e riaccesa: torna da sola", f.dice("gettone giusto", 15)); f.via()
f = Finta(); controlla("certificato diverso: avvisa", bool(schermo("Attenzione"))); time.sleep(4)
controlla("e non manda niente", f.quante("COLLEGA") == 0)
p = schermo("Cerca un.altra TV"); shell(f"input tap {p[0]} {p[1]}") if p else None
controlla("scelta di nuovo da chi la usa: riparte da capo", f.dice("senza gettone")); f.via()
shell("pm clear io.github.tonyphini.mousetroller"); shell("pm grant io.github.tonyphini.mousetroller android.permission.BLUETOOTH_CONNECT")
f = Finta("--nega"); shell(apri)
if p := schermo("Chiudi"): shell(f"input tap {p[0]} {p[1]}")
d = int(re.findall(r"(\d+)", shell("wm density"))[-1]) / 160
for y in (15, 40, 65):   # la barra del titolo sta sotto la tacca
    shell(f"input tap {round(60 * d)} {round(y * d)}")
    if p := schermo("TV", 3): shell(f"input tap {p[0]} {p[1]}"); break
if p := schermo("Samsung: usa il Wi-Fi"): shell(f"input tap {p[0]} {p[1]}")
controlla("permesso negato: lo dice", bool(schermo("Permesso"))); time.sleep(7)
controlla("e non insiste sulla TV", f.quante("COLLEGA") == 1); f.via()
sys.exit(male)
