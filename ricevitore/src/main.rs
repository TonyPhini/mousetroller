//! MouseTroller: il telefono come touchpad, controller e puntatore del PC. Niente app: la pagina la serve questo programma.

mod bluetooth;
mod computer;
#[cfg_attr(target_os = "macos", allow(dead_code))]
mod events;
#[cfg(any(target_os = "macos", test))]
mod gestures;
#[cfg(target_os = "macos")]
mod mac;
mod pace;
mod protocol;
mod session;
#[cfg(target_os = "linux")]
mod uinput;
mod web;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use protocol::{Channel, Finger, Input, Key, Pad};
use session::{Out, Sessions};
use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::net::{TcpListener, UdpSocket};
use std::os::fd::{AsRawFd, RawFd};
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use web::Net;

type Res<T> = Result<T, Box<dyn std::error::Error>>;

const HELP: &str = "mousetroller                si accende e mostra il codice QR da inquadrare col telefono
mousetroller --servizio     si accende senza stampare il codice (per l'avvio automatico)
mousetroller codice         mostra soltanto il codice
mousetroller nuova-chiave   cambia la chiave: i link di prima non valgono più
mousetroller scheda         stampa la scheda di questo computer, da dare all'altro (contiene la chiave)
mousetroller aggiungi       legge la scheda di un altro computer: il telefono potrà passare dall'uno all'altro
mousetroller --finto        si accende ma stampa i comandi invece di eseguirli (per le prove)
mousetroller prova          finto telefono, per provare tutta la strada su questo PC";

fn main() -> Res<()> {
    let arg = std::env::args().nth(1);
    match arg.as_deref() {
        None | Some("--servizio") | Some("--finto") => serve(arg.as_deref() == Some("--finto"), arg.as_deref() != Some("--servizio")),
        Some("codice") => show_code(&load_key()?),
        Some("nuova-chiave") => {
            new_key()?;
            println!("Chiave cambiata. Riaccendi mousetroller e inquadra il codice nuovo.");
            Ok(())
        }
        Some("scheda") => {
            println!("{}", computer::card(&load_key()?).line());
            Ok(())
        }
        Some("aggiungi") => {
            let mut line = String::new();
            io::stdin().read_line(&mut line)?;
            let c = computer::add(&line, &load_key()?)?;
            println!("Aggiunto {} ({}). Riaccendi mousetroller se è già acceso.", c.name, c.system);
            Ok(())
        }
        Some("prova") => fake_phone(),
        _ => {
            println!("{HELP}");
            Ok(())
        }
    }
}

/// La porta si cambia solo per le prove, con MT_PORTA: il telefono usa quella del link.
fn port() -> u16 {
    std::env::var("MT_PORTA").ok().and_then(|p| p.parse().ok()).unwrap_or(protocol::PORT)
}

fn random<const N: usize>() -> [u8; N] {
    let mut b = [0u8; N];
    getrandom::getrandom(&mut b).expect("numeri casuali del sistema");
    b
}

// MARK: chiave, certificato, indirizzi

fn config(name: &str) -> Res<PathBuf> {
    let base = match std::env::var_os("XDG_CONFIG_HOME") {
        Some(d) => PathBuf::from(d),
        None => PathBuf::from(std::env::var_os("HOME").ok_or("manca HOME")?).join(".config"),
    };
    Ok(base.join("mousetroller").join(name))
}

/// File leggibile solo dal proprietario, scritto a parte e poi rinominato.
fn write_private(name: &str, text: &str) -> Res<()> {
    use std::os::unix::fs::OpenOptionsExt;
    let path = config(name)?;
    std::fs::create_dir_all(path.parent().expect("cartella"))?;
    let tmp = path.with_extension("nuovo");
    let _ = std::fs::remove_file(&tmp);
    std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&tmp)?.write_all(text.as_bytes())?;
    std::fs::rename(tmp, path)?;
    Ok(())
}

