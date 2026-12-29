#!/usr/bin/env python3
"""Prova intera del telecomando TV: app nell'emulatore, tocchi veri, e la TV finta (tv_finta.py) che scrive quello che riceve.

Uso: prova_tv.py <registro della tv finta> <cartella delle figure>. L'app dev'essere già installata, dati azzerati.
"""
import json, re, subprocess, sys, time
registro, figure = sys.argv[1], sys.argv[2]
A = ["adb", "-s", "emulator-5554"]
male = 0


def adb(*x): return subprocess.run([*A, *x], capture_output=True, text=True).stdout
def shell(x): return adb("shell", x)
def figura(n): open(f"{figure}/{n}.png", "wb").write(subprocess.run([*A, "exec-out", "screencap", "-p"], capture_output=True).stdout)
def righe(): return open(registro).read().splitlines()


def controlla(nome, ok, extra=""):
    global male
    print("ok " if ok else "NO ", nome, "" if ok else extra, flush=True)
    male += not ok


def aspetta(f, s=12):
    fine = time.time() + s
    while time.time() < fine:
        if f(): return True
        time.sleep(.2)
    return False


w, h = map(int, re.findall(r"(\d+)x(\d+)", shell("wm size"))[-1])
d = int(re.findall(r"(\d+)", shell("wm density"))[-1]) / 160
u = min(w / d / 430, h / d / 932)
def punto(x, y): return round((w / d / 2 + x * u) * d), round(((h / d - 932 * u) / 2 + y * u) * d)
def tocca(x, y): a, b = punto(x, y); shell(f"input tap {a} {b}")
def tieni(x, y, ms, x2=None, y2=None): a, b = punto(x, y); c, e = punto(x2 if x2 is not None else x, y2 if y2 is not None else y); shell(f"input swipe {a} {b} {c} {e} {ms}")


def nuovi(da, s=.5):
    time.sleep(s)
    r = []
    for l in righe()[da:]:
        if " COMANDO " in l:
            p = json.loads(l.split(" COMANDO ")[1]); r.append((float(l.split()[0]), p))
    return r
def tasti(da, s=.5): return [p.get("DataOfCmd") for _, p in nuovi(da, s) if p.get("TypeOfRemote") == "SendRemoteKey"]


def tasto_html(testo):
    """I bottoni delle finestre stanno nell'albero dell'accessibilità della pagina."""
    for _ in range(4):      # la prima lettura sveglia l'accessibilità della pagina e torna vuota
        shell("uiautomator dump /sdcard/u.xml")
        if m := re.search(r'text="' + re.escape(testo) + r'"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', shell("cat /sdcard/u.xml")): break
    else: return False
    a, b, c, e = map(int, m.groups()); shell(f"input tap {(a + c) // 2} {(b + e) // 2}"); return True


def apri_menu():
    """La barra del titolo sta sotto la tacca, che cambia da un telefono all'altro: si prova un po' più in giù ogni volta."""
    for y in (15, 40, 65):
        shell(f"input tap {round(60 * d)} {round(y * d)}"); time.sleep(.6)
        shell("uiautomator dump /sdcard/u.xml")
        if 'text="TASTIERA"' in shell("cat /sdcard/u.xml"): return True
    return False


shell("settings put secure immersive_mode_confirmations confirmed")   # l'avviso di Android copre la parte alta
n0 = len(righe())
shell("am start -W -n io.github.tonyphini.mousetroller/.MainActivity")
time.sleep(2)
controlla("finché si usa la tastiera non disturba la TV", len(righe()) == n0, righe()[n0:])
controlla("dal menu si va alla TV", tasto_html("Chiudi") and apri_menu() and tasto_html("TV"))
controlla("trova la TV e bussa", aspetta(lambda: any("COLLEGA MouseTroller senza gettone" in l for l in righe()[n0:]), 25), righe()[n0:])
time.sleep(1.8); figura("tv_permesso"); time.sleep(2); figura("tv_collegata")

