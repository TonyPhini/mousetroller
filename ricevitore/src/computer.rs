//! Gli altri computer di chi lo usa: il telefono passa dall'uno all'altro con un tasto. Ogni programma tiene la chiave e gli indirizzi degli altri
//! e li dà al telefono dentro il canale cifrato; l'indirizzo di adesso lo trova chiedendo in rete (UDP, stessa porta), con gli stessi
//! HELLO e WELCOME del telefono: risponde solo chi ha la chiave giusta.

use crate::protocol::*;
use crate::web::{Inbox, Net};
use crate::{addresses, config, host_name, port, random, write_private, Res};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const FILE: &str = "computer";
const MAX_ADDRESSES: usize = 6;

#[derive(Clone, Debug, PartialEq)]
pub struct Computer {
    pub name: String,
    /// «mac» o «linux»: decide quale tastiera mostra il telefono
    pub system: String,
    pub key: Key,
    /// indirizzo:porta, per primo il più probabile
    pub addresses: Vec<String>,
}

/// Solo caratteri innocui: il nome finisce in un file a colonne e nel JSON per il telefono.
fn clean(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric() || " -_.".contains(*c)).take(24).collect::<String>().trim().to_string()
}

/// Come si chiama questo computer sul telefono: «Mac», «Legion» (dalla marca, se è un Lenovo), altrimenti il nome in rete.
pub fn name() -> String {
    if let Ok(n) = std::env::var("MT_NOME") {
        return clean(&n);
    }
    if cfg!(target_os = "macos") {
        return "Mac".into();
    }
    let dmi = |f: &str| std::fs::read_to_string(format!("/sys/class/dmi/id/{f}")).unwrap_or_default();
    let model = dmi("product_version").split_whitespace().next().map(clean).unwrap_or_default();
    if dmi("sys_vendor").trim().eq_ignore_ascii_case("lenovo") && model.len() > 2 { model } else { clean(&host_name()) }
}

pub fn system() -> String {
    std::env::var("MT_SISTEMA").unwrap_or_else(|_| if cfg!(target_os = "macos") { "mac" } else { "linux" }.into())
}

fn own_addresses() -> Vec<String> {
    addresses().unwrap_or_default().iter().map(|a| format!("{a}:{}", port())).collect()
}

/// Quello che un altro computer deve sapere di questo. Contiene la chiave: vale come una password.
pub fn card(key: &Key) -> Computer {
    Computer { name: name(), system: system(), key: *key, addresses: own_addresses() }
}

impl Computer {
    pub fn line(&self) -> String {
        [&self.name, &self.system, &URL_SAFE_NO_PAD.encode(self.key), &self.addresses.join(",")].map(String::as_str).join("\t")
    }
    pub fn read(line: &str) -> Option<Self> {
        let mut f = line.trim_end_matches(['\n', '\r']).split('\t');
        let (name, system, key, list) = (clean(f.next()?), f.next()?, f.next()?, f.next()?);
        let key: Key = URL_SAFE_NO_PAD.decode(key).ok()?.try_into().ok()?;
        let addresses: Vec<String> = list.split(',').filter(|a| a.parse::<SocketAddr>().is_ok()).take(MAX_ADDRESSES).map(String::from).collect();
        (!name.is_empty() && ["mac", "linux"].contains(&system)).then(|| Computer { name, system: system.into(), key, addresses })
    }
    fn json(&self) -> String {
        let list: Vec<String> = self.addresses.iter().map(|a| format!("\"{a}\"")).collect();
        format!("{{\"nome\":\"{}\",\"sistema\":\"{}\",\"chiave\":\"{}\",\"indirizzi\":[{}]}}", self.name, self.system, URL_SAFE_NO_PAD.encode(self.key), list.join(","))
    }
}

pub fn load() -> Vec<Computer> {
    config(FILE).ok().and_then(|p| std::fs::read_to_string(p).ok()).unwrap_or_default().lines().filter_map(Computer::read).collect()
}

fn save(list: &[Computer]) -> Res<()> {
    write_private(FILE, &list.iter().map(|c| c.line() + "\n").collect::<String>())
}

/// Aggiunge o aggiorna: lo stesso nome o la stessa chiave è lo stesso computer.
pub fn add(line: &str, own: &Key) -> Res<Computer> {
    let new = Computer::read(line).ok_or("non è la scheda di un computer: serve quella che stampa «mousetroller scheda»")?;
    if new.key == *own {
        return Err("è la scheda di questo stesso computer".into());
    }
    let mut list = load();
    list.retain(|c| c.name != new.name && c.key != new.key);
    list.push(new.clone());
    save(&list)?;
    Ok(new)
}

