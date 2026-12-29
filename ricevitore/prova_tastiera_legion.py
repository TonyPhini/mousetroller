#!/usr/bin/env python3
"""La tastiera su Linux, senza telefono: un telefono finto scrive tutti i caratteri e libxkbcommon, la libreria che usa anche il desktop, dice che cosa ne esce.

La tastiera virtuale viene catturata (EVIOCGRAB) prima che scriva: sul desktop non arriva niente. Se la cattura non riesce non si scrive.
Usa una porta e una chiave sue: il mousetroller acceso non c'entra. Serve il gruppo «input».
"""
import ctypes, fcntl, glob, os, re, struct, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
BIN = os.path.join(HERE, "target/release/mousetroller")
NAME = "MouseTroller Tastiera"
TEXT = "abcxyzABCXYZ0123456789\\|!\"£$%&/()='?ì^èé+*òç@à°#ù§<>,;.:-_{[]}`~€ÈÀÒÙÌ fine"


def nodes():
    out = set()
    for f in glob.glob("/sys/class/input/event*/device/name"):
        try:
            if open(f).read().strip() == NAME:
                out.add("/dev/input/" + f.split("/")[4])
        except OSError:
            pass
    return out


def keymap():
    """La disposizione di adesso: il file di COSMIC, altrimenti /etc/default/keyboard."""
    for path, rx in ((os.path.expanduser("~/.config/cosmic/com.system76.CosmicComp/v1/xkb_config"), r'layout:\s*"([^"]+)"'), ("/etc/default/keyboard", r'XKBLAYOUT="?([\w,]+)')):
        try:
            if m := re.search(rx, open(path).read()):
                return m[1]
        except OSError:
            pass
    return "us"


class Names(ctypes.Structure):
    _fields_ = [(n, ctypes.c_char_p) for n in ("rules", "model", "layout", "variant", "options")]


x = ctypes.CDLL("libxkbcommon.so.0")
for f in ("xkb_context_new", "xkb_keymap_new_from_names", "xkb_state_new"):
    getattr(x, f).restype = ctypes.c_void_p
x.xkb_keymap_new_from_names.argtypes = [ctypes.c_void_p, ctypes.POINTER(Names), ctypes.c_int]
x.xkb_state_new.argtypes = [ctypes.c_void_p]
x.xkb_state_update_key.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int]
x.xkb_state_key_get_utf8.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_char_p, ctypes.c_size_t]
layout = keymap()
state = x.xkb_state_new(x.xkb_keymap_new_from_names(x.xkb_context_new(0), ctypes.byref(Names(b"evdev", b"pc105", layout.encode(), b"", b"lv3:ralt_switch")), 0))

env = {**os.environ, "MT_PORTA": "47839", "XDG_CONFIG_HOME": tempfile.mkdtemp(prefix="mt-"), "MT_TESTO": TEXT}
before = nodes()
server = subprocess.Popen([BIN], env=env, stdout=subprocess.DEVNULL)
time.sleep(0.5)
phone = subprocess.Popen([BIN, "prova"], env=env, stdout=subprocess.DEVNULL)
fd = None
try:
    end = time.time() + 1.4  # il telefono finto aspetta 2 s prima di scrivere
    while fd is None and time.time() < end:
        for n in nodes() - before:
            try:
                fd = os.open(n, os.O_RDWR | os.O_NONBLOCK)
                fcntl.ioctl(fd, 0x40044590, 1)  # EVIOCGRAB
            except OSError:
                fd = None
        time.sleep(0.01)
    if fd is None:
        phone.kill()
        sys.exit("tastiera virtuale non catturata: non scrivo niente")
    out, held, quiet = "", set(), time.time() + 6
    while time.time() < quiet:
        try:
            data = os.read(fd, 24 * 64)
        except BlockingIOError:
            if phone.poll() is not None:
                quiet = min(quiet, time.time() + 0.2)
            time.sleep(0.005)
            continue
        except OSError:
            break
        for i in range(0, len(data), 24):
            _, _, ty, code, val = struct.unpack("<qqHHi", data[i:i + 24])
            if ty != 1:
                continue
            if val:
                b = ctypes.create_string_buffer(16)
                x.xkb_state_key_get_utf8(state, code + 8, b, 16)
                out += b.value.decode()
                held.add(code)
            else:
                held.discard(code)
            x.xkb_state_update_key(state, code + 8, 1 if val else 0)
finally:
    phone.kill()
    server.terminate()
print(f"disposizione: {layout}\nmandato: {TEXT}\nuscito:  {out}")
print("UGUALE" if out == TEXT and not held else f"DIVERSO, tasti rimasti giù: {held}")
sys.exit(out != TEXT or bool(held))
