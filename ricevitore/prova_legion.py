#!/usr/bin/env python3
"""Prova completa su Linux senza iPhone: ricevitore vero, telefono finto, libinput che legge touchpad e telecomando virtuali.

Touchpad e telecomando vengono letti in esclusiva (--grab), quindi sul desktop non si muove niente. Serve il gruppo «input» e libinput-tools.
"""
import fcntl, glob, os, re, struct, subprocess, sys, threading, time

BIN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "target/release/mousetroller")


def find(name, limit=8):
    end = time.time() + limit
    while time.time() < end:
        for f in glob.glob("/sys/class/input/event*/device/name"):
            try:
                if open(f).read().strip() == name:
                    node = "/dev/input/" + f.split("/")[4]
                    if os.access(node, os.R_OK | os.W_OK):
                        return node
            except OSError:
                pass
        time.sleep(0.02)
    sys.exit(f"non trovo «{name}»")


def pad_reader(seen):
    fd = os.open(find("Microsoft X-Box 360 pad", 30), os.O_RDWR)
    # struct ff_effect (48 byte): vibrazione, forte 0x8000, debole 0x4000, 500 ms
    eff = bytearray(struct.pack("<HhHHHHHxxHH28x", 0x50, -1, 0, 0, 0, 500, 0, 0x8000, 0x4000))
    t = time.time()
    fcntl.ioctl(fd, 0x40304580, eff)  # EVIOCSFF
    seen.append(f"caricamento vibrazione {1000 * (time.time() - t):.1f} ms")
    os.write(fd, struct.pack("<qqHHi", 0, 0, 0x15, struct.unpack_from("<h", eff, 2)[0], 1))
    try:
        while True:
            _, _, ty, code, val = struct.unpack("<qqHHi", os.read(fd, 24))
            if ty in (1, 3):
                seen.append(f"{'tasto' if ty == 1 else 'asse'} {code:#x} = {val}")
    except OSError:
        pass


server = subprocess.Popen([BIN], stdout=subprocess.PIPE, text=True)
time.sleep(0.5)
phone = subprocess.Popen([BIN, "prova"], env={**os.environ, "MT_ATTESA": "360"}, stdout=subprocess.PIPE, text=True)
node = find("MouseTroller Touchpad")
li = subprocess.Popen(["libinput", "debug-events", "--grab", "--enable-tap", "--device", node], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
pad = []
threading.Thread(target=pad_reader, args=(pad,), daemon=True).start()
remote = {}


def remote_reader():
    # il telecomando compare solo al primo comando, dopo una pausa ferma: si cattura prima che si muova
    node = find("MouseTroller Telecomando", 60)
    remote["node"] = node
    remote["li"] = subprocess.Popen(["libinput", "debug-events", "--grab", "--device", node], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)


threading.Thread(target=remote_reader, daemon=True).start()
print(phone.communicate()[0])
time.sleep(0.3)
li.terminate()
remote.get("li") and remote["li"].terminate()
server.terminate()
lines = li.communicate()[0].splitlines()
print("--- libinput:", node)
print("\n".join(l for l in lines if "DEVICE_ADDED" in l))
last = None
for l in lines:
    kind = re.search(r"(POINTER|GESTURE)_\w+", l)
    if kind and (kind[0] != last or "BUTTON" in l):
        print(l)
    last = kind[0] if kind else last
count = {}
for l in lines:
    if k := re.search(r"(POINTER|GESTURE)_\w+", l):
        count[k[0]] = count.get(k[0], 0) + 1
print(count)
print("--- controller\n" + "\n".join(pad))
if "li" in remote:
    keys = [l for l in remote["li"].communicate()[0].splitlines() if "KEYBOARD_KEY" in l or "BUTTON" in l]
    print("--- telecomando:", remote["node"])
    print("\n".join(keys))
else:
    print("--- telecomando: NON TROVATO")
print("--- ricevitore\n" + server.communicate()[0])
