//! Protocollo fra telefono e PC, dentro un WebSocket. Ogni messaggio porta lo stato completo: se si tace, si rilascia tutto.
//! La cifratura è nostra perché la pagina può arrivare in http: chi ascolta la rete non vede né tasti né chiave.
//!
//! HELLO   = ver, 1, cr[16], mac[16]
//! WELCOME = ver, 2, cr[16], sr[16], n, nome[n], mac[16]
//! DATA    = ver, 3, sid[4], contatore u64, ChaCha20-Poly1305(contenuto)   (i primi 14 byte sono autenticati)
//!
//! La chiave (32 byte) passa una volta sola, dopo il # del link nel QR: il browser non la manda mai in rete. Le chiavi di sessione nascono da chiave + cr + sr.

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};
use hkdf::Hkdf;
use hmac::{Hmac, Mac};
use sha2::Sha256;

pub const VER: u8 = 1;
pub const PORT: u16 = 47821;
pub type Key = [u8; 32];
const HEAD: usize = 14;

fn derive(key: &Key, salt: &[u8], info: &[u8]) -> Key {
    let mut out = [0u8; 32];
    Hkdf::<Sha256>::new(Some(salt), key).expand(info, &mut out).expect("32 byte");
    out
}

fn mac(key: &Key, data: &[u8]) -> Hmac<Sha256> {
    let mut m = <Hmac<Sha256> as Mac>::new_from_slice(&derive(key, b"", b"mousetroller hello")).expect("chiave");
    m.update(data);
    m
}

fn with_mac(key: &Key, mut p: Vec<u8>) -> Vec<u8> {
    let tag = mac(key, &p).finalize().into_bytes();
    p.extend_from_slice(&tag[..16]);
    p
}

fn check_mac<'a>(key: &Key, p: &'a [u8]) -> Option<&'a [u8]> {
    let (body, tag) = p.split_at(p.len().checked_sub(16)?);
    mac(key, body).verify_truncated_left(tag).ok()?;
    Some(body)
}

pub fn hello(key: &Key, cr: &[u8; 16]) -> Vec<u8> {
    let mut p = vec![VER, 1];
    p.extend_from_slice(cr);
    with_mac(key, p)
}

pub fn read_hello(key: &Key, p: &[u8]) -> Option<[u8; 16]> {
    if p.len() != 34 || p[0] != VER || p[1] != 1 {
        return None;
    }
    check_mac(key, p)?[2..18].try_into().ok()
}

pub fn welcome(key: &Key, cr: &[u8; 16], sr: &[u8; 16], name: &str) -> Vec<u8> {
    let mut end = name.len().min(40);
    while !name.is_char_boundary(end) {
        end -= 1;
    }
    let name = &name.as_bytes()[..end];
    let mut p = vec![VER, 2];
    p.extend_from_slice(cr);
    p.extend_from_slice(sr);
    p.push(name.len() as u8);
    p.extend_from_slice(name);
    with_mac(key, p)
}

/// Restituisce sr se il benvenuto risponde proprio al nostro cr.
pub fn read_welcome(key: &Key, cr: &[u8; 16], p: &[u8]) -> Option<[u8; 16]> {
    if p.len() < 51 || p[0] != VER || p[1] != 2 || &p[2..18] != cr {
        return None;
    }
    check_mac(key, p)?[18..34].try_into().ok()
}

/// Un lato della sessione: chiavi nei due versi, contatori, difesa dai pacchetti ripetuti.
pub struct Channel {
    sid: [u8; 4],
    tx: ChaCha20Poly1305,
    rx: ChaCha20Poly1305,
    sent: u64,
    seen: u64,
}

impl Channel {
    pub fn new(key: &Key, cr: &[u8; 16], sr: &[u8; 16], is_pc: bool) -> Self {
        let salt = [cr.as_slice(), sr.as_slice()].concat();
        let up = ChaCha20Poly1305::new((&derive(key, &salt, b"mousetroller telefono>pc")).into());
        let down = ChaCha20Poly1305::new((&derive(key, &salt, b"mousetroller pc>telefono")).into());
        let (tx, rx) = if is_pc { (down, up) } else { (up, down) };
        Channel { sid: sr[..4].try_into().unwrap(), tx, rx, sent: 0, seen: 0 }
    }

    pub fn seal(&mut self, body: &[u8]) -> Vec<u8> {
        self.sent += 1;
        let mut p = vec![VER, 3];
        p.extend_from_slice(&self.sid);
        p.extend_from_slice(&self.sent.to_le_bytes());
        let sealed = self.tx.encrypt(&nonce(self.sent), Payload { msg: body, aad: &p }).expect("cifratura");
        p.extend_from_slice(&sealed);
        p
    }

