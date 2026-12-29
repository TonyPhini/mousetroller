//! Dallo stato mandato dal telefono agli eventi del kernel Linux (evdev). Logica pura: si prova anche sul Mac.

use crate::protocol::*;

pub type Ev = (u16, u16, i32);

pub const EV_SYN: u16 = 0;
pub const EV_KEY: u16 = 1;
pub const EV_REL: u16 = 2;
pub const EV_ABS: u16 = 3;
pub const ABS_X: u16 = 0;
pub const ABS_Y: u16 = 1;
pub const ABS_Z: u16 = 2;
pub const ABS_RX: u16 = 3;
pub const ABS_RY: u16 = 4;
pub const ABS_RZ: u16 = 5;
pub const ABS_HAT0X: u16 = 0x10;
pub const ABS_HAT0Y: u16 = 0x11;
pub const ABS_MT_SLOT: u16 = 0x2f;
pub const ABS_MT_POSITION_X: u16 = 0x35;
pub const ABS_MT_POSITION_Y: u16 = 0x36;
pub const ABS_MT_TRACKING_ID: u16 = 0x39;
pub const BTN_TOUCH: u16 = 0x14a;
/// BTN_LEFT, BTN_RIGHT, BTN_MIDDLE nell'ordine dei bit
pub const MOUSE_BUTTONS: [u16; 3] = [0x110, 0x111, 0x112];
/// BTN_TOOL_FINGER, DOUBLETAP, TRIPLETAP, QUADTAP, QUINTTAP
pub const TOOLS: [u16; 5] = [0x145, 0x14d, 0x14e, 0x14f, 0x148];
/// Nell'ordine dei bit: A B X Y LB RB SELECT START GUIDE L3 R3. Codici come il driver `xpad` del kernel.
pub const PAD_BUTTONS: [u16; 11] = [0x130, 0x131, 0x133, 0x134, 0x136, 0x137, 0x13a, 0x13b, 0x13c, 0x13d, 0x13e];
/// Bit della croce: su, giù, sinistra, destra.
pub const DPAD: [u16; 4] = [1 << 11, 1 << 12, 1 << 13, 1 << 14];

/// Tasti del telecomando nell'ordine dei bit: su, giù, sinistra, destra, invio, esc, home (Super), play, volume +, volume −, muto.
pub const REMOTE_KEYS: [u16; 11] = [103, 108, 105, 106, 28, 1, 125, 164, 115, 114, 113];
/// Codici evdev registrati sulla tastiera virtuale Linux.
pub const KEYBOARD_KEYS: [u16; 84] = [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29,
    30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 56, 57,
    103, 105, 106, 108, 111, 125, 114, 115, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 87, 88, 102, 104, 107, 109, 58, 86, 99, 100, 110,
];
/// Tasti speciali nell'ordine di `Input::Key`: invio, cancella, tab, esc, spazio, frecce, canc, inizio, fine, pagina su e giù, F1–F12.
const SPECIAL_KEYS: [u16; 26] = [28, 14, 15, 1, 57, 103, 108, 105, 106, 111, 102, 107, 104, 109, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 87, 88];

/// Come il PC legge i tasti. Il kernel manda la posizione del tasto, il carattere lo decide la disposizione scelta nel sistema.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Layout {
    #[default]
    Us,
    It,
}

impl Layout {
    /// Dal file di COSMIC (`layout: "it"`) o da `/etc/default/keyboard` (`XKBLAYOUT=it`): vale la prima disposizione dell'elenco.
    pub fn read(text: &str) -> Option<Self> {
        let l = text.lines().map(str::trim).find_map(|l| l.strip_prefix("layout:").or(l.strip_prefix("XKBLAYOUT=")))?;
        let l = l.trim().trim_matches(['"', ',']).split(',').next()?.trim();
        (!l.is_empty()).then_some(if l.starts_with("it") { Layout::It } else { Layout::Us })
    }
}

