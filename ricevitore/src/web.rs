//! Serve la pagina al telefono e tiene i WebSocket. http e https sulla stessa porta: il primo byte dice quale dei due è.

use crate::session::Conn;
use rustls::{ServerConfig, ServerConnection, StreamOwned};
use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender, TryRecvError};
use std::sync::Arc;
use std::time::Duration;
use tungstenite::protocol::{Role, WebSocketConfig};
use tungstenite::{Message, WebSocket};

pub enum Net {
    /// `true`: collegamento lento (Bluetooth), vedi `session`
    Open(Conn, Sender<Vec<u8>>, bool),
    Packet(Conn, Vec<u8>),
    Gone(Conn),
    /// un altro computer ha cambiato indirizzo
    Computers,
    /// il computer sta cercando dispositivi Bluetooth, e intanto la radio è occupata
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    Searching(bool),
}

/// Coda verso il ciclo principale, che dorme su `poll`: un byte lo sveglia.
pub struct Inbox {
    tx: Sender<Net>,
    wake: UnixStream,
}

impl Inbox {
    pub fn new(tx: Sender<Net>, wake: UnixStream) -> Self {
        Inbox { tx, wake }
    }
    pub fn push(&self, n: Net) {
        let _ = self.tx.send(n);
        let _ = (&self.wake).write(&[1]); // se è già pieno di sveglie va bene così
    }
    pub fn share(&self) -> io::Result<Self> {
        Ok(Inbox { tx: self.tx.clone(), wake: self.wake.try_clone()? })
    }
}

const FILES: [(&str, &str, &[u8]); 9] = [
    ("/", "text/html; charset=utf-8", include_bytes!("../pagina/index.html")),
    ("/blu.js", "text/javascript; charset=utf-8", include_bytes!("../pagina/blu.js")),
    ("/cifra.js", "text/javascript; charset=utf-8", include_bytes!("../pagina/cifra.js")),
    ("/modelli.js", "text/javascript; charset=utf-8", include_bytes!("../pagina/modelli.js")),
    ("/tastiera.js", "text/javascript; charset=utf-8", include_bytes!("../pagina/tastiera.js")),
    ("/app.js", "text/javascript; charset=utf-8", include_bytes!("../pagina/app.js")),
    ("/Jersey10.ttf", "font/ttf", include_bytes!("../pagina/Jersey10.ttf")),
    ("/VT323.ttf", "font/ttf", include_bytes!("../pagina/VT323.ttf")),
    ("/icona.png", "image/png", include_bytes!("../pagina/icona.png")),
];
const POLICY: &str = "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const MAX_HEAD: usize = 8192;
const MAX_CONNECTIONS: usize = 32;
static NEXT: AtomicU64 = AtomicU64::new(1);
pub fn next_id() -> Conn {
    NEXT.fetch_add(1, Ordering::Relaxed)
}
static OPEN: AtomicUsize = AtomicUsize::new(0);
/// Nella modalità di prova si scrive ogni richiesta: serve a capire cosa fa davvero il browser.
pub static TELL: AtomicBool = AtomicBool::new(false);

struct Slot;
impl Slot {
    fn take() -> Option<Slot> {
        let s = (OPEN.fetch_add(1, Ordering::SeqCst) < MAX_CONNECTIONS).then_some(Slot);
        if s.is_none() {
            OPEN.fetch_sub(1, Ordering::SeqCst);
        }
        s
    }
}
impl Drop for Slot {
    fn drop(&mut self) {
        OPEN.fetch_sub(1, Ordering::SeqCst);
    }
}

pub fn listen(listener: TcpListener, tls: Arc<ServerConfig>, inbox: Inbox) {
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(stream) = stream else {
                std::thread::sleep(Duration::from_millis(50)); // per esempio troppi file aperti: non girare a vuoto
                continue;
            };
            let (Some(slot), Ok(inbox)) = (Slot::take(), inbox.share()) else { continue };
            let tls = tls.clone();
            std::thread::spawn(move || {
                let _slot = slot;
                if let Err(e) = accept(stream, tls, &inbox) {
                    if TELL.load(Ordering::Relaxed) {
                        println!("  interrotta: {e}");
                    }
                }
            });
        }
    });
}

