//! macOS: puntatore, scorrimento e tasti con gli eventi di Core Graphics. Serve il permesso «Accessibilità».
//! I controller virtuali Apple li riserva a chi ha un permesso speciale: qui diventano i tasti predefiniti di RetroArch.

use crate::gestures::{Action, Gestures, Phase};
use crate::protocol::*;
use std::ffi::c_void;
use std::time::{Duration, Instant};

type Ref = *mut c_void;
#[repr(C)]
#[derive(Clone, Copy)]
struct Point {
    x: f64,
    y: f64,
}
#[repr(C)]
#[derive(Clone, Copy)]
struct Rect {
    origin: Point,
    size: Point,
}

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn CGPreflightPostEventAccess() -> bool;
    fn CGRequestPostEventAccess() -> bool;
    fn CGEventSourceCreate(state: i32) -> Ref;
    fn CGEventCreate(source: Ref) -> Ref;
    fn CGEventGetLocation(event: Ref) -> Point;
    fn CGEventCreateMouseEvent(source: Ref, kind: u32, at: Point, button: u32) -> Ref;
    fn CGEventCreateScrollWheelEvent2(source: Ref, units: u32, count: u32, w1: i32, w2: i32, w3: i32) -> Ref;
    fn CGEventCreateKeyboardEvent(source: Ref, key: u16, down: bool) -> Ref;
    fn CGEventKeyboardSetUnicodeString(event: Ref, len: usize, chars: *const u16);
    fn CGEventSetFlags(event: Ref, flags: u64);
    fn CGEventSetIntegerValueField(event: Ref, field: u32, value: i64);
    fn CGEventSetDoubleValueField(event: Ref, field: u32, value: f64);
    fn CGEventSetType(event: Ref, kind: u32);
    fn CGEventPost(tap: u32, event: Ref);
    fn CGGetActiveDisplayList(max: u32, list: *mut u32, count: *mut u32) -> i32;
    fn CGDisplayBounds(display: u32) -> Rect;
}
#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(r: *const c_void);
}

const CLICK_STATE: u32 = 1;
const DELTA_X: u32 = 4;
const DELTA_Y: u32 = 5;
const SCROLL_CONTINUOUS: u32 = 88;
const SCROLL_PHASE: u32 = 99;
const SCROLL_MOMENTUM: u32 = 123;
const SHIFT: u64 = 1 << 17;
const CONTROL: u64 = 1 << 18;
const OPTION: u64 = 1 << 19;
const COMMAND: u64 = 1 << 20;
/// Gesti del trackpad: Apple non li documenta. Numeri trovati da Calftrail TouchSynthesis e usati da Mac Mouse Fix
/// (TouchSimulator.m); qui solo i numeri, il codice è nostro. Tipo 29 = NSEventTypeGesture; campo 110 = tipo di gesto
/// (8 zoom, 5 rotazione, 22 zoom intelligente); 113 = ingrandimento, 114 = rotazione in gradi; 132 = fase.
const GESTURE: u32 = 29;
const GESTURE_KIND: u32 = 110;
const GESTURE_ZOOM: u32 = 113;
const GESTURE_TURN: u32 = 114;
const GESTURE_PHASE: u32 = 132;
const DOUBLE_CLICK: Duration = Duration::from_millis(400);

/// Codici dei tasti nell'ordine dei bit di `PadState`: Z X A S Q W, maiuscolo destro, invio, F1 (menu), D F, frecce su giù sinistra destra.
const PAD_KEYS: [u16; 15] = [6, 7, 0, 1, 12, 13, 60, 36, 122, 2, 3, 126, 125, 123, 124];
/// Grilletti: E, R.
const TRIGGER_KEYS: [u16; 2] = [14, 15];
/// Nell'ordine dei bit del telecomando fino a play (barra spaziatrice); «home» è Mission Control e il volume passa da osascript.
const REMOTE_KEYS: [u16; 8] = [126, 125, 123, 124, 36, 53, 0xffff, 49];

/// Tasti speciali della tastiera, nell'ordine di `Input::Key`: invio, cancella, tab, esc, spazio, frecce, canc, inizio, fine, pagina su e giù, F1–F12.
const SPECIAL_KEYS: [u16; 26] = [36, 51, 48, 53, 49, 126, 125, 123, 124, 117, 115, 119, 116, 121, 122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111];

/// Vale per i programmi accesi dopo il permesso: chi era già acceso resta bloccato finché non si riavvia.
pub fn allowed() -> bool {
    unsafe { AXIsProcessTrusted() && CGPreflightPostEventAccess() }
}