fn new_key() -> Res<Key> {
    let key = random::<32>();
    write_private("chiave", &URL_SAFE_NO_PAD.encode(key))?;
    Ok(key)
}

fn load_key() -> Res<Key> {
    let path = config("chiave")?;
    match std::fs::read_to_string(&path) {
        Ok(s) => URL_SAFE_NO_PAD
            .decode(s.trim())
            .ok()
            .and_then(|v| v.try_into().ok())
            .ok_or_else(|| format!("chiave rovinata in {}: usa «mousetroller nuova-chiave»", path.display()).into()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => new_key(),
        Err(e) => Err(e.into()),
    }
}

fn host_name() -> String {
    let mut b = [0u8; 256];
    let ok = unsafe { libc::gethostname(b.as_mut_ptr().cast(), b.len()) } == 0;
    let n = b.iter().position(|c| *c == 0).unwrap_or(0);
    let name = String::from_utf8_lossy(&b[..n]).split('.').next().unwrap_or("").to_string();
    if ok && !name.is_empty() { name } else { "pc".into() }
}

/// Indirizzi del PC, per primo quello più probabile: hotspot dell'iPhone, poi quello da cui si esce su Internet.
fn addresses() -> Res<Vec<String>> {
    let skip = ["docker", "br-", "veth", "virbr"];
    let mut v: Vec<String> = if_addrs::get_if_addrs()?
        .into_iter()
        .filter(|i| i.ip().is_ipv4() && !i.is_loopback() && !i.is_link_local() && !skip.iter().any(|s| i.name.starts_with(s)))
        .map(|i| i.ip().to_string())
        .collect();
    // connect su UDP non manda niente: serve solo a chiedere al sistema quale scheda userebbe
    let out = UdpSocket::bind("0.0.0.0:0").and_then(|s| s.connect("192.0.2.1:9").and_then(|_| s.local_addr())).map(|a| a.ip().to_string()).unwrap_or_default();
    v.sort_by_key(|a| (!a.starts_with("172.20.10."), *a != out));
    v.dedup();
    Ok(v)
}

/// Certificato fatto in casa: serve solo per il giroscopio, che i browser danno soltanto alle pagine https.
#[allow(deprecated)] // «ring» basta: la chiave vera dei comandi è quella del QR
fn tls() -> Res<Arc<rustls::ServerConfig>> {
    use rustls::pki_types::{pem::PemObject, CertificateDer, PrivateKeyDer};
    let mut names = addresses()?;
    names.extend((2..15).map(|i| format!("172.20.10.{i}")));
    names.extend([format!("{}.local", host_name()), "localhost".into(), "127.0.0.1".into()]);
    names.sort();
    names.dedup();
    let list = names.join(",");
    // si rifà solo se è comparso un indirizzo nuovo: il telefono ricorda l'eccezione per quello vecchio
    let covers = |known: String| names.iter().all(|n| known.split(',').any(|k| k == n));
    let known = std::fs::read_to_string(config("certificato.nomi")?).is_ok_and(covers);
    // iOS rifiuta i certificati che durano più di 825 giorni: questo ne dura 800 e si rifà dopo 700
    let day = Duration::from_secs(86400);
    let fresh = std::fs::metadata(config("certificato.pem")?).and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|e| e < 700 * day));
    if !known || !fresh {
        let key = rcgen::KeyPair::generate()?;
        let mut p = rcgen::CertificateParams::new(names)?;
        p.distinguished_name.push(rcgen::DnType::CommonName, "MouseTroller");
        p.key_usages = vec![rcgen::KeyUsagePurpose::DigitalSignature];
        p.extended_key_usages = vec![rcgen::ExtendedKeyUsagePurpose::ServerAuth];
        let today = rcgen::date_time_ymd(1970, 1, 1) + std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?;
        p.not_before = today - day;
        p.not_after = today + 799 * day;
        let cert = p.self_signed(&key)?;
        write_private("certificato.pem", &(cert.pem() + &key.serialize_pem()))?;
        write_private("certificato.nomi", &list)?;
    }
    let pem = std::fs::read(config("certificato.pem")?)?;
    let mut c = rustls::ServerConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .with_safe_default_protocol_versions()?
        .with_no_client_auth()
        .with_single_cert(vec![CertificateDer::from_pem_slice(&pem)?], PrivateKeyDer::from_pem_slice(&pem)?)?;
    c.alpn_protocols = vec![b"http/1.1".to_vec()];
    Ok(Arc::new(c))
}