fn accept(stream: TcpStream, tls: Arc<ServerConfig>, inbox: &Inbox) -> io::Result<()> {
    stream.set_nodelay(true)?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    stream.set_write_timeout(Some(Duration::from_secs(2)))?;
    let timer = stream.try_clone()?;
    let mut first = [0u8; 1];
    if stream.peek(&mut first)? == 0 {
        return Ok(());
    }
    if TELL.load(Ordering::Relaxed) {
        println!("richiesta {} da {}", if first[0] == 0x16 { "https" } else { "http" }, stream.peer_addr().map(|a| a.to_string()).unwrap_or_default());
    }
    if first[0] == 0x16 {
        let c = ServerConnection::new(tls).map_err(io::Error::other)?;
        answer(StreamOwned::new(c, stream), &timer, inbox)
    } else {
        answer(stream, &timer, inbox)
    }
}

fn answer<S: Read + Write>(mut s: S, timer: &TcpStream, inbox: &Inbox) -> io::Result<()> {
    let mut head = Vec::new();
    let end = loop {
        let mut b = [0u8; 1024];
        let n = s.read(&mut b)?;
        head.extend_from_slice(&b[..n]);
        if let Some(i) = head.windows(4).position(|w| w == b"\r\n\r\n") {
            break i + 4;
        }
        if n == 0 || head.len() > MAX_HEAD {
            return Ok(());
        }
    };
    let text = String::from_utf8_lossy(&head[..end]).into_owned();
    let mut lines = text.split("\r\n");
    let mut first = lines.next().unwrap_or("").split(' ');
    let (method, path) = (first.next().unwrap_or(""), first.next().unwrap_or(""));
    let path = path.split('?').next().unwrap_or("");
    let header = |name: &str| text.split("\r\n").skip(1).filter_map(|l| l.split_once(':')).find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.trim());

    if TELL.load(Ordering::Relaxed) {
        println!("  {method} {path}");
    }
    if path == "/ws" {
        let Some(key) = header("Sec-WebSocket-Key") else { return respond(&mut s, "400 Bad Request", "text/plain", b"") };
        let accept = tungstenite::handshake::derive_accept_key(key.as_bytes());
        write!(s, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n")?;
        s.flush()?;
        // si aspetta poco in lettura, così le risposte al telefono partono al massimo dopo 4 ms
        timer.set_read_timeout(Some(Duration::from_millis(4)))?;
        let config = WebSocketConfig { max_message_size: Some(1024), max_frame_size: Some(1024), ..Default::default() };
        let ws = WebSocket::from_partially_read(s, head[end..].to_vec(), Role::Server, Some(config));
        let (tx, rx) = channel();
        let id = next_id();
        inbox.push(Net::Open(id, tx, false));
        talk(ws, id, rx, inbox);
        inbox.push(Net::Gone(id));
        return Ok(());
    }
    if path == "/versione" && method == "GET" {
        return respond(&mut s, "200 OK", "text/plain", env!("CARGO_PKG_VERSION").as_bytes());
    }
    match FILES.iter().find(|f| f.0 == path) {
        Some((_, kind, body)) if method == "GET" => respond(&mut s, "200 OK", kind, body),
        _ => respond(&mut s, "404 Not Found", "text/plain", b"non c'e"),
    }
}

fn respond<S: Write>(s: &mut S, status: &str, kind: &str, body: &[u8]) -> io::Result<()> {
    write!(
        s,
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: {POLICY}\r\n\r\n",
        body.len()
    )?;
    s.write_all(body)?;
    s.flush()
}

fn talk<S: Read + Write>(mut ws: WebSocket<S>, id: Conn, replies: Receiver<Vec<u8>>, inbox: &Inbox) {
    let quiet = |e: &tungstenite::Error| matches!(e, tungstenite::Error::Io(e) if matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut));
    let mut idle = 0;
    loop {
        match ws.read() {
            Ok(Message::Binary(b)) => {
                idle = 0;
                inbox.push(Net::Packet(id, b.into()));
            }
            Ok(Message::Close(_)) => return,
            Ok(_) => {}
            Err(e) if quiet(&e) => {
                idle += 1;
                if idle > 2500 {
                    return; // una decina di secondi di silenzio: telefono sparito
                }
            }
            Err(_) => return,
        }
        loop {
            match replies.try_recv() {
                Ok(r) => match ws.send(Message::Binary(r.into())) {
                    Ok(()) => {}
                    Err(e) if quiet(&e) => {}
                    Err(_) => return,
                },
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => return,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    /// La pagina confronta la sua versione con quella del programma e, se è vecchia, si ricarica.
    #[test]
    fn page_knows_its_version() {
        let app = std::str::from_utf8(super::FILES.iter().find(|f| f.0 == "/app.js").unwrap().2).unwrap();
        assert!(app.contains(&format!("const VERSIONE = '{}';", env!("CARGO_PKG_VERSION"))));
    }
}
