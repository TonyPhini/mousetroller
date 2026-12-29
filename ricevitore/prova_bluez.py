#!/usr/bin/env python3
"""La consegna del canale Bluetooth su Linux, senza un tablet: un BlueZ finto su un bus separato riceve la registrazione e passa al programma un canale.

Uso: dbus-run-session -- python3 prova_bluez.py     Il Bluetooth vero e il mousetroller acceso non c'entrano: porta e chiave sono sue.
"""
import hashlib, hmac, json, os, socket, struct, subprocess, sys, tempfile, threading, time
from base64 import urlsafe_b64decode
from gi.repository import Gio, GLib
QUI = os.path.dirname(os.path.abspath(__file__)); male = 0
XML = """<node><interface name="org.bluez.ProfileManager1"><method name="RegisterProfile"><arg type="o" direction="in"/><arg type="s" direction="in"/><arg type="a{sv}" direction="in"/></method></interface><interface name="org.bluez.Adapter1"><property name="Discovering" type="b" access="read"/></interface></node>"""
arrivata = threading.Event(); dati = {}


def controlla(nome, ok, extra=""):
    global male; print("ok " if ok else "NO ", nome, "" if ok else extra, flush=True); male += not ok
def registra(c, chi, percorso, i, metodo, p, invito):
    dati.update(chi=chi, percorso=p[0], servizio=p[1], opzioni=p[2]); invito.return_value(None); arrivata.set()
def mac(k, b, info=b"mousetroller hello"):
    prk = hmac.digest(bytes(32), k, "sha256"); chiave = hmac.digest(prk, info + b"\1", "sha256")
    return hmac.digest(chiave, b, "sha256")[:16]
def leggi(s):
    n = struct.unpack(">H", s.recv(2, socket.MSG_WAITALL))[0]; return s.recv(n, socket.MSG_WAITALL)
def manda(s, b): s.sendall(struct.pack(">H", len(b)) + b)


bus = Gio.bus_get_sync(Gio.BusType.SESSION)
bus.register_object("/org/bluez", Gio.DBusNodeInfo.new_for_xml(XML).interfaces[0], registra, None, None)
cerca = [False]
bus.register_object("/org/bluez/hci0", Gio.DBusNodeInfo.new_for_xml(XML).interfaces[1], None, lambda *x: GLib.Variant("b", cerca[0]), None)
Gio.bus_own_name_on_connection(bus, "org.bluez", Gio.BusNameOwnerFlags.NONE, None, None)
giro = GLib.MainLoop(); threading.Thread(target=giro.run, daemon=True).start(); time.sleep(.3)
f = tempfile.NamedTemporaryFile("w+")
p = subprocess.Popen([os.environ.get("MT_BIN", f"{QUI}/target/release/mousetroller"), "--servizio"], stdout=f, stderr=f,
                     env={**os.environ, "DBUS_SYSTEM_BUS_ADDRESS": os.environ["DBUS_SESSION_BUS_ADDRESS"], "XDG_CONFIG_HOME": tempfile.mkdtemp(), "MT_PORTA": "47898", "MT_NOME": "Prova"})
try:
    controlla("si registra", arrivata.wait(8), open(f.name).read())
    controlla("chiede un canale cifrato e abbinato", dati["servizio"].endswith("0002") and dati["opzioni"].get("RequireAuthentication") is True, dati)
    for giro_n in (1, 2):
        mio, suo = socket.socketpair(); mio.settimeout(4)
        suo.setblocking(False)   # BlueZ lo consegna così
        l = Gio.UnixFDList(); l.append(suo.fileno())
        bus.call_with_unix_fd_list_sync(dati["chi"], dati["percorso"], "org.bluez.Profile1", "NewConnection", GLib.Variant("(oha{sv})", ("/org/bluez/hci0/dev_00", 0, {})), None, 0, 4000, l, None)
        suo.close()
        m = leggi(mio); pc = json.loads(m[1:])["computer"][0]
        controlla(f"collegamento {giro_n}: manda la scheda", m[:1] == b"C" and pc["nome"] == "Prova" and pc["sistema"] == "linux", m[:80])
        k = urlsafe_b64decode(pc["chiave"] + "="); ciao = bytes([1, 1]) + os.urandom(16)
        time.sleep(.3); manda(mio, ciao + mac(k, ciao))
        r = leggi(mio); controlla(f"collegamento {giro_n}: risponde al saluto", r[:2] == b"\1\2" and r[2:18] == ciao[2:] and r[-16:] == mac(k, r[:-16]), r)
        if giro_n == 1: mio.close(); time.sleep(.2)
    manda(mio, b""); mio.sendall(b"\xff\xff"); time.sleep(.2)
    controlla("un messaggio impossibile chiude il canale", mio.recv(10) == b"")
    cerca[0] = True; time.sleep(2.5); controlla("si accorge che il computer cerca dispositivi", "cerca dispositivi" in open(f.name).read(), open(f.name).read())
    cerca[0] = False; time.sleep(2.5); controlla("e quando smette", "ricerca di dispositivi finita" in open(f.name).read())
    controlla("e il programma resta acceso", p.poll() is None)
finally:
    p.terminate()
sys.exit(male)