fn show_code(key: &Key) -> Res<()> {
    let key = URL_SAFE_NO_PAD.encode(key);
    let list = addresses()?;
    let Some(best) = list.first() else { return Err("il PC non è collegato a nessuna rete".into()) };
    let url = format!("http://{best}:{}/#{key}", port());
    let code = qrcode::QrCode::with_error_correction_level(&url, qrcode::EcLevel::L)?;
    println!();
    for line in code.render::<qrcode::render::unicode::Dense1x2>().build().lines() {
        println!("  \x1b[30;107m{line}\x1b[0m");
    }
    println!("\nInquadralo con la fotocamera del telefono, che deve stare sulla stessa rete. Oppure apri:\n{url}");
    if list.len() > 1 {
        println!("Se non si apre, al posto di {best} prova: {}", list[1..].join(", "));
    }
    println!("Il link vale come una password: chi ce l'ha comanda questo PC.\n");
    Ok(())
}

// MARK: uscita

/// Dove finiscono i comandi: nel sistema oppure, per le prove, a schermo.
#[derive(Default)]
struct Output {
    fake: bool,
    last: Option<String>,
    #[cfg(target_os = "linux")]
    touchpad: Option<uinput::VirtualTouchpad>,
    #[cfg(target_os = "linux")]
    gamepad: Option<uinput::VirtualGamepad>,
    #[cfg(target_os = "linux")]
    mouse: Option<uinput::VirtualMouse>,
    #[cfg(target_os = "linux")]
    keyboard: Option<uinput::VirtualKeyboard>,
    #[cfg(target_os = "macos")]
    mac: Option<mac::Mac>,
}

impl Output {
    fn apply(&mut self, i: &Input, _now: Instant) -> Res<()> {
        if self.fake {
            let text = format!("{i:?}");
            let once = matches!(i, Input::Key { .. }) || matches!(i, Input::Remote { dx, dy, .. } if (*dx, *dy) != (0, 0));
            if once || self.last.as_ref() != Some(&text) {
                println!("{text}");
                self.last = Some(text);
            }
            return Ok(());
        }
        #[cfg(target_os = "linux")]
        match i {
            Input::Touch { w, h, buttons, fingers } => {
                if self.touchpad.as_ref().is_none_or(|t| t.size != (*w, *h)) {
                    self.touchpad = Some(uinput::VirtualTouchpad::new((*w, *h))?);
                }
                self.touchpad.as_mut().expect("appena creato").update(*buttons, fingers)?;
                // una tastiera appena nata perde i primi tasti, finché il sistema non l'apre: si prepara col trackpad
                if self.keyboard.is_none() {
                    self.keyboard = Some(uinput::VirtualKeyboard::new()?);
                }
            }
            Input::Pad(p) => {
                if self.gamepad.is_none() {
                    self.gamepad = Some(uinput::VirtualGamepad::new()?);
                }
                self.gamepad.as_mut().expect("appena creato").update(*p)?;
            }
            Input::Remote { buttons, keys, dx, dy } => {
                if self.mouse.is_none() {
                    self.mouse = Some(uinput::VirtualMouse::new()?);
                }
                self.mouse.as_mut().expect("appena creato").update(*buttons, *keys, *dx, *dy)?;
            }
            Input::Key { mods, key, text } => {
                if self.keyboard.is_none() {
                    self.keyboard = Some(uinput::VirtualKeyboard::new()?);
                }
                self.keyboard.as_mut().expect("appena creato").type_key(*mods, *key, text)?;
            }
            Input::Bye => {}
        }
        #[cfg(target_os = "macos")]
        {
            let m = self.mac.get_or_insert_with(mac::Mac::new);
            match i {
                Input::Touch { buttons, fingers, .. } => m.touch(*buttons, fingers, _now),
                Input::Pad(p) => m.pad(*p),
                Input::Remote { buttons, keys, dx, dy } => m.remote(*buttons, *keys, *dx, *dy, _now),
                Input::Key { mods, key, text } => m.keyboard(*mods, *key, text),
                Input::Bye => {}
            }
        }
        Ok(())
    }