/// Fa comparire la finestra di macOS che porta alle impostazioni giuste.
pub fn ask() {
    unsafe {
        CGRequestPostEventAccess();
    }
}

pub struct Mac {
    source: Ref,
    gestures: Gestures,
    held: u8,
    last_click: Option<(u8, Instant, i64)>,
    rest: (f64, f64),
    /// Dove si è appena mandato il puntatore: per un attimo macOS dà ancora la posizione di prima.
    sent: Option<(Point, Instant)>,
    scroll_rest: (f64, f64),
    pad: u32,
    remote: u16,
}

impl Mac {
    pub fn new() -> Self {
        Mac { source: unsafe { CGEventSourceCreate(1) }, gestures: Gestures::default(), held: 0, last_click: None, rest: (0.0, 0.0), sent: None, scroll_rest: (0.0, 0.0), pad: 0, remote: 0 }
    }

    pub fn touch(&mut self, buttons: u8, fingers: &[Finger], now: Instant) {
        for a in self.gestures.update(buttons, fingers, now) {
            match a {
                Action::Move { dx, dy, speed } => {
                    // punti per millimetro: lento = preciso, veloce = attraversa lo schermo
                    let k = (2.5 + 0.12 * speed).min(25.0);
                    self.shift(dx * k, dy * k);
                }
                Action::Scroll { dx, dy, phase } => self.scroll(dx * 6.0, dy * 6.0, phase, false),
                Action::Momentum { dx, dy, phase } => self.scroll(dx * 6.0, dy * 6.0, phase, true),
                Action::Zoom { scale, phase } => self.gesture(8, GESTURE_ZOOM, scale, Some(phase)),
                Action::Rotate { degrees, phase } => self.gesture(5, GESTURE_TURN, degrees, Some(phase)),
                Action::SmartZoom => self.gesture(22, 0, 0.0, None),
                // clic deciso = «Cerca» (Ctrl-Cmd-D), quello che fa di serie il Force Touch
                Action::LookUp => {
                    self.key(2, true, CONTROL | COMMAND);
                    self.key(2, false, CONTROL | COMMAND);
                }
                Action::Button { button, down } => self.button(button, down, now),
                Action::Swipe { dx, dy } => {
                    let key = match (dx, dy) {
                        (-1, _) => 124, // le dita spingono via la scrivania, come sul trackpad Apple
                        (1, _) => 123,
                        (_, -1) => 126,
                        _ => 125,
                    };
                    self.key(key, true, CONTROL);
                    self.key(key, false, CONTROL);
                }
            }
        }
    }

    pub fn remote(&mut self, buttons: u8, keys: u16, dx: i16, dy: i16, now: Instant) {
        if dx != 0 || dy != 0 {
            self.shift(dx as f64, dy as f64);
        }
        for b in 0..3 {
            let down = buttons >> b & 1 != 0;
            if down != (self.held >> b & 1 != 0) {
                self.button(b, down, now);
            }
        }
        let changed = self.remote ^ keys;
        self.remote = keys;
        for i in (0..11).filter(|i| changed >> i & 1 != 0) {
            let down = keys >> i & 1 != 0;
            match i {
                6 => self.key(126, down, CONTROL),
                0..=7 => self.key(REMOTE_KEYS[i], down, 0),
                _ if down => {
                    let script = ["set volume output volume ((output volume of (get volume settings)) + 6)", "set volume output volume ((output volume of (get volume settings)) - 6)",
                        "set volume output muted (not (output muted of (get volume settings)))"][i - 8];
                    if let Ok(mut c) = std::process::Command::new("/usr/bin/osascript").args(["-e", script]).spawn() {
                        std::thread::spawn(move || c.wait());
                    }
                }
                _ => {}
            }
        }
    }

    pub fn pad(&mut self, p: Pad) {
        let mut on = p.buttons as u32 | (p.lt > 0) as u32 * 1 << 15 | (p.rt > 0) as u32 * 1 << 16;
        // la levetta sinistra vale anche come croce
        for (bit, pushed) in [(11, p.ly < -16000), (12, p.ly > 16000), (13, p.lx < -16000), (14, p.lx > 16000)] {
            on |= (pushed as u32) << bit;
        }
        let changed = self.pad ^ on;
        self.pad = on;
        for i in (0..17).filter(|i| changed >> i & 1 != 0) {
            let key = if i < 15 { PAD_KEYS[i] } else { TRIGGER_KEYS[i - 15] };
            self.key(key, on >> i & 1 != 0, 0);
        }
    }

