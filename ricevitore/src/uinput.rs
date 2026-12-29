//! Dispositivi virtuali del kernel Linux: touchpad multitouch, controller Xbox 360 con vibrazione, mouse con i tasti del telecomando.

use crate::events::*;
use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::mem::{size_of, zeroed};
use std::os::fd::{AsRawFd, RawFd};
use std::os::unix::fs::OpenOptionsExt;
use std::time::{Duration, Instant};

const EV_FF: u16 = 0x15;
const EV_UINPUT: u16 = 0x0101;
const FF_RUMBLE: u16 = 0x50;
const FF_GAIN: u16 = 0x60;

const fn ioc(dir: u64, nr: u64, size: usize) -> u64 {
    dir << 30 | (size as u64) << 16 | (b'U' as u64) << 8 | nr
}
const DEV_CREATE: u64 = ioc(0, 1, 0);
const DEV_DESTROY: u64 = ioc(0, 2, 0);
const DEV_SETUP: u64 = ioc(1, 3, size_of::<libc::uinput_setup>());
const ABS_SETUP: u64 = ioc(1, 4, size_of::<libc::uinput_abs_setup>());
const SET_EVBIT: u64 = ioc(1, 100, 4);
const SET_KEYBIT: u64 = ioc(1, 101, 4);
const SET_RELBIT: u64 = ioc(1, 102, 4);
const SET_FFBIT: u64 = ioc(1, 107, 4);
const SET_PROPBIT: u64 = ioc(1, 110, 4);
const BEGIN_UPLOAD: u64 = ioc(3, 200, size_of::<libc::uinput_ff_upload>());
const END_UPLOAD: u64 = ioc(1, 201, size_of::<libc::uinput_ff_upload>());
const BEGIN_ERASE: u64 = ioc(3, 202, size_of::<libc::uinput_ff_erase>());
const END_ERASE: u64 = ioc(1, 203, size_of::<libc::uinput_ff_erase>());

struct Axis {
    code: u16,
    min: i32,
    max: i32,
    fuzz: i32,
    flat: i32,
    /// unità per millimetro: è quello che fa capire a libinput quanto è grande il touchpad
    resolution: i32,
}

struct Device(File);

impl Device {
    fn new(name: &str, id: (u16, u16, u16, u16), keys: &[u16], axes: &[Axis], props: &[u16], ff: &[u16]) -> io::Result<Self> {
        let file = OpenOptions::new().read(true).write(true).custom_flags(libc::O_NONBLOCK).open("/dev/uinput")?;
        let d = Device(file);
        d.int(SET_EVBIT, EV_KEY)?;
        if axes.is_empty() {
            d.int(SET_EVBIT, EV_REL)?;
            d.int(SET_RELBIT, 0)?;
            d.int(SET_RELBIT, 1)?;
        } else {
            d.int(SET_EVBIT, EV_ABS)?;
        }
        for k in keys {
            d.int(SET_KEYBIT, *k)?;
        }
        for p in props {
            d.int(SET_PROPBIT, *p)?;
        }
        if !ff.is_empty() {
            d.int(SET_EVBIT, EV_FF)?;
            for f in ff {
                d.int(SET_FFBIT, *f)?;
            }
        }
        for a in axes {
            let mut s: libc::uinput_abs_setup = unsafe { zeroed() };
            s.code = a.code;
            s.absinfo.minimum = a.min;
            s.absinfo.maximum = a.max;
            s.absinfo.fuzz = a.fuzz;
            s.absinfo.flat = a.flat;
            s.absinfo.resolution = a.resolution;
            d.ptr(ABS_SETUP, &mut s)?;
        }
        let mut s: libc::uinput_setup = unsafe { zeroed() };
        (s.id.bustype, s.id.vendor, s.id.product, s.id.version) = id;
        for (to, from) in s.name.iter_mut().take(79).zip(name.bytes()) {
            *to = from as libc::c_char;
        }
        s.ff_effects_max = if ff.is_empty() { 0 } else { 16 };
        d.ptr(DEV_SETUP, &mut s)?;
        d.int(DEV_CREATE, 0)?;
        Ok(d)
    }

    fn int(&self, req: u64, v: u16) -> io::Result<()> {
        check(unsafe { libc::ioctl(self.0.as_raw_fd(), req as _, v as libc::c_int) })
    }