/// Un tasto e che cosa va tenuto insieme perché esca il carattere.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Press {
    code: u16,
    shift: bool,
    altgr: bool,
    /// È À Ò Ì Ù: sulla tastiera italiana si fanno solo col blocco maiuscole
    caps: bool,
}

const CAPS: u16 = 58;
const ALTGR: u16 = 100;

pub fn key_events(layout: Layout, mods: u8, special: u8, text: &str) -> Vec<Ev> {
    let mut ev = Vec::new();
    let tap = |ev: &mut Vec<Ev>, m: u8, p: Press| {
        let shift = m & MOD_SHIFT != 0 || p.shift;
        let active: Vec<u16> = [(shift, 42), (m & MOD_CTRL != 0, 29), (m & MOD_ALT != 0, 56), (m & MOD_META != 0, 125), (p.altgr, ALTGR)].into_iter().filter_map(|(on, k)| on.then_some(k)).collect();
        let lock = [(EV_KEY, CAPS, 1), (EV_SYN, 0, 0), (EV_KEY, CAPS, 0), (EV_SYN, 0, 0)];
        if p.caps {
            ev.extend(lock);
        }
        for &k in &active {
            ev.push((EV_KEY, k, 1));
        }
        if !active.is_empty() {
            ev.push((EV_SYN, 0, 0));
        }
        ev.extend([(EV_KEY, p.code, 1), (EV_SYN, 0, 0), (EV_KEY, p.code, 0), (EV_SYN, 0, 0)]);
        for &k in active.iter().rev() {
            ev.push((EV_KEY, k, 0));
        }
        if !active.is_empty() {
            ev.push((EV_SYN, 0, 0));
        }
        if p.caps {
            ev.extend(lock);
        }
    };
    let key = |code| Press { code, ..Press::default() };
    if special != 0 {
        match special {
            27 => tap(&mut ev, MOD_CTRL, key(46)),
            28 => tap(&mut ev, MOD_CTRL, key(47)),
            29 => tap(&mut ev, 0, key(125)), // Super da solo: il lanciatore di COSMIC
            30 => tap(&mut ev, 0, key(99)),
            31 => tap(&mut ev, mods, key(110)),
            _ => {
                if let Some(&code) = SPECIAL_KEYS.get(special as usize - 1) {
                    tap(&mut ev, mods, key(code));
                }
            }
        }
        return ev;
    }
    for ch in text.chars() {
        if let Some(p) = linux_key(layout, ch) {
            tap(&mut ev, mods, p);
        }
    }
    ev
}

fn linux_key(layout: Layout, ch: char) -> Option<Press> {
    let plain = |code| Press { code, ..Press::default() };
    let at = |row: &str, codes: &[u16]| row.chars().position(|c| c == ch).map(|i| codes[i]);
    match ch {
        '\n' | '\r' => return Some(plain(28)),
        '\u{8}' | '\u{7f}' => return Some(plain(14)),
        '\t' => return Some(plain(15)),
        ' ' => return Some(plain(57)),
        _ => {}
    }
    for (row, base) in [("1234567890", 2u16), ("qwertyuiop", 16), ("asdfghjkl", 30), ("zxcvbnm", 44)] {
        if let Some(i) = row.find(ch.to_ascii_lowercase()) {
            return Some(Press { shift: ch.is_ascii_uppercase(), ..plain(base + i as u16) });
        }
    }
    match layout {
        Layout::Us => {
            let codes = [12, 13, 26, 27, 39, 40, 41, 43, 51, 52, 53];
            let shifted = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 26, 27, 39, 40, 41, 43, 51, 52, 53];
            at("-=[];'`\\,./", &codes).map(plain).or_else(|| at("!@#$%^&*()_+{}:\"~|<>?", &shifted).map(|c| Press { shift: true, ..plain(c) }))
        }
        Layout::It => {
            let codes = [41, 12, 13, 26, 27, 39, 40, 43, 86, 51, 52, 53];
            let shifted = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 41, 12, 13, 26, 27, 39, 40, 43, 86, 51, 52, 53];
            let third = [8, 9, 10, 11, 12, 13, 18, 26, 27, 39, 40, 49, 52, 86, 47, 48];
            at("\\'ìè+òàù<,.-", &codes)
                .map(plain)
                .or_else(|| at("!\"£$%&/()=|?^é*ç°§>;:_", &shifted).map(|c| Press { shift: true, ..plain(c) }))
                .or_else(|| at("{[]}`~€[]@#ñ·«“”", &third).map(|c| Press { altgr: true, ..plain(c) }))
                .or_else(|| at("ÌÈÒÀÙ", &[13, 26, 39, 40, 43]).map(|c| Press { caps: true, ..plain(c) }))
                .or_else(|| (ch == '’').then(|| plain(12)))
        }
    }
}

