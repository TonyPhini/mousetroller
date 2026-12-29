//! Il collegamento Bluetooth dell'app per Android: un canale RFCOMM, senza rete e senza QR.
//!
//! Dentro passano gli stessi messaggi dei WebSocket, con due byte di lunghezza davanti. Il primo lo manda il computer, «C» e la sua scheda:
//! contiene la chiave, che prima stava nel QR. La può leggere solo un dispositivo abbinato, perché il Bluetooth cifra il canale e BlueZ
//! rifiuta gli altri.

use crate::computer::{self, Computer};
use crate::protocol::Key;
use crate::web::{self, Inbox, Net};
use std::fs::File;
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, OwnedFd};
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Uguale a quello di Canale.kt nell'app.
#[cfg(target_os = "linux")]
const SERVICE: &str = "6d6f7573-6574-726f-6c6c-657200000002";
#[cfg(target_os = "linux")]
const CHANNEL: u16 = 23;
const MAX_MESSAGE: usize = 1024;

/// Per l'app: di solito è rimasta aperta la finestra del Bluetooth, quella usata per abbinare.
pub fn search_message(on: bool) -> &'static [u8] {
    if on { b"{\"ricerca\":true}" } else { b"{\"ricerca\":false}" }
}

#[derive(Clone)]
pub struct Door {
    key: Key,
    computers: Arc<Mutex<Vec<Computer>>>,
    inbox: Arc<Mutex<Inbox>>,
    /// solo per le prove: quanto ci mette ogni messaggio a passare
    slow: Duration,
}

impl Door {
    pub fn new(key: Key, computers: Arc<Mutex<Vec<Computer>>>, inbox: Inbox) -> Self {
        Door { key, computers, inbox: Arc::new(Mutex::new(inbox)), slow: Duration::ZERO }
    }

    /// Un dispositivo collegato: un filo legge, un altro scrive.
    fn open(&self, fd: OwnedFd) -> io::Result<()> {
        unsafe {
            let flags = libc::fcntl(fd.as_raw_fd(), libc::F_GETFL);
            libc::fcntl(fd.as_raw_fd(), libc::F_SETFL, flags & !libc::O_NONBLOCK);
        }
        let (mut from, mut to) = (File::from(fd.try_clone()?), File::from(fd));
        let inbox = self.inbox.lock().expect("coda").share()?;
        let card = [b"C".as_slice(), &computer::message(&self.key, &self.computers.lock().expect("elenco"))].concat();
        let (tx, rx) = channel::<Vec<u8>>();
        let (id, slow) = (web::next_id(), self.slow);
        std::thread::spawn(move || {
            let _ = write_message(&mut to, &card);
            for m in rx {
                if write_message(&mut to, &m).is_err() {
                    break;
                }
            }
            unsafe { libc::shutdown(to.as_raw_fd(), libc::SHUT_RDWR) }; // sveglia anche chi legge
        });
        inbox.push(Net::Open(id, tx, true));
        std::thread::spawn(move || {
            while let Ok(m) = read_message(&mut from) {
                std::thread::sleep(slow);
                inbox.push(Net::Packet(id, m));
            }
            inbox.push(Net::Gone(id));
        });
        Ok(())
    }
}

