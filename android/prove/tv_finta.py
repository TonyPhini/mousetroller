#!/usr/bin/env python3
"""Una TV Samsung finta, per provare il telecomando senza TV: risponde sulle porte 8001 e 8002 e scrive a schermo i comandi che riceve.

Alla prima volta «chiede il permesso» e lo dà dopo due secondi; poi riconosce il gettone. Opzioni: --nega (rifiuta sempre).
Il certificato si rifà a ogni avvio, salvo dargli una cartella con --cartella: serve a provare il caso del certificato cambiato.
"""
import argparse, base64, hashlib, json, os, socket, ssl, struct, subprocess, tempfile, threading, time
from urllib.parse import parse_qs, urlparse

a = argparse.ArgumentParser(); a.add_argument("--nega", action="store_true"); a.add_argument("--cartella"); a = a.parse_args()
cartella = a.cartella or tempfile.mkdtemp()
CHI = {"device": {"type": "Samsung SmartTV", "id": "uuid:finta-1", "name": "[TV] Samsung finta", "modelName": "UE49FINTA", "wifiMac": "aa:bb:cc:dd:ee:ff"}}
APP = [{"appId": "111299001912", "app_type": 2, "name": "YouTube", "icon": "x" * 300}, {"appId": "org.tizen.browser", "app_type": 4, "name": "Internet", "icon": "y" * 300}]


def scrivi(*x): print(f"{time.time():.3f}", *x, flush=True)


def testa(c):
    b = b""
    while not b.endswith(b"\r\n\r\n"):
        x = c.recv(1)
        if not x: return None
        b += x
    return b.decode()


def info(c):
    with c:
        if testa(c):
            d = json.dumps(CHI).encode()
            c.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: %d\r\n\r\n" % len(d) + d)


def pezzo(tipo, d, fine=True):
    n = len(d)
    return bytes([(0x80 if fine else 0) | tipo]) + (bytes([n]) if n < 126 else b"\x7e" + struct.pack(">H", n)) + d


def esatti(c, n):
    b = b""
    while len(b) < n:
        x = c.recv(n - len(b))
        if not x: raise EOFError
        b += x
    return b


def comandi(c):
    try:
        c = tls.wrap_socket(c, server_side=True)
        t = testa(c)
        righe = dict(r.split(": ", 1) for r in t.split("\r\n")[1:] if ": " in r)
        q = parse_qs(urlparse(t.split()[1]).query)
        k = base64.b64encode(hashlib.sha1((righe["Sec-WebSocket-Key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        c.sendall(f"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {k}\r\n\r\n".encode())
        manda = lambda o: c.sendall(pezzo(1, json.dumps(o).encode()))
        noto = q.get("token") == ["12345678"]
        scrivi("COLLEGA", base64.b64decode(q["name"][0]).decode(), "gettone giusto" if noto else "senza gettone")
        if a.nega:
            time.sleep(1); return manda({"event": "ms.channel.unauthorized"})
        if not noto: time.sleep(3)
        manda({"event": "ms.channel.connect", "data": {"id": "1", "token": "12345678"}})
        while True:
            x, l = esatti(c, 2); n = l & 127
            if n == 126: n = struct.unpack(">H", esatti(c, 2))[0]
            m = esatti(c, 4) if l & 128 else None
            d = esatti(c, n)
            if m is None: scrivi("ERRORE messaggio senza maschera"); return
            if x & 15 == 8: return
            o = json.loads(bytes(b ^ m[i & 3] for i, b in enumerate(d)))
            p = o["params"]
            scrivi("COMANDO", json.dumps(p, ensure_ascii=False))
            if p.get("event") == "ed.installedApp.get":     # in due pezzi, con un ping in mezzo: anche questo è permesso dal protocollo
                r = json.dumps({"event": "ed.installedApp.get", "data": {"data": APP}}).encode()
                c.sendall(pezzo(1, r[:200], False)); c.sendall(pezzo(9, b"ci sei")); c.sendall(pezzo(0, r[200:]))
                if esatti(c, 2)[0] & 15 == 10: esatti(c, 4 + 6); scrivi("PONG")
    except (EOFError, OSError, KeyError) as e:
        scrivi("CHIUSO", type(e).__name__)
    finally:
        c.close()


chiave, cert = os.path.join(cartella, "k.pem"), os.path.join(cartella, "c.pem")
if not os.path.exists(cert):
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", chiave, "-out", cert, "-days", "3650", "-subj", "/CN=SmartViewSDK"], check=True, capture_output=True)
tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); tls.load_cert_chain(cert, chiave)


def porta(n, cosa):
    s = socket.create_server(("0.0.0.0", n))
    while True: threading.Thread(target=cosa, args=(s.accept()[0],), daemon=True).start()


threading.Thread(target=porta, args=(8001, info), daemon=True).start()
scrivi("TV finta accesa")
porta(8002, comandi)
