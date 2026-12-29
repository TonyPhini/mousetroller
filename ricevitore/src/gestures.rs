//! Gesti del trackpad per macOS, dove un touchpad virtuale non si può creare. Su Linux li riconosce il sistema.
//! Imitano il Magic Trackpad con «Tocca per fare clic»: il telefono non sente la pressione, quindi il clic premuto
//! è il doppio tocco tenuto (come «Trascina con doppio tocco»), e il clic deciso (Force Touch) lo segnala la pagina.

use crate::protocol::Finger;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Phase {
    Began,
    Changed,
    Ended,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Action {
    /// millimetri e velocità in mm/s
    Move { dx: f64, dy: f64, speed: f64 },
    /// millimetri, con le dita sul vetro
    Scroll { dx: f64, dy: f64, phase: Phase },
    /// millimetri, dopo che le dita si sono staccate: lo scorrimento continua per inerzia
    Momentum { dx: f64, dy: f64, phase: Phase },
    /// pizzico: variazione relativa della distanza fra le dita (0,1 = +10 %)
    Zoom { scale: f64, phase: Phase },
    /// gradi, positivi in senso antiorario come sul Mac
    Rotate { degrees: f64, phase: Phase },
    /// doppio tocco con due dita
    SmartZoom,
    /// clic deciso: «Cerca» sul Mac
    LookUp,
    /// 0 sinistro, 1 destro, 2 centrale
    Button { button: u8, down: bool },
    Swipe { dx: i8, dy: i8 },
}

/// Bit della pagina: clic deciso (Force Touch).
pub const FORCE: u8 = 1 << 3;

const TAP_TIME: Duration = Duration::from_millis(250);
const TAP_TRAVEL: f64 = 2.0;
/// Dopo un tocco si aspetta un attimo: se il dito torna giù è un trascinamento o un doppio clic.
const TAP_WAIT: Duration = Duration::from_millis(200);
/// Doppio tocco con due dita = zoom intelligente; così il tasto destro arriva con questo ritardo.
const TWO_TAP_WAIT: Duration = Duration::from_millis(280);
const SWIPE_TRAVEL: f64 = 12.0;
/// Millimetri di movimento con due dita prima di decidere fra scorrimento e pizzico/rotazione.
const DECIDE: f64 = 1.5;
/// Inerzia: la velocità si dimezza in circa 0,25 s; sotto 8 mm/s si ferma.
const GLIDE: f64 = 0.36;
const GLIDE_MIN: f64 = 8.0;

#[derive(Clone, Copy, PartialEq)]
enum Two {
    Undecided,
    Scroll,
    Zoom,
}

struct Contact {
    start: Instant,
    most: usize,
    travel: f64,
    swipe: (f64, f64),
    swiped: bool,
    /// due dita: quanto ci si è spostati, allargati e girati prima di decidere
    two: Two,
    pan: f64,
    spread: f64,
    turn: f64,
}

#[derive(Default)]
pub struct Gestures {
    last: Vec<Finger>,
    moved: Option<Instant>,
    contact: Option<Contact>,
    scrolling: bool,
    zooming: bool,
    /// velocità dello scorrimento, mm/s, per l'inerzia
    velocity: (f64, f64),
    glide: Option<((f64, f64), Instant, bool)>,
    /// tocco appena fatto, in attesa di sapere se ne arriva un altro: (dita, quando)
    pending: Option<(usize, Instant)>,
    dragging: bool,
    buttons: u8,
}

fn pair(f: &[Finger]) -> Option<(f64, f64)> {
    let [a, b] = f else { return None };
    let (dx, dy) = ((b.x as f64 - a.x as f64) / 100.0, (b.y as f64 - a.y as f64) / 100.0);
    Some((dx.hypot(dy), dy.atan2(dx)))
}

impl Gestures {
    pub fn update(&mut self, buttons: u8, fingers: &[Finger], now: Instant) -> Vec<Action> {
        let mut out = Vec::new();
        let same: Vec<(f64, f64)> = fingers
            .iter()
            .filter_map(|f| self.last.iter().find(|l| l.id == f.id).map(|l| ((f.x as f64 - l.x as f64) / 100.0, (f.y as f64 - l.y as f64) / 100.0)))
            .collect();
        let n = fingers.len();
        let steady = n == self.last.len() && same.len() == n;
        self.glide(n > 0, now, &mut out);
        if !steady || n != 2 {
            self.end_two(&mut out, now);
        }
        self.expire(now, &mut out);
        if n > 0 {
            if self.contact.is_none() {
                // il dito torna giù subito dopo un tocco: clic premuto, per trascinare (o secondo clic di un doppio clic)
                if n == 1 && matches!(self.pending, Some((1, t)) if now - t < TAP_WAIT) {
                    self.pending = None;
                    self.dragging = true;
                    out.push(Action::Button { button: 0, down: true });
                }
            }
            let c = self.contact.get_or_insert(Contact { start: now, most: 0, travel: 0.0, swipe: (0.0, 0.0), swiped: false, two: Two::Undecided, pan: 0.0, spread: 0.0, turn: 0.0 });
            c.most = c.most.max(n);
            let k = same.len().max(1) as f64;
            let (dx, dy) = same.iter().fold((0.0, 0.0), |a, d| (a.0 + d.0 / k, a.1 + d.1 / k));
            let way = dx.hypot(dy);
            let dt = self.moved.map_or(0.016, |t| (now - t).as_secs_f64()).clamp(0.004, 0.05);
            if steady {
                c.travel += way;
                match n {
                    1 if way > 0.0 => {
                        self.moved = Some(now);
                        out.push(Action::Move { dx, dy, speed: way / dt });
                    }
                    2 => {
                        let (Some((d1, a1)), Some((d0, a0))) = (pair(fingers), pair(&self.last)) else { return out };
                        let turn = (a1 - a0 + std::f64::consts::PI).rem_euclid(std::f64::consts::TAU) - std::f64::consts::PI;
                        let (grow, arc) = (d1 - d0, turn * d1 / 2.0);
                        if c.two == Two::Undecided {
                            (c.pan, c.spread, c.turn) = (c.pan + way, c.spread + grow, c.turn + arc);
                            if c.pan.max(c.spread.abs()).max(c.turn.abs()) > DECIDE {
                                // le dita si allontanano o girano più di quanto si spostino insieme: pizzico o rotazione
                                c.two = if c.spread.abs().max(c.turn.abs()) > 0.8 * c.pan { Two::Zoom } else { Two::Scroll };
                            }
                        }
                        if way > 0.0 || grow != 0.0 || turn != 0.0 {
                            self.moved = Some(now);
                        }
                        match c.two {
                            Two::Scroll if way > 0.0 => {
                                let phase = if self.scrolling { Phase::Changed } else { Phase::Began };
                                self.scrolling = true;
                                let v = (dx / dt, dy / dt);
                                self.velocity = (0.6 * v.0 + 0.4 * self.velocity.0, 0.6 * v.1 + 0.4 * self.velocity.1);
                                out.push(Action::Scroll { dx, dy, phase });
                            }
                            Two::Zoom if grow != 0.0 || turn != 0.0 => {
                                let phase = if self.zooming { Phase::Changed } else { Phase::Began };
                                self.zooming = true;
                                out.push(Action::Zoom { scale: if d0 > 0.0 { grow / d0 } else { 0.0 }, phase });
                                out.push(Action::Rotate { degrees: -turn.to_degrees(), phase });
                            }
                            _ => {}
                        }
                    }
                    3.. if way > 0.0 => {
                        self.moved = Some(now);
                        c.swipe = (c.swipe.0 + dx, c.swipe.1 + dy);
                        let (x, y) = c.swipe;
                        if !c.swiped && x.hypot(y) > SWIPE_TRAVEL {
                            c.swiped = true;
                            out.push(if x.abs() > y.abs() { Action::Swipe { dx: x.signum() as i8, dy: 0 } } else { Action::Swipe { dx: 0, dy: y.signum() as i8 } });
                        }
                    }
                    _ => {}
                }
            }
        } else if let Some(c) = self.contact.take() {
            self.moved = None;
            let tap = now - c.start < TAP_TIME && c.travel < TAP_TRAVEL && c.two == Two::Undecided && c.most <= 3 && self.buttons == 0 && buttons == 0;
            if self.dragging {
                self.dragging = false;
                out.push(Action::Button { button: 0, down: false });
                if tap {
                    // tocco, tocco: era un doppio clic
                    out.extend([Action::Button { button: 0, down: true }, Action::Button { button: 0, down: false }]);
                }
            } else if tap {
                match c.most {
                    1 => self.pending = Some((1, now)),
                    2 if matches!(self.pending, Some((2, t)) if now - t < TWO_TAP_WAIT + TAP_TIME) => {
                        self.pending = None;
                        out.push(Action::SmartZoom);
                    }
                    2 => self.pending = Some((2, now)),
                    _ => out.extend([Action::Button { button: 2, down: true }, Action::Button { button: 2, down: false }]),
                }
            }
        }
        for b in 0..3 {
            let mask = 1 << b;
            if (buttons ^ self.buttons) & mask != 0 {
                let down = buttons & mask != 0;
                if down {
                    self.pending = None;
                    if b == 0 && std::mem::take(&mut self.dragging) {
                        out.push(Action::Button { button: 0, down: false });
                    }
                }
                out.push(Action::Button { button: b, down });
            }
        }
        if buttons & FORCE != 0 && self.buttons & FORCE == 0 {
            // il Force Touch arriva col dito fermo dopo un doppio tocco: niente trascinamento
            if std::mem::take(&mut self.dragging) {
                out.push(Action::Button { button: 0, down: false });
            }
            out.push(Action::LookUp);
        }
        self.buttons = buttons;
        self.last = fingers.to_vec();
        out
    }

    /// Il tocco in attesa diventa un clic quando è chiaro che non ne segue un altro.
    fn expire(&mut self, now: Instant, out: &mut Vec<Action>) {
        let Some((n, t)) = self.pending else { return };
        if now - t >= if n == 1 { TAP_WAIT } else { TWO_TAP_WAIT } {
            self.pending = None;
            let button = n as u8 - 1;
            out.extend([Action::Button { button, down: true }, Action::Button { button, down: false }]);
        }
    }

    fn end_two(&mut self, out: &mut Vec<Action>, now: Instant) {
        if std::mem::take(&mut self.zooming) {
            out.push(Action::Zoom { scale: 0.0, phase: Phase::Ended });
            out.push(Action::Rotate { degrees: 0.0, phase: Phase::Ended });
        }
        if std::mem::take(&mut self.scrolling) {
            out.push(Action::Scroll { dx: 0.0, dy: 0.0, phase: Phase::Ended });
            // dita staccate mentre scorrevano ancora: si continua per inerzia, come sul Mac
            let fresh = self.moved.is_some_and(|t| now - t < Duration::from_millis(60));
            if fresh && self.velocity.0.hypot(self.velocity.1) > 4.0 * GLIDE_MIN {
                self.glide = Some((self.velocity, now, false));
            }
        }
        self.velocity = (0.0, 0.0);
    }

    fn glide(&mut self, touching: bool, now: Instant, out: &mut Vec<Action>) {
        let Some((v, t, started)) = self.glide else { return };
        let dt = (now - t).as_secs_f64();
        let v = (v.0 * (-dt / GLIDE).exp(), v.1 * (-dt / GLIDE).exp());
        if touching || v.0.hypot(v.1) < GLIDE_MIN {
            // le dita che tornano sul vetro fermano lo scorrimento, come sul Mac
            self.glide = None;
            if started {
                out.push(Action::Momentum { dx: 0.0, dy: 0.0, phase: Phase::Ended });
            }
            return;
        }
        if dt <= 0.0 {
            return;
        }
        self.glide = Some((v, now, true));
        out.push(Action::Momentum { dx: v.0 * dt, dy: v.1 * dt, phase: if started { Phase::Changed } else { Phase::Began } });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(steps: &[(u64, &[(u16, u16, u16)])]) -> Vec<Action> {
        let (mut g, t) = (Gestures::default(), Instant::now());
        steps
            .iter()
            .flat_map(|(ms, f)| {
                let f: Vec<Finger> = f.iter().map(|&(id, x, y)| Finger { id, x, y }).collect();
                g.update(0, &f, t + Duration::from_millis(*ms))
            })
            .collect()
    }
    fn click(button: u8) -> Vec<Action> {
        vec![Action::Button { button, down: true }, Action::Button { button, down: false }]
    }
    const NONE: &[(u16, u16, u16)] = &[];

    #[test]
    fn taps() {
        assert_eq!(run(&[(0, &[(1, 500, 500)]), (90, NONE)]), vec![], "il clic aspetta un attimo");
        assert_eq!(run(&[(0, &[(1, 500, 500)]), (90, NONE), (300, NONE)]), click(0));
        let two = run(&[(0, &[(1, 500, 500)]), (20, &[(1, 500, 500), (2, 900, 500)]), (90, &[(2, 900, 500)]), (110, NONE), (420, NONE)]);
        assert_eq!(two, click(1));
        assert_eq!(run(&[(0, &[(1, 500, 500)]), (400, NONE), (700, NONE)]), vec![], "tenuto a lungo non è un clic");
        let three = [(1, 500, 500), (2, 900, 500), (3, 1300, 500)];
        assert_eq!(run(&[(0, &three), (90, NONE)]), click(2));
    }

    #[test]
    fn double_tap_drags_or_double_clicks() {
        let d = run(&[(0, &[(1, 500, 500)]), (80, NONE), (150, &[(2, 500, 500)]), (170, &[(2, 900, 500)]), (500, &[(2, 1300, 500)]), (520, NONE)]);
        assert_eq!(d.first(), Some(&Action::Button { button: 0, down: true }));
        assert!(d.iter().any(|a| matches!(a, Action::Move { .. })));
        assert_eq!(d.last(), Some(&Action::Button { button: 0, down: false }), "{d:?}");
        assert_eq!(d.iter().filter(|a| matches!(a, Action::Button { .. })).count(), 2, "trascinamento, non doppio clic");
        let dbl = run(&[(0, &[(1, 500, 500)]), (80, NONE), (150, &[(2, 500, 500)]), (220, NONE), (600, NONE)]);
        assert_eq!(dbl, [click(0), click(0)].concat());
    }

    #[test]
    fn two_finger_double_tap_is_smart_zoom() {
        let two = |id| [(id, 500, 500), (id + 1, 900, 500)];
        let s = run(&[(0, &two(1)), (80, NONE), (180, &two(3)), (250, NONE), (700, NONE)]);
        assert_eq!(s, vec![Action::SmartZoom]);
    }

    #[test]
    fn move_scroll_and_swipe() {
        let m = run(&[(0, &[(1, 500, 500)]), (16, &[(1, 700, 500)]), (32, &[(1, 700, 500)]), (48, NONE)]);
        assert!(matches!(m[..], [Action::Move { dx, dy, .. }] if dx == 2.0 && dy == 0.0), "{m:?}");
        let s = run(&[(0, &[(1, 500, 500), (2, 900, 500)]), (16, &[(1, 500, 700), (2, 900, 700)]), (32, &[(1, 500, 900), (2, 900, 900)]), (48, &[(1, 500, 900), (2, 900, 900)]), (500, NONE)]);
        let phases: Vec<Phase> = s.iter().filter_map(|a| if let Action::Scroll { phase, .. } = a { Some(*phase) } else { None }).collect();
        assert_eq!(phases, [Phase::Began, Phase::Changed, Phase::Ended]);
        let three = |y| [(1, 500, y), (2, 900, y), (3, 1300, y)];
        let w = run(&[(0, &three(5000)), (16, &three(4000)), (32, &three(3000)), (48, &three(2000)), (64, NONE)]);
        assert_eq!(w, vec![Action::Swipe { dx: 0, dy: -1 }], "una volta sola");
    }

    #[test]
    fn flick_glides_and_stops() {
        let two = |y| [(1, 500, y), (2, 900, y)];
        let mut steps: Vec<(u64, Vec<(u16, u16, u16)>)> = (0..6).map(|i| (16 * i, two(5000 - 400 * i as u16).to_vec())).collect();
        steps.extend((0..60).map(|i| (96 + 28 * i, vec![])));
        let steps: Vec<(u64, &[(u16, u16, u16)])> = steps.iter().map(|(t, f)| (*t, &f[..])).collect();
        let a = run(&steps);
        let glide: Vec<&Action> = a.iter().filter(|a| matches!(a, Action::Momentum { .. })).collect();
        assert!(matches!(glide.first(), Some(Action::Momentum { phase: Phase::Began, dy, .. }) if *dy < 0.0), "{a:?}");
        assert!(matches!(glide.last(), Some(Action::Momentum { phase: Phase::Ended, .. })), "si ferma da solo");
        assert!(glide.len() > 10);
    }

    #[test]
    fn pinch_and_turn() {
        let p = run(&[(0, &[(1, 5000, 3000), (2, 6000, 3000)]), (16, &[(1, 4800, 3000), (2, 6200, 3000)]), (32, &[(1, 4600, 3000), (2, 6400, 3000)]), (48, NONE)]);
        assert!(p.iter().any(|a| matches!(a, Action::Zoom { scale, phase: Phase::Began } if *scale > 0.0)), "{p:?}");
        assert!(!p.iter().any(|a| matches!(a, Action::Scroll { .. })), "un pizzico non scorre");
        let quick = run(&[(0, &[(1, 5000, 3000), (2, 6000, 3000)]), (16, &[(1, 4900, 3000), (2, 6100, 3000)]), (32, &[(1, 4800, 3000), (2, 6200, 3000)]), (48, NONE), (500, NONE)]);
        assert!(!quick.iter().any(|a| matches!(a, Action::Button { .. })), "un pizzico rapido non è un tocco: {quick:?}");
        // dita che girano in senso orario sullo schermo: rotazione negativa, come sul Mac
        let r = run(&[(0, &[(1, 5000, 3000), (2, 7000, 3000)]), (16, &[(1, 5000, 2800), (2, 7000, 3200)]), (32, &[(1, 5000, 2600), (2, 7000, 3400)]), (48, NONE)]);
        assert!(r.iter().any(|a| matches!(a, Action::Rotate { degrees, .. } if *degrees < -1.0)), "{r:?}");
    }

    #[test]
    fn force_press_looks_up_once() {
        let (mut g, t) = (Gestures::default(), Instant::now());
        let f = [Finger { id: 1, x: 500, y: 500 }];
        let a: Vec<Action> = [0, FORCE, FORCE, 0].iter().enumerate().flat_map(|(i, b)| g.update(*b, &f, t + Duration::from_millis(30 * i as u64))).collect();
        assert_eq!(a, vec![Action::LookUp]);
    }

    #[test]
    fn force_after_double_tap_lets_go_first() {
        let (mut g, t) = (Gestures::default(), Instant::now());
        let f = [Finger { id: 2, x: 500, y: 500 }];
        let at = |ms| t + Duration::from_millis(ms);
        let mut a = g.update(0, &[Finger { id: 1, x: 500, y: 500 }], at(0));
        a.extend(g.update(0, &[], at(80)));
        a.extend(g.update(0, &f, at(150)));
        a.extend(g.update(FORCE, &f, at(800)));
        a.extend(g.update(0, &[], at(900)));
        a.extend(g.update(0, &[], at(1300)));
        assert_eq!(a, vec![Action::Button { button: 0, down: true }, Action::Button { button: 0, down: false }, Action::LookUp]);
    }

    #[test]
    fn mouse_buttons_click_and_drag() {
        let (mut g, t) = (Gestures::default(), Instant::now());
        let at = |ms| t + Duration::from_millis(ms);
        let mut a = g.update(1, &[], at(0));
        a.extend(g.update(1, &[Finger { id: 1, x: 500, y: 500 }], at(20)));
        a.extend(g.update(1, &[Finger { id: 1, x: 800, y: 500 }], at(36)));
        a.extend(g.update(1, &[], at(52)));
        a.extend(g.update(0, &[], at(80)));
        a.extend(g.update(2, &[], at(100)));
        a.extend(g.update(0, &[], at(130)));
        assert_eq!(a.first(), Some(&Action::Button { button: 0, down: true }));
        assert!(a.iter().any(|x| matches!(x, Action::Move { dx, .. } if *dx > 2.0)));
        assert_eq!(&a[a.len() - 3..], &[Action::Button { button: 0, down: false }, Action::Button { button: 1, down: true }, Action::Button { button: 1, down: false }]);
    }
}