    /// Lascia andare tutto quello che non riguarda il comando in arrivo: cambio di modo, o telefono sparito (None).
    fn release(&mut self, keep: Option<&Input>, _now: Instant) -> Res<()> {
        if self.fake || matches!(keep, Some(Input::Key { .. })) {
            return Ok(());
        }
        let touch = !matches!(keep, Some(Input::Touch { .. }));
        let pad = !matches!(keep, Some(Input::Pad(_)));
        let remote = !matches!(keep, Some(Input::Remote { .. }));
        #[cfg(target_os = "linux")]
        {
            if let Some(t) = self.touchpad.as_mut().filter(|_| touch) {
                t.update(0, &[])?;
            }
            if let Some(g) = self.gamepad.as_mut().filter(|_| pad) {
                g.update(Pad::default())?;
            }
            if let Some(m) = self.mouse.as_mut().filter(|_| remote) {
                m.update(0, 0, 0, 0)?;
            }
        }
        #[cfg(target_os = "macos")]
        if let Some(m) = &mut self.mac {
            if touch {
                m.touch(0, &[], _now);
            }
            if pad {
                m.pad(Pad::default());
            }
            // col trackpad attivo i tasti del mouse sono suoi
            if remote && touch {
                m.remote(0, 0, 0, 0, _now);
            }
        }
        Ok(())
    }

    /// I dispositivi restano per un po' anche senza telefono: molti giochi si fermano se il controller sparisce.
    fn remove(&mut self) {
        *self = Output { fake: self.fake, ..Default::default() };
    }

    fn fd(&self) -> Option<RawFd> {
        #[cfg(target_os = "linux")]
        return self.gamepad.as_ref().map(|g| g.fd());
        #[cfg(not(target_os = "linux"))]
        None
    }

    fn rumble(&mut self, _readable: bool, _now: Instant) -> Res<(u16, u16)> {
        #[cfg(target_os = "linux")]
        if let Some(g) = &mut self.gamepad {
            if _readable {
                g.serve_rumble(_now)?;
            }
            return Ok(g.rumble(_now));
        }
        Ok((0, 0))
    }
}

const KEEP: Duration = Duration::from_secs(300);

