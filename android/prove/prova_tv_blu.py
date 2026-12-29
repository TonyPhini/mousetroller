#!/usr/bin/env python3
"""Prova intera del telecomando via Bluetooth: app nell'emulatore, tocchi veri su tutti i tasti, e una TV finta (tv_finta_blu.py) che si abbina
come una TV vera e scrive quello che riceve. Il Bluetooth è quello simulato di Android Studio.

Uso: prova_tv_blu.py <python con bumble> <cartella delle figure>. L'app di prova dev'essere installata.
"""
import os, tempfile
from emulatore import *


class Finta:
    def __init__(self, *cosa):
        self.registro = tempfile.NamedTemporaryFile("w+", delete=False)
        self.p = subprocess.Popen([sys.argv[1], "-u", f"{QUI}/tv_finta_blu.py", *cosa], stdin=subprocess.PIPE, stdout=self.registro, stderr=self.registro, text=True,
                                  env={**os.environ, "CHIAVI": self.registro.name + ".chiavi"})
        if not aspetta(lambda: self.dice("ACCESA"), 20): sys.exit("la TV finta non parte: " + self.testo())
    def testo(self): return open(self.registro.name).read()
    def righe(self): return self.testo().splitlines()
    def dice(self, x, da=0): return any(l.startswith(x) for l in self.righe()[da:])
    def ordina(self, x): self.p.stdin.write(x + "\n"); self.p.stdin.flush()
    def tasti(self, da, s=.4):
        """k = tasto di tastiera, w = tasto Windows, S = con Maiusc, c = codice multimediale. Dopo ogni tasto ci deve essere il rilascio."""
        time.sleep(s); r, giu = [], False
        for l in self.righe()[da:]:
            if not l.startswith("TASTO"): continue
            _, tipo, x = l.split(); b = bytes.fromhex(x)
            if not any(b): r += [] if giu else ["RILASCIO DOPPIO"]; giu = False; continue
            if giu: r.append("SENZA RILASCIO")
            giu = True
            r.append(f"c{b[0] | b[1] << 8:02x}" if tipo == "2" else "w" if b[0] == 8 else ("S" if b[0] == 2 else "") + f"k{b[2]:02x}")
        return r + (["RESTA PREMUTO"] if giu else [])


base = {"up": "k52", "down": "k51", "left": "k50", "right": "k4f", "ok": "k28", "dash": "k2d", "n0": "k27", **{f"n{i}": f"k{0x1d + i:02x}" for i in range(1, 10)}}
media = {"power": "c30", "play": "cb0", "pause": "cb1", "ff": "cb3", "rew": "cb4", "info": "c60", "prech": "c83"}
google = {**base, **media, "back": "c224", "home": "c223", "exit": "c46", "menu": "c40", "source": "c89", "guide": "c8d", "red": "c69", "green": "c6a", "yellow": "c6c", "blue": "c6b",
          "mute": "ce2", "volup": "ce9", "voldown": "cea", "chup": "c9c", "chdown": "c9d"}
ATTESI = {
    "Samsung": {**base, **media, "back": "k29", "exit": "c94", "menu": "w", "red": "k3a", "green": "k3b", "yellow": "k3c", "blue": "k3d", "home": "k3e", "source": "k3f", "guide": "k40",
                "mute": "k41", "voldown": "k42", "volup": "k43", "chdown": "k44", "chup": "k45"},
    "Google TV · Android TV": google, "Fire TV": google, "Un’altra": google,
    "LG": {**base, "power": "k66", "back": "k29", "home": "w", "pause": "k48", "mute": "k7f", "volup": "k80", "voldown": "k81", "chup": "k4b", "chdown": "k4e"},
    "Apple TV": {**google, "back": "c46", "home": "c40", "exit": "c40"},
}