fn read_message(r: &mut impl Read) -> io::Result<Vec<u8>> {
    let mut n = [0u8; 2];
    r.read_exact(&mut n)?;
    let n = u16::from_be_bytes(n) as usize;
    if n > MAX_MESSAGE {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut m = vec![0; n];
    r.read_exact(&mut m)?;
    Ok(m)
}

/// Una scrittura sola, così il messaggio parte in un pacchetto.
fn write_message(w: &mut impl Write, m: &[u8]) -> io::Result<()> {
    let n = u16::try_from(m.len()).map_err(|_| io::ErrorKind::InvalidData)?;
    w.write_all(&[&n.to_be_bytes(), m].concat())
}

/// Per le prove senza Bluetooth: gli stessi messaggi su TCP, solo da questo computer. MT_BLU=porta[,millisecondi per messaggio]
pub fn pretend(mut door: Door, setting: &str) -> io::Result<()> {
    let (port, slow) = setting.split_once(',').unwrap_or((setting, "0"));
    let port: u16 = port.parse().map_err(io::Error::other)?;
    door.slow = Duration::from_millis(slow.parse().map_err(io::Error::other)?);
    let l = std::net::TcpListener::bind(("127.0.0.1", port))?;
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            let _ = s.set_nodelay(true);
            let _ = door.open(s.into());
        }
    });
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn listen(door: Door) {
    std::thread::spawn(move || {
        let mut told = false;
        loop {
            // senza Bluetooth, o con BlueZ spento, il resto funziona lo stesso: si riprova ogni tanto
            if let Err(e) = register(&door) {
                if !told {
                    eprintln!("Bluetooth non disponibile per ora: {e}");
                }
                told = true;
            }
            std::thread::sleep(Duration::from_secs(5));
        }
    });
}

/// Si presenta a BlueZ e resta finché BlueZ non si riavvia.
#[cfg(target_os = "linux")]
fn register(door: &Door) -> zbus::Result<()> {
    use std::collections::HashMap;
    use zbus::zvariant::{ObjectPath, OwnedValue, Value};

    struct Profile(Door);
    #[zbus::interface(name = "org.bluez.Profile1")]
    impl Profile {
        fn new_connection(&self, _device: ObjectPath<'_>, fd: zbus::zvariant::OwnedFd, _properties: HashMap<String, OwnedValue>) {
            if let Err(e) = self.0.open(fd.into()) {
                eprintln!("Bluetooth: {e}");
            }
        }
        fn request_disconnection(&self, _device: ObjectPath<'_>) {}
        fn release(&self) {}
    }

    let bus = zbus::blocking::Connection::system()?;
    let path = ObjectPath::try_from("/mousetroller")?;
    bus.object_server().at(&path, Profile(door.clone()))?;
    let options: HashMap<&str, Value> = HashMap::from([
        ("Name", "MouseTroller".into()),
        ("Role", "server".into()),
        ("Channel", CHANNEL.into()),
        ("RequireAuthentication", true.into()),
        ("RequireAuthorization", false.into()),
    ]);
    bus.call_method(Some("org.bluez"), "/org/bluez", Some("org.bluez.ProfileManager1"), "RegisterProfile", &(&path, SERVICE, options))?;
    println!("Bluetooth pronto per l'app.");
    let owner = || -> zbus::Result<String> {
        let r = bus.call_method(Some("org.freedesktop.DBus"), "/org/freedesktop/DBus", Some("org.freedesktop.DBus"), "GetNameOwner", &"org.bluez")?;
        r.body().deserialize()
    };
    let searching = || {
        (0..2).any(|n| {
            let r = bus.call_method(Some("org.bluez"), format!("/org/bluez/hci{n}").as_str(), Some("org.freedesktop.DBus.Properties"), "Get", &("org.bluez.Adapter1", "Discovering"));
            r.ok().and_then(|m| m.body().deserialize::<OwnedValue>().ok()).is_some_and(|v| matches!(*v, Value::Bool(true)))
        })
    };
    let (first, mut told) = (owner()?, false);
    while owner().is_ok_and(|o| o == first) {
        let on = searching();
        if on != told {
            told = on;
            door.inbox.lock().expect("coda").push(Net::Searching(on));
        }
        std::thread::sleep(Duration::from_secs(2));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_round_trip_and_long_ones_are_refused() {
        let mut b = Vec::new();
        write_message(&mut b, b"uno").unwrap();
        write_message(&mut b, b"").unwrap();
        let mut r = b.as_slice();
        assert_eq!((read_message(&mut r).unwrap(), read_message(&mut r).unwrap()), (b"uno".to_vec(), vec![]));
        assert!(read_message(&mut r).is_err());
        assert!(read_message(&mut [0xFFu8; 4].as_slice()).is_err());
    }
}