fn serve(fake: bool, show: bool) -> Res<()> {
    let key = load_key()?;
    web::TELL.store(fake, std::sync::atomic::Ordering::Relaxed);
    // macOS: senza permesso gli eventi spariscono in silenzio, e un permesso dato dopo vale solo per chi si accende dopo
    #[cfg(target_os = "macos")]
    let missing = !fake && (std::env::var_os("MT_FINGI_SENZA_PERMESSO").is_some() || !mac::allowed());
    #[cfg(not(target_os = "macos"))]
    let missing = false;
    #[cfg(target_os = "macos")]
    if missing {
        mac::ask();
    }
    #[cfg(target_os = "macos")]
    let mut checked = Instant::now();
    let listener = TcpListener::bind(("0.0.0.0", port())).map_err(|e| format!("porta {} occupata, forse mousetroller è già acceso ({e})", port()))?;
    let (tx, rx) = std::sync::mpsc::channel();
    let (mut wake, waker) = UnixStream::pair()?;
    wake.set_nonblocking(true)?;
    waker.set_nonblocking(true)?;
    let inbox = web::Inbox::new(tx, waker);
    let computers = Arc::new(Mutex::new(computer::load()));
    let awake = Arc::new(AtomicBool::new(false));
    computer::answer(key);
    computer::search(computers.clone(), awake.clone(), inbox.share()?);
    let door = bluetooth::Door::new(key, computers.clone(), inbox.share()?);
    match std::env::var("MT_BLU") {
        Ok(s) if fake => bluetooth::pretend(door, &s)?,
        #[cfg(target_os = "linux")]
        _ if !fake => bluetooth::listen(door),
        _ => drop(door),
    }
    web::listen(listener, tls()?, inbox);

    let name = if missing { format!("{} · manca il permesso", computer::name()) } else { computer::name() };
    let mut sessions = Sessions::new(key, name);
    let mut output = Output { fake, ..Default::default() };
    let mut pace = pace::Pace::default();
    let mut searching = false;
    let mut phones: HashMap<u64, std::sync::mpsc::Sender<Vec<u8>>> = HashMap::new();
    let mut idle_since = Some(Instant::now());
    if show {
        show_code(&key)?;
    }
    println!("MouseTroller {} acceso, porta {}{}. Ctrl+C per spegnerlo.", env!("CARGO_PKG_VERSION"), port(), if fake { " (finto)" } else { "" });
    if missing {
        println!("\x1b[1;31m⚠️  Manca il permesso: il telefono si collega ma il puntatore non si muove.\x1b[0m");
        println!("\x1b[31m   Impostazioni di Sistema → Privacy e sicurezza → Accessibilità → accendi Terminale (o l'app da cui l'hai lanciato).");
        println!("   Appena lo concedi, mousetroller si riaccende da solo.\x1b[0m");
    }

    loop {
        #[cfg(target_os = "macos")]
        if missing && checked.elapsed() > Duration::from_secs(1) {
            checked = Instant::now();
            if mac::allowed() {
                println!("Permesso arrivato: mi riaccendo.");
                use std::os::unix::process::CommandExt;
                // i file aperti, porta compresa, si chiudono da soli nel passaggio
                let e = std::process::Command::new(std::env::current_exe()?).args(std::env::args_os().skip(1)).env_remove("MT_FINGI_SENZA_PERMESSO").exec();
                return Err(e.into());
            }
        }
        let mut fds = vec![libc::pollfd { fd: wake.as_raw_fd(), events: libc::POLLIN, revents: 0 }];
        fds.extend(output.fd().map(|fd| libc::pollfd { fd, events: libc::POLLIN, revents: 0 }));
        // da solo si sveglia di rado; col telefono collegato controlla spesso silenzio e fine della vibrazione
        let wait = if idle_since.is_some() { 1000 } else { 20 };
        let wait = pace.wait(Instant::now()).map_or(wait, |d| wait.min(d.as_micros().div_ceil(1000) as i32));
        if unsafe { libc::poll(fds.as_mut_ptr(), fds.len() as _, wait) } < 0 {
            let e = io::Error::last_os_error();
            if e.kind() != io::ErrorKind::Interrupted {
                return Err(e.into());
            }
            continue;
        }
        while matches!(wake.read(&mut [0u8; 256]), Ok(n) if n > 0) {}
        let now = Instant::now();
        let mut todo = Vec::new();
        for n in rx.try_iter() {
            match n {
                Net::Open(id, reply, slow) => {
                    phones.insert(id, reply);
                    if slow {
                        sessions.slow.insert(id);
                    }
                }
                Net::Packet(id, p) => todo.extend(sessions.receive(&p, id, now, random)),
                Net::Gone(id) => {
                    phones.remove(&id);
                    todo.extend(sessions.gone(id));
                }
                Net::Searching(on) => {
                    searching = on;
                    println!("{}", if on { "il computer cerca dispositivi Bluetooth: intanto il collegamento rallenta" } else { "ricerca di dispositivi finita" });
                    todo.extend(sessions.tell(bluetooth::search_message(on)));
                }
                Net::Computers => todo.extend(sessions.tell(&computer::message(&key, &computers.lock().expect("elenco")))),
            }
        }
        todo.extend(sessions.tick(now));
        let rumble = output.rumble(fds.get(1).is_some_and(|f| f.revents != 0), now)?;
        if rumble != sessions.rumble {
            sessions.rumble = rumble;
            todo.extend(sessions.reply(now));
        }
        for o in todo {
            match o {
                Out::Send(p, to) => {
                    if let Some(t) = phones.get(&to) {
                        let _ = t.send(p);
                    }
                }
                Out::Back => println!("la linea è ripresa"),
                Out::Connected(id) => {
                    println!("telefono collegato{}", if sessions.slow.contains(&id) { " via Bluetooth" } else { "" });
                    idle_since = None;
                    awake.store(true, Ordering::Relaxed);
                    let mut news = vec![computer::message(&key, &computers.lock().expect("elenco"))];
                    if searching && sessions.slow.contains(&id) {
                        news.push(bluetooth::search_message(true).to_vec());
                    }
                    for m in news {
                        if let Some(Out::Send(p, to)) = sessions.tell(&m) {
                            if let Some(t) = phones.get(&to) {
                                let _ = t.send(p);
                            }
                        }
                    }
                }
                Out::Lost | Out::Quiet => {
                    for i in pace.finish() {
                        output.release(Some(&i), now)?;
                        output.apply(&i, now)?;
                    }
                    output.release(None, now)?;
                    if o == Out::Quiet {
                        println!("linea ferma, lascio i tasti");
                        continue;
                    }
                    println!("telefono scollegato");
                    idle_since = Some(now);
                    awake.store(false, Ordering::Relaxed);
                }
                Out::Input(i) => {
                    output.release(Some(&i), now)?;
                    output.apply(&i, now)?;
                }
                Out::Group(g) => pace.push(g, now),
            }
        }
        while let Some(i) = pace.due(now) {
            output.release(Some(&i), now)?;
            output.apply(&i, now)?;
        }
        if idle_since.is_some_and(|t| now - t > KEEP) {
            output.remove();
        }
    }
}