def prova_tasti(marca, quali, nome):
    n = len(tv.righe()); tocca_molti(quali); r = tv.tasti(n)
    voluti = [ATTESI[marca][a] for a, *_ in quali if a in ATTESI[marca]]
    controlla(f"{marca}, {nome}: {len(quali)} tasti toccati, {len(voluti)} arrivati giusti", r == voluti, [(q[0], v) for q, v in zip(quali, voluti)] and f"\n  arrivati {r}\n  voluti   {voluti}")
tutti, numeri, _ = tasti_tv()
def dal_menu(testo): return apri_menu() and tasto_html(testo)
def scritte(): shell("uiautomator dump /sdcard/u.xml"); return shell("cat /sdcard/u.xml")


shell("settings put secure immersive_mode_confirmations confirmed")
shell(f"pm clear {APP}"); shell(f"pm grant {APP} android.permission.BLUETOOTH_CONNECT"); shell(f"pm revoke {APP} android.permission.BLUETOOTH_ADVERTISE")
dimentica_abbinamenti()
adb("logcat", "-c")
tablet = shell("settings get secure bluetooth_name").strip()
if tablet in ("", "null"): tablet = shell("getprop bluetooth.device.default_name").strip() or shell("getprop ro.product.model").strip()
tv = Finta(tablet)
try:
    shell(f"am start -W -n {APP}/.MainActivity"); time.sleep(1.5); in_piedi()
    controlla("dal menu si va alla TV, e spiega come abbinarla", tasto_html("Chiudi") and dal_menu("TV") and aspetta(lambda: "Si fa una volta sola e non serve il Wi-Fi" in scritte(), 8))
    controlla("chiede la marca", tasto_html("Abbina una TV") and tasto_html("Samsung"))
    consenti = tasto_html("Allow")
    if "Nearby" in scritte() or "nearby" in scritte(): consenti = tasto_html("Allow")
    controlla("Android chiede di farsi trovare", consenti); time.sleep(1); figura("tvb_istruzioni")
    tv.ordina("cerca")
    abbina = aspetta(lambda: "Pair with" in scritte(), 20) and tasto_html("Pair")
    controlla("la TV trova il tablet, si abbina e vede una tastiera", abbina and aspetta(lambda: tv.dice("TASTIERA PRONTA"), 10), tv.testo())
    time.sleep(1); figura("tvb_collegata")
    s = scritte(); controlla("la finestra si chiude da sola", "Adesso sulla TV" not in s)

    prova_tasti("Samsung", tutti, "telecomando"); tocca(104, 100); time.sleep(.3); prova_tasti("Samsung", numeri, "numeri"); figura("tvb_numeri"); tocca(104, 100); time.sleep(.3)
    n = len(tv.righe()); tieni(-104, 574, 1500); r = tv.tasti(n)
    controlla("volume su tenuto: si ripete e si ferma", 5 <= len(r) <= 11 and set(r) == {"k43"}, r)
    n = len(tv.righe()); controlla("dopo il rilascio non arriva altro", tv.tasti(n, .6) == [])
    z = tasti_tv()[2]
    for nome, dx, dy, k in [("a destra", 200, 0, "k4f"), ("a sinistra", -200, 0, "k50"), ("in su", 0, -100, "k52"), ("in giù", 0, 100, "k51")]:
        n = len(tv.righe()); tieni(z["x"] - dx / 2, z["y"] - dy / 2 + 10, 350, z["x"] + dx / 2, z["y"] + dy / 2 + 10); r = tv.tasti(n)
        controlla(f"striscia {nome}: frecce", 1 <= len(r) <= 5 and set(r) == {k}, r)
    n = len(tv.righe()); tocca(z["x"], z["y"]); r = tv.tasti(n); controlla("tocco nella zona: OK", r == ["k28"], r)

    tocca(0, 634); time.sleep(.8); shell("input text 'Alba%sFucens1@a.it'"); time.sleep(.3); figura("tvb_scrivi"); n = len(tv.righe()); shell("input keyevent 66"); r = tv.tasti(n, 1.5)
    voluto = ["Sk04", "k0f", "k05", "k04", "k2c", "Sk09", "k18", "k06", "k08", "k11", "k16", "k1e", "Sk1f", "k04", "k37", "k0c", "k17"]
    controlla("scrive sulla TV «Alba Fucens1@a.it»", r == voluto, r)
    tocca(104, 358); time.sleep(.5); controlla("elenco delle app: spiega che cosa fare", "Premi HOME" in scritte()); tasto_html("Chiudi")

    for marca in ["Google TV · Android TV", "LG", "Apple TV"]:
        controlla(f"cambia tipo: {marca}", dal_menu("Che TV è?") and tasto_html(marca)); time.sleep(.3)
        prova_tasti(marca, tutti, "telecomando"); tocca(104, 100); time.sleep(.3); prova_tasti(marca, numeri, "numeri"); tocca(104, 100); time.sleep(.3)
    n = len(tv.righe()); r = dal_menu("Che TV è?") and tasto_html("LG"); tocca(-104, 100); r = tv.tasti(n); figura("tvb_lg"); controlla("LG: ACCESO", r == ["k66"], r)

    n = len(tv.righe()); tv.ordina("via"); time.sleep(12); figura("tvb_spenta"); tocca(0, 232); time.sleep(.5); s = scritte()
    controlla("TV spenta: un tasto lo spiega", "Nessuna delle TV abbinate risponde" in s, re.findall(r'text="([^"]+)"', s)); tasto_html("Chiudi")
    n = len(tv.righe()); tv.ordina("torna"); controlla("TV riaccesa: si ricollega da solo", aspetta(lambda: tv.dice("COLLEGATO", n), 20), tv.righe()[n:]); time.sleep(1.5)
    n = len(tv.righe()); tocca(0, 232); r = tv.tasti(n); controlla("e i tasti premuti da spenta non arrivano dopo", r == ["k28"], r)

    n = len(tv.righe()); shell("input keyevent 3"); controlla("in secondo piano lascia la TV", aspetta(lambda: tv.dice("SCOLLEGATO", n), 8), tv.righe()[n:])
    n = len(tv.righe()); shell(f"am start -W -n {APP}/.MainActivity"); controlla("al ritorno si ricollega", aspetta(lambda: tv.dice("COLLEGATO", n), 20), tv.righe()[n:])
    time.sleep(1); n = len(tv.righe()); shell(f"am force-stop {APP}"); shell(f"am start -W -n {APP}/.MainActivity")
    controlla("app chiusa e riaperta: si ricorda della TV", aspetta(lambda: tv.dice("COLLEGATO", n), 25), tv.righe()[n:]); time.sleep(1.5)
    n = len(tv.righe()); tocca(-104, 574); r = tv.tasti(n); controlla("e della marca", r == ["k80"], r)

    # un computer abbinato non deve mai ricevere i tasti della TV
    tv.ordina("via"); time.sleep(1)
    pc = Finta(tablet, "Portatile", "1C010C", "F0:F0:F0:00:00:0C")
    try:
        shell("am start -a android.bluetooth.adapter.action.REQUEST_DISCOVERABLE --ei android.bluetooth.adapter.extra.DISCOVERABLE_DURATION 60"); tasto_html("Allow"); time.sleep(1)
        pc.ordina("cerca"); aspetta(lambda: "Pair with" in scritte(), 20) and tasto_html("Pair")
        controlla("un computer che si collega come fosse una TV viene mandato via", aspetta(lambda: pc.dice("COLLEGATO"), 15) and aspetta(lambda: pc.dice("SCOLLEGATO"), 15), pc.testo())
        tocca(-104, 574); r = pc.tasti(0); controlla("e non riceve niente", r == [], r)
    finally: pc.p.kill()
    e = [l for l in adb("logcat", "-d").splitlines() if f"Process: {APP}" in l or "chromium" in l and "Uncaught" in l]
    controlla("nessun errore nel registro", not e, e[:5])
finally: tv.p.kill()
print("tutte superate" if not male else f"{len(male)} fallite")
sys.exit(len(male))