#[derive(Default)]
pub struct Remote {
    buttons: u8,
    keys: u16,
}

impl Remote {
    pub fn update(&mut self, buttons: u8, keys: u16, dx: i16, dy: i16) -> Vec<Ev> {
        let mut ev: Vec<Ev> = [(0, dx), (1, dy)].into_iter().filter(|r| r.1 != 0).map(|(code, v)| (EV_REL, code, v as i32)).collect();
        changes(self.buttons as u16, buttons as u16, &MOUSE_BUTTONS, &mut ev);
        changes(self.keys, keys, &REMOTE_KEYS, &mut ev);
        (self.buttons, self.keys) = (buttons, keys);
        sync(ev)
    }
}

/// Un evento per ogni bit cambiato.
fn changes(old: u16, new: u16, codes: &[u16], ev: &mut Vec<Ev>) {
    for (i, code) in codes.iter().enumerate() {
        if (old ^ new) >> i & 1 != 0 {
            ev.push((EV_KEY, *code, (new >> i & 1) as i32));
        }
    }
}

/// Assegna ogni dito a uno «slot» del protocollo multitouch B.
#[derive(Default)]
pub struct Touchpad {
    slots: [Option<Finger>; MAX_FINGERS],
    tracking: i32,
    buttons: u8,
}

impl Touchpad {
    pub fn update(&mut self, buttons: u8, fingers: &[Finger]) -> Vec<Ev> {
        let before = self.slots;
        let mut ev = Vec::new();
        for (i, slot) in self.slots.iter_mut().enumerate() {
            if slot.is_some_and(|s| !fingers.iter().any(|f| f.id == s.id)) {
                *slot = None;
                ev.extend([(EV_ABS, ABS_MT_SLOT, i as i32), (EV_ABS, ABS_MT_TRACKING_ID, -1)]);
            }
        }
        for f in fingers {
            let known = self.slots.iter().position(|s| s.is_some_and(|s| s.id == f.id));
            let Some(i) = known.or_else(|| {
                // uno slot rimasto libero da prima, se c'è: così alzare un dito e poggiarne un altro non si confondono
                (0..MAX_FINGERS)
                    .find(|&i| self.slots[i].is_none() && before[i].is_none())
                    .or_else(|| self.slots.iter().position(|s| s.is_none()))
            }) else {
                continue;
            };
            let old = self.slots[i];
            if old == Some(*f) {
                continue;
            }
            ev.push((EV_ABS, ABS_MT_SLOT, i as i32));
            if old.is_none() {
                self.tracking = (self.tracking + 1) & 0xffff;
                ev.push((EV_ABS, ABS_MT_TRACKING_ID, self.tracking));
            }
            ev.extend([(EV_ABS, ABS_MT_POSITION_X, f.x as i32), (EV_ABS, ABS_MT_POSITION_Y, f.y as i32)]);
            self.slots[i] = Some(*f);
        }
        let count = |s: &[Option<Finger>]| s.iter().flatten().count();
        let (was, now) = (count(&before), count(&self.slots));
        if was != now {
            if was > 0 {
                ev.push((EV_KEY, TOOLS[was - 1], 0));
            }
            if now > 0 {
                ev.push((EV_KEY, TOOLS[now - 1], 1));
            }
            if (was == 0) != (now == 0) {
                ev.push((EV_KEY, BTN_TOUCH, (now > 0) as i32));
            }
        }
        if let Some(f) = self.slots.iter().flatten().next().filter(|_| !ev.is_empty()) {
            ev.extend([(EV_ABS, ABS_X, f.x as i32), (EV_ABS, ABS_Y, f.y as i32)]);
        }
        changes(self.buttons as u16, buttons as u16, &MOUSE_BUTTONS, &mut ev);
        self.buttons = buttons;
        sync(ev)
    }
}