    pub fn keyboard(&self, mods: u8, special: u8, text: &str) {
        let mut base = 0;
        for (bit, flag) in [(MOD_SHIFT, SHIFT), (MOD_CTRL, CONTROL), (MOD_ALT, OPTION), (MOD_META, COMMAND)] {
            if mods & bit != 0 {
                base |= flag;
            }
        }
        if special != 0 {
            match special {
                27 => self.tap(8, COMMAND),
                28 => self.tap(9, COMMAND),
                29 => self.tap(49, COMMAND), // Spotlight
                30 => self.tap(23, COMMAND | SHIFT), // barra delle schermate (Maiusc-Cmd-5)
                _ => {
                    if let Some(&vk) = SPECIAL_KEYS.get(special as usize - 1) {
                        self.tap(vk, base);
                    }
                }
            }
            return;
        }
        for ch in text.chars() {
            match ch {
                '\n' | '\r' => self.tap(36, base),
                '\u{8}' | '\u{7f}' => self.tap(51, base),
                '\t' => self.tap(48, base),
                ' ' => self.tap(49, base),
                _ if mods != 0 => match mac_keycode(ch) {
                    Some((vk, shifted)) => self.tap(vk, base | if shifted { SHIFT } else { 0 }),
                    None => self.unicode(ch, base),
                },
                _ => self.unicode(ch, 0),
            }
        }
    }

    fn tap(&self, vk: u16, flags: u64) {
        self.key(vk, true, flags);
        self.key(vk, false, flags);
    }

    fn unicode(&self, ch: char, flags: u64) {
        let mut buf = [0u16; 2];
        let utf16 = ch.encode_utf16(&mut buf);
        for down in [true, false] {
            unsafe {
                let e = CGEventCreateKeyboardEvent(self.source, 0, down);
                if !e.is_null() {
                    CGEventSetFlags(e, flags);
                    CGEventKeyboardSetUnicodeString(e, utf16.len(), utf16.as_ptr());
                }
                self.post(e);
            }
        }
    }

    fn post(&self, e: Ref) {
        if !e.is_null() {
            unsafe {
                CGEventPost(0, e);
                CFRelease(e);
            }
        }
    }

    fn key(&self, key: u16, down: bool, flags: u64) {
        unsafe {
            let e = CGEventCreateKeyboardEvent(self.source, key, down);
            if flags != 0 && !e.is_null() {
                CGEventSetFlags(e, flags);
            }
            self.post(e);
        }
    }

    fn position(&self) -> Point {
        unsafe {
            let e = CGEventCreate(std::ptr::null_mut());
            let p = CGEventGetLocation(e);
            CFRelease(e);
            p
        }
    }

    fn shift(&mut self, dx: f64, dy: f64) {
        // gli eventi vanno a punti interi: il resto si conserva, così anche i movimenti lentissimi arrivano
        let (x, y) = (dx + self.rest.0, dy + self.rest.1);
        let (ix, iy) = (x.trunc(), y.trunc());
        self.rest = (x - ix, y - iy);
        if ix == 0.0 && iy == 0.0 {
            return;
        }
        let from = match self.sent {
            Some((p, t)) if t.elapsed() < Duration::from_millis(120) => p,
            _ => self.position(),
        };
        let to = inside(Point { x: from.x + ix, y: from.y + iy }, from);
        self.sent = Some((to, Instant::now()));
        let (kind, button) = match self.held.trailing_zeros() {
            0 => (6, 0),
            1 => (7, 1),
            2 => (27, 2),
            _ => (5, 0),
        };
        unsafe {
            let e = CGEventCreateMouseEvent(self.source, kind, to, button);
            if !e.is_null() {
                CGEventSetIntegerValueField(e, DELTA_X, ix as i64);
                CGEventSetIntegerValueField(e, DELTA_Y, iy as i64);
            }
            self.post(e);
        }
    }

    fn button(&mut self, b: u8, down: bool, now: Instant) {
        if down {
            let clicks = match self.last_click {
                Some((last, t, n)) if last == b && now - t < DOUBLE_CLICK => n + 1,
                _ => 1,
            };
            self.last_click = Some((b, now, clicks));
            self.held |= 1 << b;
        } else {
            self.held &= !(1 << b);
        }
        let kind = [1, 3, 25][b as usize] + !down as u32;
        unsafe {
            let e = CGEventCreateMouseEvent(self.source, kind, self.position(), b as u32);
            if !e.is_null() {
                CGEventSetIntegerValueField(e, CLICK_STATE, self.last_click.map_or(1, |c| c.2));
            }
            self.post(e);
        }
    }