    /// None se il pacchetto è di altri, alterato, ripetuto o più vecchio dell'ultimo.
    pub fn open(&mut self, p: &[u8]) -> Option<Vec<u8>> {
        if p.len() < HEAD + 16 || p[0] != VER || p[1] != 3 || p[2..6] != self.sid {
            return None;
        }
        let n = u64::from_le_bytes(p[6..14].try_into().unwrap());
        if n <= self.seen {
            return None;
        }
        let body = self.rx.decrypt(&nonce(n), Payload { msg: &p[HEAD..], aad: &p[..HEAD] }).ok()?;
        self.seen = n;
        Some(body)
    }
}

fn nonce(n: u64) -> Nonce {
    let mut b = [0u8; 12];
    b[4..].copy_from_slice(&n.to_le_bytes());
    b.into()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Finger {
    pub id: u16,
    /// centesimi di millimetro dall'angolo in alto a sinistra
    pub x: u16,
    pub y: u16,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Input {
    Bye,
    /// Superficie e dita in centesimi di mm; `buttons`: bit 0 sinistro, 1 destro, 2 centrale.
    Touch { w: u16, h: u16, buttons: u8, fingers: Vec<Finger> },
    Pad(Pad),
    /// Telecomando: tasti del mouse, tasti (vedi `events::REMOTE_KEYS`) e spostamento del puntatore in punti.
    Remote { buttons: u8, keys: u16, dx: i16, dy: i16 },
    /// Tastiera: `mods` (1 Maiusc, 2 Ctrl, 4 Alt, 8 Cmd), `key` speciale (1 Invio, 2 Cancella, 3 Tab, 4 Esc,
    /// 5 Spazio, 6..=9 frecce su/giù/sinistra/destra, 10 Canc avanti, 11 Inizio, 12 Fine, 13 Pag su, 14 Pag giù,
    /// 15..=26 F1–F12, 27 copia, 28 incolla, 29 cerca nel computer, 30 fotografa lo schermo, 31 Ins) oppure `0` con testo UTF-8 in `text`.
    Key { mods: u8, key: u8, text: String },
}

pub const MOD_SHIFT: u8 = 1;
pub const MOD_CTRL: u8 = 2;
pub const MOD_ALT: u8 = 4;
pub const MOD_META: u8 = 8;
pub const MAX_SPECIAL_KEY: u8 = 31;
pub const MAX_TEXT: usize = 128;

/// Stato del controller. Levette ±32767 con la y positiva in basso, grilletti 0–255.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Pad {
    pub buttons: u16,
    pub lx: i16,
    pub ly: i16,
    pub rx: i16,
    pub ry: i16,
    pub lt: u8,
    pub rt: u8,
}

pub const MAX_FINGERS: usize = 5;

struct Reader<'a>(&'a [u8]);
impl Reader<'_> {
    fn u8(&mut self) -> Option<u8> {
        let (a, b) = self.0.split_first()?;
        self.0 = b;
        Some(*a)
    }
    fn u16(&mut self) -> Option<u16> {
        Some(u16::from_le_bytes([self.u8()?, self.u8()?]))
    }
    fn i16(&mut self) -> Option<i16> {
        Some(self.u16()? as i16)
    }
}

/// (orologio del telefono in ms, comando)
pub fn read_input(b: &[u8]) -> Option<(u32, Input)> {
    let mut r = Reader(b);
    let t = r.u16()? as u32 | (r.u16()? as u32) << 16;
    let input = match r.u8()? {
        0 => Input::Bye,
        1 => {
            let (w, h, buttons, n) = (r.u16()?, r.u16()?, r.u8()?, r.u8()? as usize);
            if n > MAX_FINGERS || w < 1000 || h < 1000 {
                return None;
            }
            let mut fingers = Vec::with_capacity(n);
            for _ in 0..n {
                fingers.push(Finger { id: r.u16()?, x: r.u16()?.min(w), y: r.u16()?.min(h) });
            }
            Input::Touch { w, h, buttons, fingers }
        }
        2 => Input::Pad(Pad {
            buttons: r.u16()?,
            lx: r.i16()?,
            ly: r.i16()?,
            rx: r.i16()?,
            ry: r.i16()?,
            lt: r.u8()?,
            rt: r.u8()?,
        }),
        3 => Input::Remote { buttons: r.u8()?, keys: r.u16()?, dx: r.i16()?, dy: r.i16()? },
        4 => {
            let (mods, key, len) = (r.u8()? & 0x0f, r.u8()?, r.u8()? as usize);
            if key > MAX_SPECIAL_KEY || len > MAX_TEXT || r.0.len() < len {
                return None;
            }
            let text = std::str::from_utf8(&r.0[..len]).ok()?.to_string();
            if key == 0 && text.is_empty() {
                return None;
            }
            Input::Key { mods, key, text }
        }
        _ => return None,
    };
    Some((t, input))
}