// MARK: prova

/// Finto telefono per provare tutta la strada senza un telefono vero.
fn fake_phone() -> Res<()> {
    use tungstenite::{client::client, protocol::WebSocket, Message};
    let key = load_key()?;
    let stream = std::net::TcpStream::connect(("127.0.0.1", port())).map_err(|e| format!("mousetroller non risponde ({e})"))?;
    stream.set_nodelay(true)?;
    let timer = stream.try_clone()?;
    let (mut ws, _) = client(format!("ws://127.0.0.1:{}/ws", port()), stream).map_err(|e| e.to_string())?;
    let cr = random();
    ws.send(Message::Binary(protocol::hello(&key, &cr).into()))?;
    let sr = match ws.read()? {
        Message::Binary(b) => protocol::read_welcome(&key, &cr, &b).ok_or("risposta con un'altra chiave")?,
        _ => return Err("risposta inattesa".into()),
    };
    let mut ch = Channel::new(&key, &cr, &sr, false);
    timer.set_nonblocking(true)?;
    let start = Instant::now();
    let mut rtt: Vec<f64> = Vec::new();
    let mut rumble = (0u16, 0u16);
    let mut send = |ws: &mut WebSocket<std::net::TcpStream>, i: Input, times: u32| -> Res<()> {
        for _ in 0..times {
            let us = start.elapsed().as_micros() as u32;
            ws.send(Message::Binary(ch.seal(&protocol::write_input(us, &i)).into()))?;
            std::thread::sleep(Duration::from_micros(8333));
            while let Ok(Message::Binary(b)) = ws.read() {
                if let Some(b) = ch.open(&b).filter(|b| b.len() == 8) {
                    let echo = u32::from_le_bytes(b[..4].try_into().unwrap());
                    rtt.push((start.elapsed().as_micros() as u32).wrapping_sub(echo) as f64 / 1000.0);
                    let r = (u16::from_le_bytes([b[4], b[5]]), u16::from_le_bytes([b[6], b[7]]));
                    if r != rumble {
                        println!("vibrazione {r:?}");
                        rumble = r;
                    }
                }
            }
        }
        Ok(())
    };
    let touch = |buttons, f: &[(u16, u16, u16)]| Input::Touch {
        w: 15400,
        h: 7100,
        buttons,
        fingers: f.iter().map(|&(id, x, y)| Finger { id, x, y }).collect(),
    };
    // solo la tastiera: serve a prova_tastiera_legion.py, che la cattura e controlla che cosa ne esce
    if let Ok(text) = std::env::var("MT_TESTO") {
        send(&mut ws, touch(0, &[]), 240)?;
        for ch in text.chars() {
            send(&mut ws, Input::Key { mods: 0, key: 0, text: ch.into() }, 1)?;
        }
        return send(&mut ws, Input::Bye, 1);
    }
    let pause = std::env::var("MT_ATTESA").ok().and_then(|s| s.parse().ok()).unwrap_or(120);
    let ws = &mut ws;
    println!("pausa (il touchpad compare adesso)");
    send(ws, touch(0, &[]), pause)?;
    println!("un dito: muove");
    for i in 0..60 {
        send(ws, touch(0, &[(1, 4000 + i * 60, 3000)]), 1)?;
    }
    send(ws, touch(0, &[]), 60)?;
    println!("due dita: scorre");
    for i in 0..60 {
        send(ws, touch(0, &[(2, 5000, 1500 + i * 50), (3, 7500, 1500 + i * 50)]), 1)?;
    }
    send(ws, touch(0, &[]), 60)?;
    println!("due dita: pizzico");
    for i in 0..60 {
        send(ws, touch(0, &[(4, 7000 - i * 50, 3500), (5, 8000 + i * 50, 3500)]), 1)?;
    }
    send(ws, touch(0, &[]), 60)?;
    println!("quattro dita: in su");
    for i in 0..60 {
        let y = 6000 - i * 60;
        send(ws, touch(0, &[(6, 3000, y), (7, 5000, y), (8, 7000, y), (9, 9000, y)]), 1)?;
    }
    send(ws, touch(0, &[]), 60)?;
    println!("tocco breve");
    send(ws, touch(0, &[(10, 7000, 3000)]), 6)?;
    send(ws, touch(0, &[]), 60)?;
    println!("tasto sinistro");
    send(ws, touch(1, &[]), 12)?;
    send(ws, touch(0, &[]), 12)?;
    println!("controller: A, croce in su, levetta sinistra, grilletto destro");
    send(ws, Input::Pad(Pad::default()), pause)?;
    send(ws, Input::Pad(Pad { buttons: 1, ..Pad::default() }), 12)?;
    send(ws, Input::Pad(Pad { buttons: events::DPAD[0], lx: 32767, ly: -32767, rt: 255, ..Pad::default() }), pause)?;
    send(ws, Input::Pad(Pad::default()), pause)?;
    println!("telecomando: a destra, giù, OK, volume +");
    let remote = |keys, dx, dy| Input::Remote { buttons: 0, keys, dx, dy };
    send(ws, remote(0, 0, 0), pause)?;
    for _ in 0..30 {
        send(ws, remote(0, 4, 0), 1)?;
    }
    send(ws, remote(1 << 1, 0, 0), 12)?;
    send(ws, remote(1 << 4, 0, 0), 12)?;
    send(ws, remote(1 << 8, 0, 0), 12)?;
    send(ws, remote(0, 0, 0), pause)?;
    send(ws, Input::Bye, 1)?;
    rtt.sort_by(f64::total_cmp);
    if let (Some(mid), Some(top)) = (rtt.get(rtt.len() / 2), rtt.last()) {
        println!("andata e ritorno: mediana {mid:.2} ms, massimo {top:.2} ms ({} misure, letture ogni 8 ms)", rtt.len());
    }
    Ok(())
}