    /// Con le dita sul vetro la fase è quella dello scorrimento; dopo, quella dell'inerzia (1 inizio, 2 continua, 3 fine).
    fn scroll(&mut self, dx: f64, dy: f64, phase: Phase, momentum: bool) {
        // i pixel vanno interi: il resto si conserva, così l'inerzia che rallenta non si ferma di colpo
        let (x, y) = (dx + self.scroll_rest.0, dy + self.scroll_rest.1);
        self.scroll_rest = (x - x.round(), y - y.round());
        if phase == Phase::Ended {
            self.scroll_rest = (0.0, 0.0);
        }
        unsafe {
            let e = CGEventCreateScrollWheelEvent2(self.source, 0, 2, y.round() as i32, x.round() as i32, 0);
            if !e.is_null() {
                CGEventSetIntegerValueField(e, SCROLL_CONTINUOUS, 1);
                if momentum {
                    CGEventSetIntegerValueField(e, SCROLL_MOMENTUM, match phase { Phase::Began => 1, Phase::Changed => 2, Phase::Ended => 3 });
                } else {
                    CGEventSetIntegerValueField(e, SCROLL_PHASE, match phase { Phase::Began => 1, Phase::Changed => 2, Phase::Ended => 4 });
                }
            }
            self.post(e);
        }
    }

    /// Un evento «gesto» come quelli del trackpad vero: va alla finestra sotto il puntatore.
    fn gesture(&self, kind: i64, field: u32, value: f64, phase: Option<Phase>) {
        unsafe {
            let e = CGEventCreate(self.source);
            if e.is_null() {
                return;
            }
            CGEventSetType(e, GESTURE);
            CGEventSetIntegerValueField(e, GESTURE_KIND, kind);
            if field != 0 {
                CGEventSetDoubleValueField(e, field, value);
            }
            if let Some(p) = phase {
                CGEventSetIntegerValueField(e, GESTURE_PHASE, match p { Phase::Began => 1, Phase::Changed => 2, Phase::Ended => 4 });
            }
            self.post(e);
        }
    }
}

/// Il punto resta su uno schermo: se esce da tutti, si ferma al bordo di quello da cui veniva.
fn inside(p: Point, from: Point) -> Point {
    let (mut ids, mut n) = ([0u32; 16], 0u32);
    let screens: Vec<Rect> = unsafe {
        CGGetActiveDisplayList(16, ids.as_mut_ptr(), &mut n);
        ids[..n as usize].iter().map(|d| CGDisplayBounds(*d)).collect()
    };
    let holds = |r: &Rect, p: Point| p.x >= r.origin.x && p.y >= r.origin.y && p.x < r.origin.x + r.size.x && p.y < r.origin.y + r.size.y;
    if screens.iter().any(|r| holds(r, p)) {
        return p;
    }
    match screens.iter().find(|r| holds(r, from)).or(screens.first()) {
        Some(r) => Point { x: p.x.clamp(r.origin.x, r.origin.x + r.size.x - 1.0), y: p.y.clamp(r.origin.y, r.origin.y + r.size.y - 1.0) },
        None => p,
    }
}

/// Codici fisici uguali sulle tastiere QWERTY (italiana e americana), più `+` e `−` del tastierino per lo zoom con Cmd.
fn mac_keycode(ch: char) -> Option<(u16, bool)> {
    let shifted = ch.is_ascii_uppercase();
    let vk = match ch.to_ascii_lowercase() {
        'a' => 0x00, 's' => 0x01, 'd' => 0x02, 'f' => 0x03, 'h' => 0x04, 'g' => 0x05, 'z' => 0x06, 'x' => 0x07,
        'c' => 0x08, 'v' => 0x09, 'b' => 0x0b, 'q' => 0x0c, 'w' => 0x0d, 'e' => 0x0e, 'r' => 0x0f, 'y' => 0x10,
        't' => 0x11, '1' => 0x12, '2' => 0x13, '3' => 0x14, '4' => 0x15, '6' => 0x16, '5' => 0x17, '=' => 0x18,
        '9' => 0x19, '7' => 0x1a, '8' => 0x1c, '0' => 0x1d, 'o' => 0x1f, 'u' => 0x20, 'i' => 0x22, 'p' => 0x23,
        'l' => 0x25, 'j' => 0x26, 'k' => 0x28, ',' => 0x2b, '/' => 0x2c, 'n' => 0x2d, 'm' => 0x2e, '.' => 0x2f,
        '+' => 0x45, '-' => 0x4e,
        _ => return None,
    };
    Some((vk, shifted))
}