for nome, x, y, atteso in [("OK", 0, 232, "KEY_ENTER"), ("su", 0, 165, "KEY_UP"), ("sinistra", -70, 232, "KEY_LEFT"), ("in diagonale una freccia sola", 60, 262, "KEY_RIGHT"),
                           ("indietro", -104, 358, "KEY_RETURN"), ("home", 0, 358, "KEY_HOME"), ("volume su", -104, 574, "KEY_VOLUP"), ("muto", 0, 574, "KEY_MUTE"),
                           ("canale giù", 104, 634, "KEY_CHDOWN"), ("ingresso", 0, 100, "KEY_SOURCE"), ("play", -39, 696, "KEY_PLAY"), ("blu", 117, 804, "KEY_CYAN"), ("acceso", -104, 100, "KEY_POWER")]:
    n = len(righe()); tocca(x, y); r = tasti(n); controlla(f"{nome}: {atteso}", r == [atteso], r)

n = len(righe()); tieni(-104, 634, 1500); r = tasti(n)
controlla("volume giù tenuto: si ripete e si ferma", 5 <= len(r) <= 11 and set(r) == {"KEY_VOLDOWN"}, r)
n = len(righe()); time.sleep(.6); controlla("dopo il rilascio non arriva altro", tasti(n, .1) == [], righe()[n:])

n = len(righe()); tieni(-100, 420, 600, 60, 440); r = [p for _, p in nuovi(n) if p.get("Cmd") == "Move"]
sx, sy = sum(p["Position"]["x"] for p in r), sum(p["Position"]["y"] for p in r)
controlla("puntatore: si sposta a destra e poco in giù", len(r) > 3 and 250 < sx < 480 and 10 < sy < 90, (len(r), sx, sy))
n = len(righe()); tocca(0, 420); r = [p.get("Cmd") for _, p in nuovi(n)]; controlla("tocco nella zona: clic", r == ["LeftClick"], r)

tocca(104, 100); time.sleep(.5); figura("tv_numeri")
n = len(righe()); tocca(-104, 428); tocca(0, 644); r = tasti(n); controlla("numeri: 1 e 0", r == ["KEY_1", "KEY_0"], r)
tocca(104, 100); time.sleep(.3)

n = len(righe()); tocca(104, 358); time.sleep(1.2); figura("tv_app")
controlla("chiede l'elenco delle app e risponde al ping", any("installedApp" in l for l in righe()[n:]) and any("PONG" in l for l in righe()[n:]), righe()[n:])


n = len(righe()); ok = tasto_html("YouTube"); r = [p.get("data") for _, p in nuovi(n)]
controlla("apre YouTube", ok and r == [{"action_type": "DEEP_LINK", "appId": "111299001912", "metaTag": ""}], (ok, r))
tocca(0, 634); time.sleep(1); shell("input text alba%sfucens"); time.sleep(.4); figura("tv_scrivi")
n = len(righe()); shell("input keyevent 66"); r = [p for _, p in nuovi(n) if p.get("TypeOfRemote") == "SendInputString"]
controlla("scrive sulla TV", [p["Cmd"] for p in r] == ["YWxiYSBmdWNlbnM="], r)

n = len(righe()); shell("input keyevent 3"); time.sleep(1.5)
controlla("in secondo piano lascia la TV", any("CHIUSO" in l for l in righe()[n:]), righe()[n:])
n = len(righe()); shell("am start -W -n io.github.tonyphini.mousetroller/.MainActivity")
controlla("al ritorno si ricollega col gettone, senza chiedere", aspetta(lambda: any("gettone giusto" in l for l in righe()[n:]), 8), righe()[n:])
time.sleep(1); n = len(righe()); tocca(0, 232); r = tasti(n); controlla("e comanda ancora", r == ["KEY_ENTER"], r)
e = [l for l in adb("logcat", "-d").splitlines() if "Process: io.github.tonyphini.mousetroller" in l or "chromium" in l and "Uncaught" in l or "MouseTroller:" in l and "TV:" in l]
controlla("nessun errore nel registro", not e, e[:5])
sys.exit(male)