/// Il gruppo dell'app via Bluetooth: orologio, 5, poi per ogni comando la lunghezza e il comando col suo orologio. Uno sbagliato si salta.
pub fn read_group(b: &[u8]) -> Option<(u32, Vec<(u32, Input)>)> {
    let (clock, mut rest) = (u32::from_le_bytes(b.get(..4)?.try_into().ok()?), b.get(5..)?);
    if b[4] != 5 {
        return None;
    }
    let mut out = Vec::new();
    while let Some((&n, r)) = rest.split_first() {
        out.extend(read_input(r.get(..n as usize)?));
        rest = &r[n as usize..];
    }
    Some((clock, out))
}

pub fn write_input(t: u32, i: &Input) -> Vec<u8> {
    let mut b = t.to_le_bytes().to_vec();
    match i {
        Input::Bye => b.push(0),
        Input::Touch { w, h, buttons, fingers } => {
            b.push(1);
            b.extend_from_slice(&w.to_le_bytes());
            b.extend_from_slice(&h.to_le_bytes());
            b.push(*buttons);
            b.push(fingers.len() as u8);
            for f in fingers {
                for v in [f.id, f.x, f.y] {
                    b.extend_from_slice(&v.to_le_bytes());
                }
            }
        }
        Input::Pad(p) => {
            b.push(2);
            b.extend_from_slice(&p.buttons.to_le_bytes());
            for v in [p.lx, p.ly, p.rx, p.ry] {
                b.extend_from_slice(&v.to_le_bytes());
            }
            b.extend_from_slice(&[p.lt, p.rt]);
        }
        Input::Remote { buttons, keys, dx, dy } => {
            b.extend_from_slice(&[3, *buttons]);
            b.extend_from_slice(&keys.to_le_bytes());
            b.extend_from_slice(&dx.to_le_bytes());
            b.extend_from_slice(&dy.to_le_bytes());
        }
        Input::Key { mods, key, text } => {
            let bytes = text.as_bytes();
            let len = bytes.len().min(MAX_TEXT);
            b.extend_from_slice(&[4, mods & 0x0f, *key, len as u8]);
            b.extend_from_slice(&bytes[..len]);
        }
    }
    b
}

/// Risposta al telefono: eco del suo orologio (per misurare il ritardo) e vibrazione chiesta dal gioco.
pub fn write_reply(echo: u32, rumble: (u16, u16)) -> Vec<u8> {
    let mut b = echo.to_le_bytes().to_vec();
    b.extend_from_slice(&rumble.0.to_le_bytes());
    b.extend_from_slice(&rumble.1.to_le_bytes());
    b
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handshake_and_replay() {
        let (key, cr, sr) = ([7u8; 32], [1u8; 16], [2u8; 16]);
        assert_eq!(read_hello(&key, &hello(&key, &cr)), Some(cr));
        assert_eq!(read_hello(&[8; 32], &hello(&key, &cr)), None);
        assert_eq!(read_welcome(&key, &cr, &welcome(&key, &cr, &sr, "legion")), Some(sr));
        assert_eq!(read_welcome(&key, &[9; 16], &welcome(&key, &cr, &sr, "legion")), None);
        let (mut phone, mut pc) = (Channel::new(&key, &cr, &sr, false), Channel::new(&key, &cr, &sr, true));
        let (a, b) = (phone.seal(b"uno"), phone.seal(b"due"));
        assert_eq!(pc.open(&b).as_deref(), Some(&b"due"[..]));
        assert_eq!(pc.open(&b), None, "ripetuto");
        assert_eq!(pc.open(&a), None, "arrivato in ritardo");
        let mut c = phone.seal(b"tre");
        *c.last_mut().unwrap() ^= 1;
        assert_eq!(pc.open(&c), None, "alterato");
        assert_eq!(phone.open(&pc.seal(b"eco")).as_deref(), Some(&b"eco"[..]));
    }

    #[test]
    fn input_round_trip() {
        let fingers = vec![Finger { id: 3, x: 100, y: 200 }, Finger { id: 4, x: 15000, y: 7000 }];
        for i in [
            Input::Bye,
            Input::Touch { w: 15400, h: 7100, buttons: 1, fingers },
            Input::Remote { buttons: 1, keys: 0x401, dx: -300, dy: 7 },
            Input::Pad(Pad { buttons: 0x8001, lx: -32767, ly: 5, rx: 0, ry: 32767, lt: 255, rt: 1 }),
            Input::Key { mods: 0, key: 0, text: "è un film!".into() },
            Input::Key { mods: MOD_META, key: 3, text: String::new() },
            Input::Key { mods: 0, key: MAX_SPECIAL_KEY, text: String::new() },
        ] {
            assert_eq!(read_input(&write_input(77, &i)), Some((77, i)));
        }
    }

    #[test]
    fn rubbish_never_panics() {
        for n in 0..40 {
            for v in [0u8, 1, 2, 255] {
                let b = vec![v; n];
                let _ = (read_input(&b), read_hello(&[0; 32], &b), read_welcome(&[0; 32], &[v; 16], &b));
                let _ = Channel::new(&[0; 32], &[0; 16], &[0; 16], true).open(&b);
            }
        }
    }
}
