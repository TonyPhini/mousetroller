//! Chi è collegato e cosa manda. Niente rete qui dentro: entrano byte, escono risposte e comandi.

use crate::protocol::*;
use std::collections::VecDeque;
use std::time::{Duration, Instant};

/// Un collegamento WebSocket.
pub type Conn = u64;

/// Senza pacchetti per questo tempo si rilascia tutto: il telefono ne manda almeno 30 al secondo.
pub const SILENCE: Duration = Duration::from_millis(400);
const REPLY_EVERY: Duration = Duration::from_millis(100);
const MAX_PENDING: usize = 8;

struct Active {
    channel: Channel,
    addr: Conn,
    heard: Instant,
    replied: Option<Instant>,
    clock: u32,
}

pub struct Sessions {
    key: Key,
    name: String,
    pending: VecDeque<Channel>,
    active: Option<Active>,
    pub rumble: (u16, u16),
}

#[derive(Debug, PartialEq)]
pub enum Out {
    Send(Vec<u8>, Conn),
    Connected(Conn),
    Lost,
    Input(Input),
}

impl Sessions {
    pub fn new(key: Key, name: String) -> Self {
        Sessions { key, name, pending: VecDeque::new(), active: None, rumble: (0, 0) }
    }

    pub fn receive(&mut self, p: &[u8], from: Conn, now: Instant, random: impl FnOnce() -> [u8; 16]) -> Vec<Out> {
        if let Some(cr) = read_hello(&self.key, p) {
            // Un HELLO registrato e ripetuto non scalza chi è collegato: la sessione nuova vale solo dal primo DATA valido.
            let sr = random();
            if self.pending.len() == MAX_PENDING {
                self.pending.pop_front();
            }
            self.pending.push_back(Channel::new(&self.key, &cr, &sr, true));
            return vec![Out::Send(welcome(&self.key, &cr, &sr, &self.name), from)];
        }
        let mut out = Vec::new();
        let body = match self.active.as_mut().and_then(|a| a.channel.open(p)) {
            Some(b) => b,
            None => {
                let Some((i, b)) = self.pending.iter_mut().enumerate().find_map(|(i, c)| c.open(p).map(|b| (i, b))) else {
                    return out;
                };
                if self.active.take().is_some() {
                    out.push(Out::Lost);
                }
                let channel = self.pending.remove(i).expect("indice appena trovato");
                self.active = Some(Active { channel, addr: from, heard: now, replied: None, clock: 0 });
                out.push(Out::Connected(from));
                b
            }
        };
        let a = self.active.as_mut().expect("c'è una sessione");
        (a.addr, a.heard) = (from, now);
        if let Some((clock, input)) = read_input(&body) {
            a.clock = clock;
            let bye = input == Input::Bye;
            out.push(Out::Input(input));
            if bye {
                self.active = None;
                out.push(Out::Lost);
            } else if a.replied.is_none_or(|t| now - t >= REPLY_EVERY) {
                out.extend(self.reply(now));
            }
        }
        out
    }

    /// Da chiamare anche subito, quando il gioco cambia la vibrazione.
    pub fn reply(&mut self, now: Instant) -> Option<Out> {
        let a = self.active.as_mut()?;
        a.replied = Some(now);
        Some(Out::Send(a.channel.seal(&write_reply(a.clock, self.rumble)), a.addr))
    }

    /// Un messaggio per il telefono collegato, oltre alle risposte (che sono lunghe 8 byte).
    pub fn tell(&mut self, body: &[u8]) -> Option<Out> {
        let a = self.active.as_mut()?;
        Some(Out::Send(a.channel.seal(body), a.addr))
    }

    /// Il telefono ha chiuso la pagina: si rilascia subito, senza aspettare il silenzio.
    pub fn gone(&mut self, conn: Conn) -> Option<Out> {
        self.active.take_if(|a| a.addr == conn).map(|_| Out::Lost)
    }

    pub fn tick(&mut self, now: Instant) -> Option<Out> {
        if now - self.active.as_ref()?.heard < SILENCE {
            return None;
        }
        self.active = None;
        Some(Out::Lost)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: Key = [5; 32];

    fn connect(s: &mut Sessions, n: u8, now: Instant) -> Channel {
        let from = addr();
        let out = s.receive(&hello(&KEY, &[n; 16]), from, now, || [n + 100; 16]);
        let Out::Send(w, _) = &out[0] else { panic!() };
        Channel::new(&KEY, &[n; 16], &read_welcome(&KEY, &[n; 16], w).unwrap(), false)
    }
    fn addr() -> Conn {
        7
    }
    fn pad() -> Vec<u8> {
        write_input(42, &Input::Pad(Pad { buttons: 1, ..Pad::default() }))
    }

    #[test]
    fn connect_play_and_fall_silent() {
        let (mut s, t) = (Sessions::new(KEY, "pc".into()), Instant::now());
        let mut phone = connect(&mut s, 1, t);
        let out = s.receive(&phone.seal(&pad()), addr(), t, || unreachable!());
        assert!(matches!(out[0], Out::Connected(_)) && matches!(out[1], Out::Input(Input::Pad(_))));
        let Out::Send(reply, _) = &out[2] else { panic!() };
        assert_eq!(phone.open(reply).unwrap()[..4], 42u32.to_le_bytes());
        assert_eq!(s.tick(t + SILENCE / 2), None);
        assert_eq!(s.tick(t + SILENCE), Some(Out::Lost));
        assert_eq!(s.tick(t + SILENCE), None);
        let mut phone = connect(&mut s, 3, t);
        s.receive(&phone.seal(&pad()), addr(), t, || unreachable!());
        assert_eq!((s.gone(8), s.gone(7)), (None, Some(Out::Lost)));
    }

    #[test]
    fn replayed_hello_does_not_steal_the_session() {
        let (mut s, t) = (Sessions::new(KEY, "pc".into()), Instant::now());
        let mut phone = connect(&mut s, 1, t);
        s.receive(&phone.seal(&pad()), addr(), t, || unreachable!());
        for _ in 0..50 {
            let out = s.receive(&hello(&KEY, &[1; 16]), addr(), t, || [9; 16]);
            assert!(matches!(out[..], [Out::Send(..)]));
        }
        let out = s.receive(&phone.seal(&pad()), addr(), t, || unreachable!());
        assert!(matches!(out[0], Out::Input(_)), "il telefono vero continua");
    }

    #[test]
    fn wrong_key_is_ignored() {
        let mut s = Sessions::new(KEY, "pc".into());
        assert!(s.receive(&hello(&[6; 32], &[1; 16]), addr(), Instant::now(), || unreachable!()).is_empty());
    }

    #[test]
    fn second_phone_takes_over_after_release() {
        let (mut s, t) = (Sessions::new(KEY, "pc".into()), Instant::now());
        let mut a = connect(&mut s, 1, t);
        s.receive(&a.seal(&pad()), addr(), t, || unreachable!());
        let mut b = connect(&mut s, 2, t);
        let out = s.receive(&b.seal(&pad()), addr(), t, || unreachable!());
        assert!(out[0] == Out::Lost && matches!(out[1], Out::Connected(_)));
        assert!(s.receive(&a.seal(&pad()), addr(), t, || unreachable!()).is_empty());
    }
}
