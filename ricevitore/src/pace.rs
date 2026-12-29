//! Il Bluetooth porta poche decine di messaggi al secondo: l'app ne mette più d'uno in un gruppo, ognuno col suo orologio. Qui si rimettono
//! al loro passo, così il puntatore non va a scatti e un tasto toccato in fretta dura quanto è durato sotto il dito.

use crate::protocol::Input;
use std::collections::VecDeque;
use std::time::{Duration, Instant};

/// Quanto si può aspettare in più per restare al passo.
const MOST: Duration = Duration::from_millis(50);

#[derive(Default)]
pub struct Pace {
    queue: VecDeque<(Instant, Input)>,
    /// un orologio del telefono e il momento di qui a cui corrisponde
    anchor: Option<(u32, Instant)>,
}

impl Pace {
    /// `group`: comandi in ordine, con l'orologio del telefono in microsecondi.
    pub fn push(&mut self, group: Vec<(u32, Input)>, now: Instant) {
        let Some(&(first, _)) = group.first() else { return };
        let since = |a: u32, b: u32| Duration::from_micros((b.wrapping_sub(a) as i32).max(0) as u64);
        // chi arriva in ritardo parte subito e sposta avanti gli altri; se c'è margine se ne toglie un po' alla volta
        let early = self.anchor.map_or(Duration::ZERO, |(c, at)| (at + since(c, first)).saturating_duration_since(now));
        let start = now + (early * 7 / 10).min(MOST);
        self.anchor = Some((first, start));
        let mut last = self.queue.back().map_or(now, |q| q.0);
        for (t, input) in group {
            last = last.max(start + since(first, t).min(Duration::from_millis(400))).min(now + Duration::from_millis(500));
            self.queue.push_back((last, input));
        }
    }
    /// Il prossimo comando da eseguire adesso.
    pub fn due(&mut self, now: Instant) -> Option<Input> {
        self.queue.pop_front_if(|q| q.0 <= now).map(|q| q.1)
    }
    pub fn wait(&self, now: Instant) -> Option<Duration> {
        self.queue.front().map(|q| q.0.saturating_duration_since(now))
    }
    /// Collegamento finito: quello che resta si esegue subito.
    pub fn finish(&mut self) -> Vec<Input> {
        self.anchor = None;
        self.queue.drain(..).map(|q| q.1).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const MS: Duration = Duration::from_millis(1);

    fn key(n: u8) -> Input {
        Input::Key { mods: 0, key: n, text: String::new() }
    }
    fn play(p: &mut Pace, from: Instant, ms: u32) -> Vec<(u32, Input)> {
        (0..ms).flat_map(|t| std::iter::from_fn(|| p.due(from + MS * t)).map(|i| (t, i)).collect::<Vec<_>>()).collect()
    }

    #[test]
    fn a_group_keeps_its_rhythm_and_its_order() {
        let (mut p, t) = (Pace::default(), Instant::now());
        // l'orologio del telefono fa il giro proprio in mezzo
        p.push(vec![(u32::MAX - 4_999, key(1)), (5_000, key(2)), (15_000, key(3))], t);
        assert_eq!(p.wait(t), Some(Duration::ZERO));
        assert_eq!(play(&mut p, t, 40), [(0, key(1)), (10, key(2)), (20, key(3))]);
        assert_eq!(p.wait(t), None);
    }

    #[test]
    fn a_late_group_starts_at_once_and_an_early_one_waits_a_little() {
        let (mut p, t) = (Pace::default(), Instant::now());
        p.push(vec![(0, key(1))], t);
        p.push(vec![(10_000, key(2))], t + MS * 90); // 80 ms di ritardo
        assert_eq!(p.due(t + MS * 90), Some(key(1)));
        assert_eq!(p.due(t + MS * 90), Some(key(2)));
        p.push(vec![(110_000, key(3))], t + MS * 100); // il ritardo è finito: 90 ms di margine, ne aspetta al massimo 50
        assert_eq!(p.due(t + MS * 149), None);
        assert_eq!(p.due(t + MS * 150), Some(key(3)));
    }

    #[test]
    fn nothing_is_lost_when_the_link_ends() {
        let (mut p, t) = (Pace::default(), Instant::now());
        p.push(vec![(0, key(1)), (30_000, key(2))], t);
        assert_eq!(p.finish(), [key(1), key(2)]);
        assert_eq!(p.wait(t), None);
    }
}