/// Il messaggio per il telefono: per primo il computer a cui è collegato, poi gli altri.
pub fn message(own: &Key, others: &[Computer]) -> Vec<u8> {
    let all: Vec<String> = std::iter::once(card(own)).chain(others.iter().cloned()).map(|c| c.json()).collect();
    format!("{{\"computer\":[{}]}}", all.join(",")).into_bytes()
}

/// Risponde a chi lo cerca con la chiave giusta.
pub fn answer(own: Key) {
    std::thread::spawn(move || {
        let Ok(s) = UdpSocket::bind(("0.0.0.0", port())) else { return };
        let (name, mut b) = (name(), [0u8; 256]);
        loop {
            match s.recv_from(&mut b) {
                Ok((n, from)) => {
                    if let Some(cr) = read_hello(&own, &b[..n]) {
                        let _ = s.send_to(&welcome(&own, &cr, &random(), &name), from);
                    }
                }
                Err(_) => std::thread::sleep(Duration::from_millis(200)),
            }
        }
    });
}

/// Finché il telefono è collegato tiene d'occhio dove stanno gli altri: gli indirizzi cambiano a ogni rete.
pub fn search(list: Arc<Mutex<Vec<Computer>>>, awake: Arc<AtomicBool>, inbox: Inbox) {
    std::thread::spawn(move || loop {
        if !awake.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(300));
            continue;
        }
        let known = list.lock().expect("elenco").clone();
        let mut changed = false;
        for c in &known {
            let found = find(c);
            if found.is_empty() || c.addresses.starts_with(&found) {
                continue;
            }
            let mut list = list.lock().expect("elenco");
            if let Some(c) = list.iter_mut().find(|k| k.key == c.key) {
                let old = std::mem::replace(&mut c.addresses, found);
                c.addresses.extend(old);
                let mut seen = Vec::new();
                c.addresses.retain(|a| !seen.contains(a) && { seen.push(a.clone()); true });
                c.addresses.truncate(MAX_ADDRESSES);
                changed = true;
            }
        }
        if changed {
            let _ = save(&list.lock().expect("elenco"));
            inbox.push(Net::Computers);
        }
        for _ in 0..20 {
            std::thread::sleep(Duration::from_millis(250));
            if !awake.load(Ordering::Relaxed) {
                break;
            }
        }
    });
}

/// Gli indirizzi da cui risponde, prima quelli della rete di casa: il telefono di solito non è su Tailscale.
fn find(c: &Computer) -> Vec<String> {
    let Ok(s) = UdpSocket::bind("0.0.0.0:0") else { return vec![] };
    let _ = (s.set_broadcast(true), s.set_read_timeout(Some(Duration::from_millis(100))));
    let cr = random();
    let ask = hello(&c.key, &cr);
    let known = c.addresses.iter().filter_map(|a| a.parse().ok());
    let wide = if_addrs::get_if_addrs().unwrap_or_default().into_iter().filter_map(|i| match i.addr {
        if_addrs::IfAddr::V4(v) if !v.is_loopback() => v.broadcast.map(|b| SocketAddr::new(IpAddr::V4(b), PORT)),
        _ => None,
    });
    for to in known.chain(wide) {
        let _ = s.send_to(&ask, to);
    }
    let (start, mut b, mut out) = (Instant::now(), [0u8; 256], Vec::<SocketAddr>::new());
    while start.elapsed() < Duration::from_millis(500) {
        if let Ok((n, from)) = s.recv_from(&mut b) {
            if read_welcome(&c.key, &cr, &b[..n]).is_some() && !out.contains(&from) {
                out.push(from);
            }
        }
    }
    out.sort_by_key(|a| match a.ip() {
        IpAddr::V4(v) => tailscale(v) as u8,
        IpAddr::V6(_) => 2,
    });
    out.iter().map(|a| a.to_string()).collect()
}

/// 100.64.0.0/10
fn tailscale(a: Ipv4Addr) -> bool {
    a.octets()[0] == 100 && a.octets()[1] & 0xc0 == 64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn card_round_trip() {
        let c = Computer { name: "Legion".into(), system: "linux".into(), key: [7; 32], addresses: vec!["192.168.1.15:47821".into(), "100.94.1.2:47821".into()] };
        assert_eq!(Computer::read(&(c.line() + "\n")), Some(c.clone()));
        assert_eq!(Computer::read("http://192.168.1.15:47821/#chiave"), None);
        assert_eq!(Computer::read(&c.line().replace("linux", "amiga")), None);
        let m = String::from_utf8(message(&[1; 32], &[c])).unwrap();
        assert!(m.starts_with("{\"computer\":[{\"nome\":\"") && m.contains("\"indirizzi\":[\"192.168.1.15:47821\",\"100.94.1.2:47821\"]"), "{m}");
        assert_eq!(clean("a\"b\tc\\\n"), "abc");
    }
}
