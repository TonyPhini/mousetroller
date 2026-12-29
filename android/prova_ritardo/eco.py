#!/usr/bin/env python3
"""Prova del ritardo fra Android e un computer Linux: rimanda indietro i messaggi, via Bluetooth e via Wi-Fi.

Si accende sul computer solo durante la prova (servono BlueZ, python3-dbus e python3-gi). Non muove il puntatore e non scrive tasti.
Messaggi: due byte di lunghezza, poi un byte di tipo e il contenuto.
  B  benvenuto (dal computer, solo via Bluetooth): indirizzi, porta e gettone per la prova via Wi-Fi
  T  gettone (primo messaggio via Wi-Fi: senza quello giusto si chiude)
  P  torna indietro uguale
  K  tiene sveglio il collegamento, nessuna risposta
  R  risultati della prova, da salvare
"""
import json, os, secrets, socket, struct, subprocess, sys, threading, time
from pathlib import Path

UUID = "6d6f7573-6574-726f-6c6c-657200000001"   # «mousetroller» in esadecimale, più il numero della versione
PORTA = 47822
GETTONE = os.environ.get("MT_GETTONE") or secrets.token_hex(16)
CARTELLA = Path(__file__).resolve().parent / "risultati"


def scrivi(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def indirizzi():
    schede = json.loads(subprocess.run(["ip", "-j", "-4", "addr"], capture_output=True, text=True).stdout or "[]")
    salta = ("lo", "docker", "br-", "veth", "virbr", "tailscale")
    return [a["local"] for s in schede if not s["ifname"].startswith(salta) for a in s["addr_info"]]


class Canale:
    """Un collegamento, Bluetooth o Wi-Fi: per il sistema sono tutti e due descrittori da leggere e scrivere."""

    def __init__(self, fd, nome):
        self.fd, self.nome = fd, nome
        os.set_blocking(fd, True)

    def esatti(self, n):
        b = b""
        while len(b) < n:
            p = os.read(self.fd, n - len(b))
            if not p:
                raise EOFError
            b += p
        return b

    def leggi(self):
        return self.esatti(struct.unpack(">H", self.esatti(2))[0])

    def manda(self, m):
        b = struct.pack(">H", len(m)) + m
        while b:
            b = b[os.write(self.fd, b):]

    def servi(self, gettone=None):
        tornati = 0
        try:
            if gettone is None:
                self.manda(b"B" + json.dumps({"indirizzi": indirizzi(), "porta": PORTA, "gettone": GETTONE}).encode())
            elif not secrets.compare_digest(self.leggi(), b"T" + gettone.encode()):
                scrivi(self.nome, "gettone sbagliato: chiuso")
                return
            scrivi(self.nome, "collegato")
            while True:
                m = self.leggi()
                if m[:1] == b"P":
                    self.manda(m)
                    tornati += 1
                elif m[:1] == b"R":
                    dati = json.loads(m[1:])
                    CARTELLA.mkdir(exist_ok=True)
                    f = CARTELLA / time.strftime("ritardo_%Y-%m-%d_%H%M%S.json")
                    f.write_text(json.dumps(dati, ensure_ascii=False, indent=1))
                    scrivi("risultati in", f)
                    self.manda(b"R")
        except (EOFError, OSError) as e:
            scrivi(self.nome, "chiuso dopo", tornati, "messaggi", "" if isinstance(e, EOFError) else e)
        finally:
            os.close(self.fd)


def wifi():
    s = socket.create_server(("0.0.0.0", PORTA))
    while True:
        c, da = s.accept()
        c.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        threading.Thread(target=Canale(c.detach(), f"Wi-Fi {da[0]}").servi, args=(GETTONE,), daemon=True).start()


def bluetooth():
    import dbus, dbus.service
    from dbus.mainloop.glib import DBusGMainLoop
    from gi.repository import GLib
    DBusGMainLoop(set_as_default=True)
    bus = dbus.SystemBus()

    class Profilo(dbus.service.Object):
        @dbus.service.method("org.bluez.Profile1", in_signature="oha{sv}", out_signature="")
        def NewConnection(self, chi, fd, _):
            threading.Thread(target=Canale(fd.take(), "Bluetooth " + chi.split("dev_")[-1].replace("_", ":")).servi, daemon=True).start()

        @dbus.service.method("org.bluez.Profile1", in_signature="o", out_signature="")
        def RequestDisconnection(self, chi):
            pass

        @dbus.service.method("org.bluez.Profile1", in_signature="", out_signature="")
        def Release(self):
            pass

    Profilo(bus, "/mousetroller/prova")
    # solo dispositivi già abbinati: il collegamento è cifrato dal Bluetooth stesso
    dbus.Interface(bus.get_object("org.bluez", "/org/bluez"), "org.bluez.ProfileManager1").RegisterProfile(
        "/mousetroller/prova", UUID,
        {"Name": "MouseTroller prova", "Role": "server", "Channel": dbus.UInt16(22),
         "RequireAuthentication": True, "RequireAuthorization": False})
    scrivi("Bluetooth pronto, servizio", UUID)
    GLib.MainLoop().run()


if __name__ == "__main__":
    threading.Thread(target=wifi, daemon=True).start()
    scrivi("Wi-Fi pronto su", indirizzi() if sys.platform == "linux" else "questo computer", "porta", PORTA)
    if "--solo-wifi" in sys.argv:       # per le prove senza Bluetooth
        threading.Event().wait()
    bluetooth()