    fn ptr<T>(&self, req: u64, v: &mut T) -> io::Result<()> {
        check(unsafe { libc::ioctl(self.0.as_raw_fd(), req as _, v as *mut T) })
    }

    fn emit(&mut self, events: &[Ev]) -> io::Result<()> {
        if events.is_empty() {
            return Ok(());
        }
        let mut raw: Vec<libc::input_event> = Vec::with_capacity(events.len());
        for &(type_, code, value) in events {
            let mut e: libc::input_event = unsafe { zeroed() };
            (e.type_, e.code, e.value) = (type_, code, value);
            raw.push(e);
        }
        // una scrittura sola: il gruppo fino a SYN arriva intero
        let bytes = unsafe { std::slice::from_raw_parts(raw.as_ptr() as *const u8, std::mem::size_of_val(&raw[..])) };
        self.0.write_all(bytes)
    }
}

impl Drop for Device {
    fn drop(&mut self) {
        let _ = self.int(DEV_DESTROY, 0);
    }
}

fn check(r: libc::c_int) -> io::Result<()> {
    if r < 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
}

pub struct VirtualTouchpad {
    device: Device,
    state: Touchpad,
    pub size: (u16, u16),
}

impl VirtualTouchpad {
    pub fn new(size: (u16, u16)) -> io::Result<Self> {
        let axis = |code, max, resolution| Axis { code, min: 0, max, fuzz: 0, flat: 0, resolution };
        let (w, h) = (size.0 as i32, size.1 as i32);
        let axes = [
            axis(ABS_X, w, 100),
            axis(ABS_Y, h, 100),
            axis(ABS_MT_SLOT, crate::protocol::MAX_FINGERS as i32 - 1, 0),
            axis(ABS_MT_POSITION_X, w, 100),
            axis(ABS_MT_POSITION_Y, h, 100),
            axis(ABS_MT_TRACKING_ID, 0xffff, 0),
        ];
        let keys = [&MOUSE_BUTTONS[..], &TOOLS, &[BTN_TOUCH]].concat();
        // bus 5 = Bluetooth: touchpad esterno, quindi non si blocca mentre si scrive sulla tastiera del portatile
        let device = Device::new("MouseTroller Touchpad", (5, 0x1209, 0x4d54, 1), &keys, &axes, &[0], &[])?;
        Ok(Self { device, state: Touchpad::default(), size })
    }

    pub fn update(&mut self, buttons: u8, fingers: &[crate::protocol::Finger]) -> io::Result<()> {
        let ev = self.state.update(buttons, fingers);
        self.device.emit(&ev)
    }
}

pub struct VirtualMouse {
    device: Device,
    state: Remote,
}

impl VirtualMouse {
    pub fn new() -> io::Result<Self> {
        let keys = [&MOUSE_BUTTONS[..], &REMOTE_KEYS].concat();
        let device = Device::new("MouseTroller Telecomando", (5, 0x1209, 0x4d55, 1), &keys, &[], &[], &[])?;
        Ok(Self { device, state: Remote::default() })
    }

    pub fn update(&mut self, buttons: u8, keys: u16, dx: i16, dy: i16) -> io::Result<()> {
        let ev = self.state.update(buttons, keys, dx, dy);
        self.device.emit(&ev)
    }
}

pub struct VirtualKeyboard {
    device: Device,
    layout: Layout,
}

impl VirtualKeyboard {
    pub fn new() -> io::Result<Self> {
        let device = Device::new("MouseTroller Tastiera", (5, 0x1209, 0x4d56, 1), &KEYBOARD_KEYS, &[], &[], &[])?;
        let cosmic = std::env::var("HOME").map(|h| h + "/.config/cosmic/com.system76.CosmicComp/v1/xkb_config").unwrap_or_default();
        let layout = [cosmic.as_str(), "/etc/default/keyboard"].iter().find_map(|f| Layout::read(&std::fs::read_to_string(f).ok()?)).unwrap_or_default();
        Ok(Self { device, layout })
    }

    pub fn type_key(&mut self, mods: u8, special: u8, text: &str) -> io::Result<()> {
        self.device.emit(&key_events(self.layout, mods, special, text))
    }
}

struct Playing {
    strong: u16,
    weak: u16,
    until: Option<Instant>,
}

pub struct VirtualGamepad {
    device: Device,
    state: Gamepad,
    effects: HashMap<i16, (u16, u16, Duration)>,
    playing: HashMap<i16, Playing>,
    gain: u32,
}