#[derive(Default)]
pub struct Gamepad(Pad);

impl Gamepad {
    pub fn update(&mut self, p: Pad) -> Vec<Ev> {
        let old = std::mem::replace(&mut self.0, p);
        let mut ev = Vec::new();
        changes(old.buttons, p.buttons, &PAD_BUTTONS, &mut ev);
        for ((code, new), (_, old)) in axes(&p).into_iter().zip(axes(&old)) {
            if new != old {
                ev.push((EV_ABS, code, new));
            }
        }
        sync(ev)
    }
}

fn axes(p: &Pad) -> [(u16, i32); 8] {
    let bit = |i: usize| (p.buttons & DPAD[i] != 0) as i32;
    [
        (ABS_X, p.lx as i32),
        (ABS_Y, p.ly as i32),
        (ABS_RX, p.rx as i32),
        (ABS_RY, p.ry as i32),
        (ABS_Z, p.lt as i32),
        (ABS_RZ, p.rt as i32),
        (ABS_HAT0X, bit(3) - bit(2)),
        (ABS_HAT0Y, bit(1) - bit(0)),
    ]
}

fn sync(mut ev: Vec<Ev>) -> Vec<Ev> {
    if !ev.is_empty() {
        ev.push((EV_SYN, 0, 0));
    }
    ev
}

#[cfg(test)]
mod tests {
    use super::*;

    fn f(id: u16, x: u16) -> Finger {
        Finger { id, x, y: 10 }
    }

    #[test]
    fn two_fingers_then_release() {
        let mut t = Touchpad::default();
        let ev = t.update(0, &[f(1, 100)]);
        assert!(ev.contains(&(EV_KEY, BTN_TOUCH, 1)) && ev.contains(&(EV_KEY, TOOLS[0], 1)));
        let ev = t.update(0, &[f(1, 100), f(2, 300)]);
        assert!(ev.contains(&(EV_ABS, ABS_MT_SLOT, 1)) && ev.contains(&(EV_KEY, TOOLS[0], 0)) && ev.contains(&(EV_KEY, TOOLS[1], 1)));
        assert!(!ev.iter().any(|e| e.1 == BTN_TOUCH && e.0 == EV_KEY));
        assert!(t.update(0, &[f(1, 100), f(2, 300)]).is_empty(), "stato uguale, nessun evento");
        let ev = t.update(0, &[]);
        assert_eq!(ev.iter().filter(|e| **e == (EV_ABS, ABS_MT_TRACKING_ID, -1)).count(), 2);
        assert!(ev.contains(&(EV_KEY, BTN_TOUCH, 0)) && ev.last() == Some(&(EV_SYN, 0, 0)));
    }

    #[test]
    fn swapped_finger_gets_a_new_tracking_id() {
        let mut t = Touchpad::default();
        t.update(0, &[f(1, 100)]);
        let ev = t.update(0, &[f(2, 5000)]);
        assert!(ev.contains(&(EV_ABS, ABS_MT_TRACKING_ID, -1)) && ev.contains(&(EV_ABS, ABS_MT_TRACKING_ID, 2)));
        assert!(!ev.iter().any(|e| e.0 == EV_KEY), "resta sempre un dito solo");
    }

