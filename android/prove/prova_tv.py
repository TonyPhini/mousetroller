#!/usr/bin/env python3
"""Prova intera del telecomando TV: app nell'emulatore, tocchi veri, e la TV finta (tv_finta.py) che scrive quello che riceve.

Uso: prova_tv.py <registro della tv finta> <cartella delle figure>. L'app dev'essere già installata, dati azzerati.
"""
from emulatore import *
registro = sys.argv[1]
def righe(): return open(registro).read().splitlines()


def nuovi(da, s=.5):
    time.sleep(s)
    r = []
    for l in righe()[da:]:
        if " COMANDO " in l:
            p = json.loads(l.split(" COMANDO ")[1]); r.append((float(l.split()[0]), p))
    return r
def tasti(da, s=.5): return [p.get("DataOfCmd") for _, p in nuovi(da, s) if p.get("TypeOfRemote") == "SendRemoteKey"]


shell("settings put secure immersive_mode_confirmations confirmed")   # l'avviso di Android copre la parte alta
dimentica_abbinamenti()
shell(f"pm grant {APP} android.permission.BLUETOOTH_CONNECT")   # il telecomando parte dal Bluetooth: qui si passa al Wi-Fi
n0 = len(righe())
shell("am start -W -n io.github.tonyphini.mousetroller/.MainActivity")
time.sleep(2); in_piedi()
controlla("finché si usa la tastiera non disturba la TV", len(righe()) == n0, righe()[n0:])
controlla("dal menu si va alla TV, e si sceglie il Wi-Fi", tasto_html("Chiudi") and apri_menu() and tasto_html("TV") and tasto_html("Samsung: usa il Wi-Fi"))
controlla("trova la TV e bussa", aspetta(lambda: any("COLLEGA MouseTroller senza gettone" in l for l in righe()[n0:]), 25), righe()[n0:])
time.sleep(1.8); figura("tv_permesso"); time.sleep(2); figura("tv_collegata")

TASTI = {"ok": "ENTER", "back": "RETURN", "red": "RED", "blue": "CYAN", "rew": "REWIND", "dash": "PLUS100", **{f"n{i}": str(i) for i in range(10)}}
tutti, numeri, _ = tasti_tv()
def prova_tasti(nome, quali):
    n = len(righe()); tocca_molti(quali); r = tasti(n); voluti = ["KEY_" + TASTI.get(a, a.upper()) for a, *_ in quali]
    controlla(f"{nome}: {len(quali)} tasti", r == voluti, f"\n  arrivati {r}\n  voluti   {voluti}")
prova_tasti("telecomando", tutti)
n = len(righe()); tocca(60, 262); r = tasti(n); controlla("in diagonale una freccia sola", r == ["KEY_RIGHT"], r)

n = len(righe()); tieni(-104, 634, 1500); r = tasti(n)
controlla("volume giù tenuto: si ripete e si ferma", 5 <= len(r) <= 11 and set(r) == {"KEY_VOLDOWN"}, r)
n = len(righe()); time.sleep(.6); controlla("dopo il rilascio non arriva altro", tasti(n, .1) == [], righe()[n:])

n = len(righe()); tieni(-100, 420, 600, 60, 440); r = [p for _, p in nuovi(n) if p.get("Cmd") == "Move"]
sx, sy = sum(p["Position"]["x"] for p in r), sum(p["Position"]["y"] for p in r)
controlla("puntatore: si sposta a destra e poco in giù", len(r) > 3 and 250 < sx < 480 and 10 < sy < 90, (len(r), sx, sy))
n = len(righe()); tocca(0, 420); r = [p.get("Cmd") for _, p in nuovi(n)]; controlla("tocco nella zona: clic", r == ["LeftClick"], r)

tocca(104, 100); time.sleep(.5); figura("tv_numeri")
prova_tasti("numeri", numeri)
tocca(104, 100); time.sleep(.3)

n = len(righe()); tocca(104, 358); time.sleep(1.2); figura("tv_app")
controlla("chiede l'elenco delle app e risponde al ping", any("installedApp" in l for l in righe()[n:]) and any("PONG" in l for l in righe()[n:]), righe()[n:])


n = len(righe()); ok = tasto_html("YouTube"); r = [p.get("data") for _, p in nuovi(n)]
controlla("apre YouTube", ok and r == [{"action_type": "DEEP_LINK", "appId": "111299001912", "metaTag": ""}], (ok, r))
tocca(0, 634); time.sleep(1); shell("input text alba%sfucens"); time.sleep(.4); figura("tv_scrivi")
ime = shell("dumpsys input_method"); controlla("la tastiera del tablet non impara quello che si scrive", "NO_PERSONALIZED_LEARNING" in ime or any(int(x, 16) & 0x1000000 for x in re.findall(r"imeOptions=0x([0-9a-f]+)", ime)), re.findall(r"imeOptions=\S+", ime))
n = len(righe()); shell("input keyevent 66"); r = [p for _, p in nuovi(n) if p.get("TypeOfRemote") == "SendInputString"]
controlla("scrive sulla TV", [p["Cmd"] for p in r] == ["YWxiYSBmdWNlbnM="], r)

n = len(righe()); shell("input keyevent 3"); time.sleep(1.5)
controlla("in secondo piano lascia la TV", any("CHIUSO" in l for l in righe()[n:]), righe()[n:])
n = len(righe()); shell("am start -W -n io.github.tonyphini.mousetroller/.MainActivity")
controlla("al ritorno si ricollega col gettone, senza chiedere", aspetta(lambda: any("gettone giusto" in l for l in righe()[n:]), 8), righe()[n:])
time.sleep(1); n = len(righe()); tocca(0, 232); r = tasti(n); controlla("e comanda ancora", r == ["KEY_ENTER"], r)
e = [l for l in adb("logcat", "-d").splitlines() if "Process: io.github.tonyphini.mousetroller" in l or "chromium" in l and "Uncaught" in l or "MouseTroller:" in l and "TV:" in l]
controlla("nessun errore nel registro", not e, e[:5])
sys.exit(len(male))