impl VirtualGamepad {
    pub fn new() -> io::Result<Self> {
        let stick = |code| Axis { code, min: -32768, max: 32767, fuzz: 16, flat: 128, resolution: 0 };
        let plain = |code, min, max| Axis { code, min, max, fuzz: 0, flat: 0, resolution: 0 };
        let axes = [
            stick(ABS_X),
            stick(ABS_Y),
            stick(ABS_RX),
            stick(ABS_RY),
            plain(ABS_Z, 0, 255),
            plain(ABS_RZ, 0, 255),
            plain(ABS_HAT0X, -1, 1),
            plain(ABS_HAT0Y, -1, 1),
        ];
        // stessa carta d'identità del controller Xbox 360 via cavo: i giochi e Steam lo conoscono già
        let device = Device::new("Microsoft X-Box 360 pad", (3, 0x045e, 0x028e, 0x0110), &PAD_BUTTONS, &axes, &[], &[FF_RUMBLE, FF_GAIN])?;
        Ok(Self { device, state: Gamepad::default(), effects: HashMap::new(), playing: HashMap::new(), gain: 0xffff })
    }

    pub fn fd(&self) -> RawFd {
        self.device.0.as_raw_fd()
    }

    pub fn update(&mut self, p: crate::protocol::Pad) -> io::Result<()> {
        let ev = self.state.update(p);
        self.device.emit(&ev)
    }

    /// Richieste di vibrazione del gioco. Va chiamata appena `fd` è leggibile: il gioco resta fermo finché non si risponde.
    pub fn serve_rumble(&mut self, now: Instant) -> io::Result<()> {
        let mut buf = [0u8; size_of::<libc::input_event>()];
        loop {
            match self.device.0.read(&mut buf) {
                Ok(n) if n == buf.len() => {}
                Ok(_) => return Ok(()),
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => return Ok(()),
                Err(e) => return Err(e),
            }
            let e: libc::input_event = unsafe { std::ptr::read_unaligned(buf.as_ptr().cast()) };
            match (e.type_, e.code) {
                (EV_UINPUT, 1) => {
                    let mut u: libc::uinput_ff_upload = unsafe { zeroed() };
                    u.request_id = e.value as u32;
                    self.device.ptr(BEGIN_UPLOAD, &mut u)?;
                    if u.effect.type_ == FF_RUMBLE {
                        // ff_rumble_effect è all'inizio dell'unione: forte, poi debole
                        let r: [u16; 2] = unsafe { std::ptr::read_unaligned((&raw const u.effect.u).cast()) };
                        self.effects.insert(u.effect.id, (r[0], r[1], Duration::from_millis(u.effect.replay.length as u64)));
                        if let Some(p) = self.playing.get_mut(&u.effect.id) {
                            (p.strong, p.weak) = (r[0], r[1]);
                        }
                        u.retval = 0;
                    } else {
                        u.retval = -libc::EINVAL;
                    }
                    self.device.ptr(END_UPLOAD, &mut u)?;
                }
                (EV_UINPUT, 2) => {
                    let mut u: libc::uinput_ff_erase = unsafe { zeroed() };
                    u.request_id = e.value as u32;
                    self.device.ptr(BEGIN_ERASE, &mut u)?;
                    self.effects.remove(&(u.effect_id as i16));
                    self.playing.remove(&(u.effect_id as i16));
                    u.retval = 0;
                    self.device.ptr(END_ERASE, &mut u)?;
                }
                (EV_FF, FF_GAIN) => self.gain = e.value.clamp(0, 0xffff) as u32,
                (EV_FF, id) => {
                    let id = id as i16;
                    match self.effects.get(&id) {
                        Some(&(strong, weak, length)) if e.value > 0 => {
                            let until = (!length.is_zero()).then(|| now + length * e.value.min(1000) as u32);
                            self.playing.insert(id, Playing { strong, weak, until });
                        }
                        _ => {
                            self.playing.remove(&id);
                        }
                    }
                }
                _ => {}
            }
        }
    }

    /// Vibrazione in corso (motore forte, motore debole).
    pub fn rumble(&mut self, now: Instant) -> (u16, u16) {
        self.playing.retain(|_, p| p.until.is_none_or(|t| t > now));
        let top = |f: fn(&Playing) -> u16| (self.playing.values().map(f).max().unwrap_or(0) as u32 * self.gain / 0xffff) as u16;
        (top(|p| p.strong), top(|p| p.weak))
    }
}