    #[test]
    fn click_and_pad() {
        let mut t = Touchpad::default();
        assert_eq!(t.update(1, &[]), vec![(EV_KEY, 0x110, 1), (EV_SYN, 0, 0)]);
        assert_eq!(t.update(0, &[]), vec![(EV_KEY, 0x110, 0), (EV_SYN, 0, 0)]);
        let mut r = Remote::default();
        assert_eq!(r.update(1, 1 << 8, -3, 0), vec![(EV_REL, 0, -3), (EV_KEY, 0x110, 1), (EV_KEY, 115, 1), (EV_SYN, 0, 0)]);
        assert_eq!(r.update(0, 0, 0, 0).len(), 3);
        let mut g = Gamepad::default();
        let ev = g.update(Pad { buttons: 1 | DPAD[0] | DPAD[3], lx: -500, rt: 255, ..Pad::default() });
        for e in [(EV_KEY, 0x130, 1), (EV_ABS, ABS_HAT0Y, -1), (EV_ABS, ABS_HAT0X, 1), (EV_ABS, ABS_X, -500), (EV_ABS, ABS_RZ, 255)] {
            assert!(ev.contains(&e), "{e:?}");
        }
        assert_eq!(g.update(Pad::default()).len(), ev.len(), "tutto rilasciato");
        let k = key_events(Layout::Us, MOD_META, 0, "l");
        assert!(k.contains(&(EV_KEY, 125, 1)) && k.contains(&(EV_KEY, 38, 1)) && k.contains(&(EV_KEY, 125, 0)));
        assert!(key_events(Layout::It, 0, 4, "").contains(&(EV_KEY, 1, 1)));
        for special in 1..=MAX_SPECIAL_KEY {
            let ev = key_events(Layout::It, 0, special, "");
            assert!(ev.iter().any(|e| e.2 == 1), "{special} non fa niente");
            assert!(ev.iter().filter(|e| e.0 == EV_KEY).all(|e| KEYBOARD_KEYS.contains(&e.1)), "{special} non è registrato");
        }
    }

    #[test]
    fn italian_layout() {
        assert_eq!(Layout::read("(\n    model: \"\",\n    layout: \"it\",\n    variant: \"\",\n)"), Some(Layout::It));
        assert_eq!(Layout::read("XKBMODEL=\"pc105\"\nXKBLAYOUT=\"us,it\"\n"), Some(Layout::Us));
        assert_eq!(Layout::read("XKBLAYOUT=it"), Some(Layout::It));
        // tutto quello che sta sui tasti del telefono deve avere un posto, su un tasto registrato
        let all = "abcxyzABCXYZ0123456789\\|!\"£$%&/()='?ì^èé+*òç@à°#ù§<>,;.:-_{[]}`~€ÈÀÒÙÌ ";
        for ch in all.chars() {
            let p = linux_key(Layout::It, ch).unwrap_or_else(|| panic!("«{ch}» non esce"));
            assert!(KEYBOARD_KEYS.contains(&p.code), "{ch}");
        }
        assert_eq!(linux_key(Layout::It, '@'), Some(Press { code: 39, altgr: true, ..Press::default() }));
        assert_eq!(linux_key(Layout::Us, '@'), Some(Press { code: 3, shift: true, ..Press::default() }));
        // quello che si preme si lascia, anche il blocco maiuscole
        for ch in all.chars() {
            let ev = key_events(Layout::It, 0, 0, &ch.to_string());
            let mut held = std::collections::HashMap::new();
            ev.iter().filter(|e| e.0 == EV_KEY).for_each(|e| *held.entry(e.1).or_insert(0) += if e.2 == 1 { 1 } else { -1 });
            assert!(held.values().all(|v| *v == 0) && ev.iter().filter(|e| e.1 == CAPS && e.2 == 1).count() % 2 == 0, "{ch}");
        }
    }
}
