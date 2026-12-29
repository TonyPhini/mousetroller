import { Channel, hello, join, random16, readWelcome } from '/cifra.js';
import { BIT, KEY, MODELS, REMOTE, TV, TV_NUMERI, draw, inks } from '/modelli.js';
import { Blu, Gruppi } from '/blu.js';
import { Board, CMD, K, RED, pix, pixClip, plate, thumbBoard, thumbMouse } from '/tastiera.js';

const VERSIONE = '0.10.0';   // uguale a quella di Cargo.toml (c'è un test)
const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* navigazione privata: pazienza */ } },
};
const session = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* pazienza */ } } };
const prefs = { mode: store.get('modo', 'trackpad'), vibra: store.get('vibrazione', '1') === '1', notte: store.get('notte', '0') === '1' };
/** Nell'app per Android: le funzioni native (MainActivity.kt). Nel browser non c'è. */
const ponte = window.Ponte ?? null;
const isPhone = matchMedia('(pointer: coarse)').matches;
const isApple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);

// ---------------------------------------------------------------- chiave: sta dopo il # e non viaggia mai in rete

// Safari non supera l'avviso sul certificato se l'indirizzo ha il #. Quindi la pagina https si apre senza chiave, si accetta
// l'avviso, e la chiave arriva con un salto: https senza chiave → http #torna, che ce l'ha in memoria → https #chiave.
const https = location.protocol === 'https:', BACK = '#torna';
let leaving = false;
const go = (url) => { leaving = true; location.replace(url); };

function decode(s) {
  const b = Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  if (b.length !== 32) throw 0;
  return b;
}
function readKey() {
  if (ponte) return null;   // l'app non passa dal QR
  const back = location.hash === BACK, given = back ? '' : location.hash.slice(1), s = given || store.get('chiave', '');
  try {
    decode(s);
    if (given && given !== store.get('chiave')) session.set('aperta', '');   // un QR nuovo: si va su quel computer
    store.set('chiave', s);
    if (https && given) {
      store.set('modo', 'telecomando');   // in https si viene per il giroscopio
      store.set('giroscopio', '1');
    }
    if (back) go(`https://${location.host}/#${s}`);
    else if (!https) history.replaceState(null, '', '#' + s);   // così anche l'icona sulla schermata Home la conserva
    else if (store.get('chiave') === s) history.replaceState(null, '', '/');
    return s;
  } catch {
    if (https) go(`http://${location.host}/${BACK}`);
    return null;
  }
}
let homeKey = readKey();
prefs.mode = store.get('modo', 'trackpad');

// ---------------------------------------------------------------- i computer: la pagina arriva da uno, ma può comandarli tutti

// Ogni programma manda l'elenco di quelli che conosce ({ nome, sistema, chiave, indirizzi }) dentro il canale cifrato. Resta qui, così si
// passa dall'uno all'altro con un tasto, anche se quello da cui è arrivata la pagina si è spento.
const valid = (p) => p && typeof p.nome === 'string' && ['mac', 'linux'].includes(p.sistema) && typeof p.chiave === 'string' && Array.isArray(p.indirizzi);
let pcs = (() => { try { return JSON.parse(store.get('computer', '[]')).filter(valid); } catch { return []; } })();
let pc = null;

/** All'avvio: chi ha appena inquadrato un QR vuole quel computer; l'icona sulla Home e le ricariche tengono l'ultimo scelto. */
function firstPc() {
  const icona = navigator.standalone || matchMedia('(display-mode: standalone)').matches, again = icona || session.get('aperta');
  session.set('aperta', '1');
  if (ponte) return pcs[0] ?? { nome: '', sistema: 'linux', chiave: '', indirizzi: [] };   // l'ultimo a cui si è collegata
  if (!homeKey) return null;
  const last = !https && again && pcs.find((p) => p.chiave === store.get('pc'));
  return last || (pcs.find((p) => p.chiave === homeKey) ?? { nome: '', sistema: 'mac', chiave: homeKey, indirizzi: [] });
}
function usePc(next) {
  pc = next;
  if (!pc) return;
  store.set('pc', pc.chiave);
  const same = board.system === pc.sistema;
  Object.assign(board, { system: pc.sistema, name: pc.nome });
  barra.querySelector('[data-m="8"]').textContent = pc.sistema === 'linux' ? 'SUPER' : 'CMD';
  // rifare le misure azzera le dita appoggiate: solo se la tastiera cambia davvero
  const many = pcs.length > 1;
  if (surface && board.open && (!same || many !== !!usePc.many)) resize();
  else if (surface) dirty();
  usePc.many = many;
}
/** Il tasto col nome del computer. */
function choose(next) {
  if (next.chiave === pc.chiave) return;
  tick(true);
  closeKeyboard(true);
  surface.reset();
  transmit(new Uint8Array([0]));   // ciao: quello di prima rilascia tutto
  drop();
  // da https non si può parlare in chiaro con l'altro, e del suo certificato il browser non si fida: si apre la sua pagina
  if (https && next.chiave !== homeKey && next.indirizzi[0]) return go(`http://${next.indirizzi[0]}/#${next.chiave}`);
  link.warned = false;
  usePc(next);
  connect();
}
/** L'elenco mandato dal computer collegato; chi manca da questo elenco ma era già noto resta. */
function learn(list) {
  // l'app parla solo col computer abbinato, e la sua chiave la riceve a ogni collegamento: non serve tenerla
  if (ponte) list = list.slice(0, 1).map((p) => ({ ...p, chiave: '', indirizzi: [] }));
  const fresh = list.filter(valid).map((p) => ({ ...p, indirizzi: [...new Set([...p.indirizzi, ...(pcs.find((o) => o.chiave === p.chiave)?.indirizzi ?? [])])].slice(0, 8) }));
  const kept = ponte ? [] : pcs.filter((o) => !fresh.some((n) => n.chiave === o.chiave || n.nome === o.nome));
  pcs = [...fresh, ...kept].sort((a, b) => b.sistema.localeCompare(a.sistema) || a.nome.localeCompare(b.nome));   // il Mac per primo
  store.set('computer', JSON.stringify(pcs));
  usePc(pcs.find((p) => p.chiave === pc.chiave) ?? pc);
}

// ---------------------------------------------------------------- collegamento

export const link = { state: 'cerco', name: '', delay: null, ws: null, tries: [], channel: null, body: null, sentAt: 0, heard: 0, opened: 0, delays: [], warned: false, gruppi: null, blu: 'cerco', again: 0, ricerca: false, weak: false };
const clock = () => Math.round(performance.now() * 1000) >>> 0;

/** Si provano insieme tutti gli indirizzi del computer scelto: resta il primo che risponde con la chiave giusta. */
function connect() {
  if (!pc || link.ws || link.tries.length || document.hidden || leaving) return;
  // nell'app il Bluetooth serve solo per il computer: con la TV resta libero. Se non risponde si riprova ogni tanto
  if (ponte && (prefs.mode === TV.id || performance.now() < link.again)) return;
  link.heard = performance.now();
  link.opened = 0;
  if (ponte) { link.tries = [attempt(new Blu(ponte))]; return; }
  link.tries = [...new Set([...(pc.chiave === homeKey ? [location.host] : []), ...(https ? [] : pc.indirizzi)])].map((a) => attempt(new WebSocket(`${https ? 'wss' : 'ws'}://${a}/ws`), decode(pc.chiave)));
}
function attempt(ws, key) {
  const cr = random16();
  ws.binaryType = 'arraybuffer';
  // via Bluetooth la chiave la manda il computer, appena collegati: la riceve solo chi è abbinato
  ws.onopen = () => { link.opened ||= performance.now(); if (key) ws.send(hello(key, cr)); };
  ws.onmessage = (e) => {
    const p = new Uint8Array(e.data);
    if (!key) {
      const list = JSON.parse(new TextDecoder().decode(p.subarray(1))).computer;
      key = decode(list[0].chiave);
      learn(list);
      return ws.send(hello(key, cr));
    }
    if (link.ws !== ws) {
      const w = !link.ws && link.tries.includes(ws) && readWelcome(key, cr, p);
      if (!w) return;
      link.ws = ws;
      const others = link.tries.filter((o) => o !== ws);
      link.tries = [];
      others.forEach((o) => o.close());
      link.channel = new Channel(key, cr, w.sr);
      link.gruppi = ponte ? new Gruppi((b) => { ws.send(link.channel.seal(b)); link.sentAt = performance.now(); }, clock) : null;
      Object.assign(link, { state: 'collegato', name: w.name, heard: performance.now(), delays: [], delay: null, warned: false });
      session.set('presa', '');
      // dopo un aggiornamento del programma una pagina rimasta aperta si ricollega da sola: qui si rinnova
      if (!ponte) fetch('/versione', { cache: 'no-store' }).then((r) => r.text()).then((v) => { if (v && v !== VERSIONE && session.get('ricaricata') !== v) { session.set('ricaricata', v); location.reload(); } }).catch(() => {});
      $('messaggio').hidden = true;
      syncKeyboard();
      tip();
      transmit();
      dirty();
      return;
    }
    const b = link.channel.open(p);
    if (b?.[0] === 0x7b && b.length !== 8) try {
      const news = JSON.parse(new TextDecoder().decode(b));
      if ('ricerca' in news) { link.ricerca = news.ricerca; return dirty(); }
      return learn(news.computer);
    } catch { return; }
    if (b?.length !== 8) return;
    link.heard = performance.now();
    const v = new DataView(b.buffer);
    link.gruppi?.arrived(v.getUint32(0, true));
    rumble(Math.max(v.getUint16(4, true), v.getUint16(6, true)));
    link.delays.push(((clock() - v.getUint32(0, true)) >>> 0) / 1000);
    if (link.delays.length >= 10) {
      link.delay = link.delays.sort((x, y) => x - y)[5];
      link.delays = [];
      dirty();
    }
  };
  ws.onclose = () => { link.again = performance.now() + 2000; if (link.ws === ws) drop(); else link.tries = link.tries.filter((o) => o !== ws); };
  return ws;
}

/** Una volta sola, al primo collegamento: dentro Safari le barre restano e col telefono sdraiato tolgono metà dello schermo. */
function tip() {
  if (!isApple || !isPhone || navigator.standalone !== false || store.get('consiglio-home')) return;
  store.set('consiglio-home', '1');
  message('Schermo intero', 'Safari tiene le sue barre e lascia poco posto, soprattutto col telefono sdraiato. Per averla a tutto schermo: tasto Condividi → «Aggiungi alla schermata Home», poi aprila dall’icona.', [['Va bene', null]]);
}

/** Il PC risponde ma non accetta la chiave: è stata cambiata, oppure questa pagina ne ricorda una vecchia. */
function refused() {
  drop();
  if (https && !session.get('presa')) {
    session.set('presa', '1');   // un solo tentativo: se anche quella della pagina http è vecchia, ci si ferma qui
    return go(`http://${location.host}/${BACK}`);
  }
  if (link.warned) return;
  link.warned = true;
  message('Chiave cambiata', `${pc.nome || 'Il PC'} risponde ma non riconosce questa pagina. Inquadra di nuovo il codice QR che mostra mousetroller.`, [['Va bene', null]]);
}

function drop() {
  const { ws, tries } = link;
  Object.assign(link, { ws: null, tries: [], channel: null, gruppi: null, state: 'cerco', delay: null, ricerca: false, weak: false });
  ws?.close();
  tries.forEach((o) => o.close());
  rumble(0);
  dirty();
}

/** `body`: il contenuto senza orologio. Ogni messaggio porta lo stato completo. */
function send(body) {
  link.body = body;
  transmit();
}
function transmit(body = link.body) {
  if (!link.channel || !body || link.ws.readyState !== 1) return;
  if (link.gruppi) return link.gruppi.add(body);
  const t = new Uint8Array(4);
  new DataView(t.buffer).setUint32(0, clock(), true);
  link.ws.send(link.channel.seal(join(t, body)));
  link.sentAt = performance.now();
}

setInterval(() => {
  const now = performance.now();
  if (link.tries.length) {
    if (link.opened && now - link.opened > 2500) return ponte ? drop() : refused();
    if (now - link.heard > (ponte ? 30000 : 5000)) drop();   // il Bluetooth ci mette di più, e se non trova nessuno lo dice lui
    return;
  }
  if (!link.ws) return;
  // via Bluetooth la radio può fermarsi per qualche secondo: si aspetta, e se il collegamento è finito lo dice Android
  if (now - link.heard > (ponte ? 15000 : 1500)) return drop();
  if (ponte && link.weak !== now - link.heard > 1500) { link.weak = !link.weak; dirty(); }
  // via Bluetooth venti battiti al secondo tengono sveglia la radio: senza, il primo tasto dopo una pausa ci mette 0,4 s
  if (link.gruppi) { if (!link.gruppi.busy && now - link.sentAt > (now - link.used > 120000 ? 1000 : 45)) transmit(); return; }
  if (now - link.sentAt > 28 && link.ws.bufferedAmount < 4096) transmit();
}, 33);
setInterval(connect, 600);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    closeKeyboard(true);
    surface?.reset();
    transmit(new Uint8Array([0]));   // ciao
    drop();
  } else connect();
});
addEventListener('pagehide', () => transmit(new Uint8Array([0])));

// ---------------------------------------------------------------- Bluetooth (solo nell'app)

const BLU_DICE = { permesso: 'manca il permesso', spento: 'Bluetooth spento', nessuno: 'nessun computer abbinato', assente: 'il computer non risponde' };
/** Lo stato raccontato da Blu.kt. La spiegazione compare da sola una volta, poi dal menu. */
function bluState(state) {
  const fresh = link.blu !== state;
  link.blu = state;
  if (fresh && state in BLU_DICE && state !== 'assente' && $('menu').hidden && $('messaggio').hidden && prefs.mode !== TV.id) bluHelp();
  dirty();
}
function bluHelp() {
  const again = ['Riprova', () => { link.again = 0; connect(); }], settings = ['Apri il Bluetooth', () => { link.again = 0; ponte.blu('impostazioni'); }], no = ['Chiudi', null];
  const text = {
    permesso: ['Permesso', 'Per parlare col computer l’app ha bisogno del permesso «Dispositivi nelle vicinanze».', [['Dai il permesso', () => { link.again = 0; ponte.blu('permesso'); }], no]],
    spento: ['Bluetooth spento', 'Accendi il Bluetooth: il collegamento col computer passa da lì.', [settings, no]],
    nessuno: ['Abbina il computer', 'Si fa una volta sola: apri le impostazioni del Bluetooth qui e sul computer, scegli il computer dall’elenco e conferma il numero su tutti e due. Poi torna qui.', [settings, again, no]],
    assente: ['Computer', 'Il computer abbinato non risponde. Controlla che sia acceso e vicino, che il suo Bluetooth sia acceso e che ci sia installato il programma MouseTroller 0.9.0 o più nuovo.', [again, settings, no]],
  }[link.blu] ?? ['Computer', 'Sto cercando il computer abbinato: ci può mettere una decina di secondi.', [no]];
  message(...text);
}
if (ponte) Object.assign(Blu, { onstate: bluState });

// ---------------------------------------------------------------- vibrazione (Android; Safari su iPhone non la offre)

const canVibrate = isPhone && 'vibrate' in navigator;
let rumbling = false, rumbled = 0;
/** Sull'iPhone Safari non vibra a comando: il solo scatto che fa è quello dell'interruttore («switch») toccato. */
const tap = $('scatto');
const tick = (strong) => {
  if (!prefs.vibra || rumbling) return;
  if (canVibrate) navigator.vibrate(strong ? [12, 40, 12] : 8);
  // su iPhone `tap.click()` tocca un <input>: se la tastiera è aperta le ruberebbe il focus chiudendola
  else if (isApple && isPhone && !kb.open) { tap.click(); if (strong) setTimeout(() => { if (!kb.open) tap.click(); }, 60); }
};
function rumble(level) {
  if (!canVibrate) return;
  const on = prefs.vibra && level > 2000;
  if (on && rumbling && performance.now() - rumbled < 100) return;
  if (on) { rumbled = performance.now(); navigator.vibrate(250); }   // si rinnova dieci volte al secondo
  else if (rumbling) navigator.vibrate(0);
  rumbling = on;
}

// ---------------------------------------------------------------- disegno

const canvas = $('scena'), g = canvas.getContext('2d');
let view = { w: 0, h: 0, turned: false }, safe = { top: 0, right: 0, bottom: 0, left: 0 }, colors = inks(), queued = false, dither = null;

function dirty() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; paint(); });
}

function resize() {
  const s = Math.min(devicePixelRatio || 1, 3), w = innerWidth, h = innerHeight, m = getComputedStyle($('margini'));
  canvas.width = Math.round(w * s);
  canvas.height = Math.round(h * s);
  safe = { top: parseFloat(m.paddingTop), right: parseFloat(m.paddingRight), bottom: parseFloat(m.paddingBottom), left: parseFloat(m.paddingLeft) };
  // il disegno si gira da solo: un controller resta sdraiato anche con la rotazione dello schermo bloccata
  const turned = surface.tall !== null && surface.tall !== h > w;
  view = { w: turned ? h : w, h: turned ? w : h, turned, scale: s };
  if (board.open) board.fit(view, safe, safe.top + 34, pcs.length > 1);
  surface.reset();
  syncKeyboard();
}

function restyle() {
  const root = document.documentElement;
  root.classList.toggle('notte', prefs.notte);
  root.style.setProperty('--tondo', pixClip(18));
  root.style.setProperty('--tondo-dentro', pixClip(16));
  colors = inks();
  const t = document.createElement('canvas'), c = t.getContext('2d');
  t.width = t.height = 4;
  c.fillStyle = colors.paper; c.fillRect(0, 0, 4, 4);
  c.globalAlpha = prefs.notte ? 0.35 : 0.28;
  c.fillStyle = colors.ink; c.fillRect(0, 0, 2, 2); c.fillRect(2, 2, 2, 2);
  dither = t;
}

function paint() {
  const { scale } = view;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  if (view.turned) g.transform(0, 1, -1, 0, view.h, 0);
  g.fillStyle = g.createPattern(dither, 'repeat');
  g.fillRect(0, 0, view.w, view.h);
  surface.paint();
}

const put = (s, x, y, size, color, align = 'center', font = 'Jersey') => {
  g.font = `${size}px ${font}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y);
};
const status = () => surface.status?.() ?? (link.weak ? 'linea ferma, aspetto…' : link.ricerca ? `chiudi il Bluetooth su ${link.name}` : link.state === 'collegato' ? `${link.name}${link.delay === null ? '' : `  ${Math.round(link.delay)} ms`}` : ponte && BLU_DICE[link.blu] || `cerco ${pc?.nome || 'il PC'}…`);
const statusColor = () => ((surface.status ? tv.stato === 'collegata' : link.state === 'collegato' && !link.weak && !link.ricerca && !link.name.includes('permesso')) ? colors.ink : '#e3001b');

/** Finestrella in alto al centro: nome, stato e porta del menu. */
function tab(title, cx, y = 8, w = 210) {
  const { ink, paper } = colors, x = cx - w / 2;
  g.fillStyle = ink; g.fillRect(x + 3, y + 3, w, 54);
  g.fillStyle = paper; g.fillRect(x, y, w, 54);
  g.strokeStyle = ink; g.lineWidth = 2; g.strokeRect(x, y, w, 54);
  g.fillStyle = ink;
  for (let i = 0; i < 5; i++) g.fillRect(x + 5, y + 5 + 4 * i, w - 10, 2);
  g.font = '21px Jersey';
  const t = g.measureText(title).width + 18;
  g.fillStyle = paper; g.fillRect(cx - t / 2, y + 3, t, 22);
  g.fillStyle = ink; g.fillRect(x, y + 26, w, 2);
  put(title, cx, y + 14, 21, ink);
  put(status(), cx, y + 41, 19, statusColor(), 'center', 'VT');
  return (p) => Math.abs(p.x - cx) < w / 2 + 6 && p.y < y + 58;
}

// ---------------------------------------------------------------- tastiera (nel Trackpad e nel Mouse)

// Due tastiere: quella nostra a tasti tondi (`board`, disegnata) e quella del telefono (`kb`: emoji, dettatura, incolla), che si apre da lì.
const SENTINEL = '__', utf8 = new TextEncoder();
const SPECIAL = { Enter: K.enter, Backspace: K.back, Tab: K.tab, Escape: K.esc, ' ': K.space, ArrowUp: K.up, ArrowDown: K.down, ArrowLeft: K.left, ArrowRight: K.right, Delete: K.del };
const campo = $('campo'), barra = $('barra-tastiera');
const kb = { open: false, mods: 0, cover: 0, repeat: null, timer: null, openedAt: -1e9, closedAt: -1e9, tapBox: null };
/** Quello che i tasti colorati e la fila in alto fanno senza `fn`. */
const ACTS = {
  trackpad: () => setMode('trackpad'), mouse: () => setMode('mouse'), controller: () => setMode(store.get('ultimo', 'ps2')),
  cerca: () => emitKey(0, K.find), copia: () => emitKey(0, K.copy), incolla: () => emitKey(0, K.paste),
  // sul Legion HOME è Super, cioè il lanciatore; le finestre aperte sono Super+W
  finestre: () => (board.system === 'linux' ? emitKey(CMD, 0, 'w') : remoteTap('home')), play: () => remoteTap('play'), mute: () => remoteTap('mute'), voldown: () => remoteTap('voldown'), volup: () => remoteTap('volup'),
  telefono: () => openKeyboard(), notte: () => night(), chiudi: () => showBoard(false),
};
export const board = new Board({ send: emitKey, act: (name) => ACTS[name](), tick: () => tick(), changed: () => syncKeyboard() });

/** Un tasto del telecomando, premuto e lasciato: volume, play e finestre passano da lì. */
function remoteTap(name) {
  for (const keys of [KEY[name], 0]) transmit(bytes(8, (v) => { v.setUint8(0, 3); v.setUint16(2, keys, true); }));
}
function showBoard(on) {
  surface.reset();
  board.open = on;
  resize();
}
function toggleBoard() {
  const on = !board.open && !kb.open;
  closeKeyboard(true);
  showBoard(on);
}

/** I tasti dei computer: sopra la tastiera, nel posto libero sopra il sinistro del mouse, oppure nella barra se ci stanno. */
export function switches() {
  if (pcs.length < 2 || !(surface instanceof Trackpad)) return [];
  const n = pcs.length, c = surface.controls, free = view.w - safe.left - safe.right - 318 - 110;
  let r = null;
  if (board.open && !kb.open && board.strip) {
    const w = Math.min(board.strip.w, 200 * n);
    r = { ...board.strip, x: Math.round(board.strip.x + (board.strip.w - w) / 2), w, gap: 8 };
  } else if (c && !board.open) r = { x: c.left.x, y: c.kb.y, w: c.left.w, h: c.kb.h, gap: 8 };
  else if (free >= 64 * n) r = { x: safe.left + 318, y: safe.top + 2, w: Math.min(free, 84 * n), h: 28, gap: 4, bar: true };
  if (!r) return [];
  const w = Math.floor((r.w - r.gap * (n - 1)) / n);
  return pcs.map((p, i) => ({ pc: p, x: r.x + i * (w + r.gap), y: r.y, w, h: r.h, bar: r.bar }));
}
function paintSwitches() {
  const { ink, paper } = colors;
  for (const b of switches()) {
    const on = b.pc.chiave === pc.chiave, r = b.h / 2, name = b.pc.nome.toUpperCase(), cy = b.y + r, fg = on ? paper : ink;
    if (!b.bar) plate(g, [b.x + 3, b.y + 3, b.w, b.h], r, ink, ink);
    plate(g, [b.x, b.y, b.w, b.h], r, ink, on ? ink : paper);
    g.font = '20px Jersey';
    const lamp = on && b.w > 90 ? 16 : 0, tw = g.measureText(name).width, cx = b.x + b.w / 2;
    // la spia: rossa finché lo cerca, piena quando risponde
    if (lamp) { g.fillStyle = link.state === 'collegato' ? paper : RED; g.fill(pix(Math.round(cx - tw / 2 - 8), cy - 4, 8, 8, 4)); }
    g.save();
    g.beginPath(); g.rect(b.x + 6, b.y, b.w - 12, b.h); g.clip();
    put(name, cx + lamp / 2, cy + 1, 20, on && !lamp && link.state !== 'collegato' ? RED : fg);
    g.restore();
  }
}

function clearRepeat() {
  clearTimeout(kb.timer);
  clearInterval(kb.repeat);
  kb.timer = kb.repeat = null;
}
function paintMods() {
  for (const b of barra.querySelectorAll('[data-m]')) b.classList.toggle('si', (kb.mods & +b.dataset.m) !== 0);
}
function resetCampo() {
  campo.value = SENTINEL;
  try { campo.setSelectionRange(SENTINEL.length, SENTINEL.length); } catch { /* pazienza */ }
}
function placeBox(el, r) {
  Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
}
function sendKey(key, text = '', extraMods = 0) {
  const mods = (kb.mods | extraMods) & 15;
  if (kb.mods) { kb.mods = 0; paintMods(); }
  emitKey(mods, key, text);
}
function emitKey(mods, key, text = '') {
  if (key) return transmit(bytes(4, (v) => { v.setUint8(0, 4); v.setUint8(1, mods); v.setUint8(2, key); v.setUint8(3, 0); }));
  let chunk = '';
  const flush = () => {
    const raw = utf8.encode(chunk), b = new Uint8Array(4 + raw.length);
    b[0] = 4; b[1] = mods; b[2] = 0; b[3] = raw.length; b.set(raw, 4);
    transmit(b);
    mods = 0; chunk = '';
  };
  for (const ch of text) {
    if (utf8.encode(chunk + ch).length > 64) flush();
    chunk += ch;
  }
  if (chunk) flush();
}
function syncKeyboard() {
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
  const vv = window.visualViewport;
  kb.cover = kb.open && vv ? Math.max(0, Math.round(innerHeight - (vv.offsetTop + vv.height))) : 0;
  const modal = !$('menu').hidden || !$('messaggio').hidden || !$('avvio').hidden;
  const onPad = (prefs.mode === 'trackpad' || prefs.mode === 'mouse') && !modal;
  surface?.layout?.();
  const door = onPad && board.open && !(board.active & 16) ? board.key('telefono') : null;
  const settling = kb.open && performance.now() - kb.openedAt < 320;
  // Su iOS la tastiera del telefono si apre sempre solo se il dito tocca davvero il <textarea> (con user-select: text):
  // sta sopra il tasto con la faccina e ci resta 320 ms, così anche il `click` che iOS manda dopo atterra lì.
  campo.hidden = !(door || (kb.open && onPad));
  if (door && !kb.open) {
    kb.tapBox = { x: door.x, y: door.y, w: door.cw, h: door.ch };
    placeBox(campo, kb.tapBox);
    const wait = performance.now() - kb.closedAt < 260;
    campo.style.pointerEvents = wait ? 'none' : 'auto';
    if (wait) setTimeout(() => { if (!kb.open) campo.style.pointerEvents = 'auto'; }, 260);
  } else if (settling && kb.tapBox) placeBox(campo, kb.tapBox);
  else if (kb.open) {
    placeBox(campo, { x: 8, y: 40, w: 1, h: 1 });
    campo.style.pointerEvents = 'none';
  }
  barra.hidden = !(kb.open && onPad);
  if (!barra.hidden) {
    barra.style.bottom = `${kb.cover}px`;
    barra.style.paddingBottom = `${kb.cover > 20 ? 4 : Math.max(4, safe.bottom)}px`;
  }
  dirty();
}
function openKeyboard() {
  if (prefs.mode !== 'trackpad' && prefs.mode !== 'mouse') return;
  campo.hidden = false;
  if (!kb.open) { kb.open = true; kb.openedAt = performance.now(); setTimeout(syncKeyboard, 330); }
  resetCampo();
  campo.focus();
  syncKeyboard();
}
function closeKeyboard(force = false) {
  if (!force && performance.now() - kb.openedAt < 300) return;
  clearRepeat();
  const changed = kb.open || kb.mods;
  if (kb.open) kb.closedAt = performance.now();
  kb.open = false;
  kb.mods = 0;
  paintMods();
  if (document.activeElement === campo) campo.blur();
  if (changed) syncKeyboard();
}

campo.addEventListener('focus', () => {
  if (!kb.open) { board.reset(); kb.open = true; kb.openedAt = performance.now(); setTimeout(syncKeyboard, 330); }
  resetCampo();
  setTimeout(resetCampo, 0);
  syncKeyboard();
});
campo.addEventListener('touchend', () => { if (performance.now() - kb.closedAt > 260 && document.activeElement !== campo) campo.focus(); });
campo.addEventListener('click', () => { if (performance.now() - kb.closedAt > 260 && document.activeElement !== campo) campo.focus(); resetCampo(); });
$('chiudi-tastiera').addEventListener('touchstart', (e) => { e.preventDefault(); closeKeyboard(true); }, { passive: false });
$('chiudi-tastiera').onclick = () => closeKeyboard();
campo.addEventListener('blur', () => closeKeyboard(true));
window.visualViewport?.addEventListener('resize', syncKeyboard);
window.visualViewport?.addEventListener('scroll', syncKeyboard);

for (const el of barra.querySelectorAll('[data-m], [data-k]')) {
  let touched = 0;
  const down = () => {
    tick();
    if (el.dataset.m) { kb.mods ^= +el.dataset.m; paintMods(); return; }
    const k = +el.dataset.k;
    sendKey(k);
    clearRepeat();
    if (k >= 6 && k <= 9) kb.timer = setTimeout(() => { kb.repeat = setInterval(() => sendKey(k), 75); }, 380);
  };
  el.addEventListener('touchstart', (e) => { e.preventDefault(); touched = performance.now(); down(); }, { passive: false });
  el.addEventListener('mousedown', (e) => { e.preventDefault(); if (performance.now() - touched > 400) down(); });
  for (const n of ['touchend', 'touchcancel', 'mouseup', 'mouseleave']) el.addEventListener(n, clearRepeat);
}

const hwMods = (e) => (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0);
campo.addEventListener('keydown', (e) => {
  const hm = hwMods(e);
  if (e.key === 'Tab' || e.key === 'Escape' || e.key.startsWith('Arrow') || e.key === 'Delete') {
    e.preventDefault(); sendKey(SPECIAL[e.key], '', hm); resetCampo();
  } else if (e.metaKey || e.ctrlKey || e.altKey) {
    if (SPECIAL[e.key]) { e.preventDefault(); sendKey(SPECIAL[e.key], '', hm); resetCampo(); }
    else if (e.key.length === 1) { e.preventDefault(); sendKey(0, e.key, hm); resetCampo(); }
  } else if (e.key === 'Backspace' && !campo.value.length) {
    e.preventDefault(); sendKey(2); resetCampo();
  }
});
campo.addEventListener('input', () => {
  const v = campo.value;
  let pre = 0;
  while (pre < SENTINEL.length && v[pre] === '_') pre++;
  let suf = 0;
  while (pre + suf < SENTINEL.length && suf < v.length - pre && v[v.length - 1 - suf] === '_') suf++;
  const del = SENTINEL.length - (pre + suf), ins = v.slice(pre, v.length - suf);
  resetCampo();
  for (let i = 0; i < del; i++) sendKey(2);
  if (ins === '\n' || ins === '\r\n') sendKey(1);
  else if (ins === ' ' && kb.mods) sendKey(5);
  else if (ins) sendKey(0, ins);
});

// ---------------------------------------------------------------- trackpad

const bytes = (n, f) => { const b = new Uint8Array(n); f(new DataView(b.buffer)); return b; };
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const near = (p, x, y) => Math.hypot(p.x - x, p.y - y);

/**
 * Imita il Magic Trackpad: tutta la superficie è vetro, i clic sono tocchi (li decide il PC).
 * Force Touch: dove il telefono sente la pressione basta premere forte; altrove si fa
 * doppio tocco e si tiene il dito fermo un attimo.
 */
class Trackpad {
  tall = null;
  bar = 34;
  touches = new Map();
  btnTouches = new Map();
  next = 1;
  force = false;
  wheel = null;
  middle = false;
  rolled = 0;
  lastTap = { at: -1e9, p: null };
  held = null;
  /** Punti CSS in un millimetro: 460 ppi gli iPhone a 3x, 160 dp per pollice gli Android. */
  perMM = isApple ? (devicePixelRatio > 2 ? 460 / 3 : 163) / 25.4 : 160 / 25.4;
  /** true se le dita danno una pressione vera (non sempre 0 o 1) */
  pressure = false;
  constructor(classic = false) { this.classic = classic; }

  /** Lo stesso della tastiera, così i bordi sono in fila. */
  get margin() { return view.h > view.w ? 5 : 8; }
  /** Da sotto: la tastiera del telefono con la sua barra, oppure la nostra. */
  get bottom() {
    if (kb.open) return kb.cover > 20 ? kb.cover + 50 : Math.max(4, safe.bottom) + 46;
    return board.open ? view.h - board.top : safe.bottom;
  }
  /** Col telefono sdraiato la tastiera prende tutto lo schermo. */
  get covered() { return board.open && !kb.open && board.full; }
  /** I comandi del mouse: due tasti con la rotella in mezzo, e sopra il destro quello della tastiera. */
  controlsOver(bottom) {
    if (!this.classic) return null;
    const m = this.margin, rawH = view.h - safe.top - this.bar - bottom, compact = rawH < 250, gap = compact ? 6 : 8;
    const btnH = compact ? 40 : rawH > 560 ? 108 : 56, kbH = compact ? 30 : 40, mid = 56;
    const x = safe.left + m, W = view.w - safe.left - safe.right - 2 * m - 3, w = Math.floor((W - mid) / 2), y = Math.floor(view.h - bottom - m - btnH);
    return {
      used: btnH + kbH + 2 * gap + m, x, y, W, h: btnH,
      left: { x, y, w, h: btnH }, wheel: { x: x + w, y, w: W - 2 * w, h: btnH }, right: { x: x + W - w, y, w, h: btnH },
      kb: { x: x + W - w, y: y - gap - kbH, w, h: kbH },
    };
  }
  areaOver(bottom) {
    const used = this.controlsOver(bottom)?.used ?? 0;
    return { y: safe.top + this.bar, h: Math.max(0, view.h - safe.top - this.bar - bottom - used) };
  }
  get controls() { return this.covered ? null : this.controlsOver(this.bottom); }
  get area() { return this.covered ? { y: safe.top + this.bar, h: 0 } : this.areaOver(this.bottom); }
  hit(r, p) { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }
  down(id, p, force) {
    const a = this.area, c = this.controls, now = performance.now(), sw = switches().find((r) => this.hit({ x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 }, p));
    if (sw) return choose(sw.pc);
    if (p.y < a.y) {
      if (p.x >= safe.left + 226 && p.x < safe.left + 312) return toggleBoard();
      return openMenu(p.x >= safe.left + 138 && p.x < safe.left + 226);
    }
    if (board.open && !kb.open && p.y >= board.box.y - 4) return board.down(id, p);
    if (board.open && !kb.open && p.y >= board.top) return;
    if (this.covered) return;
    if (c) {
      if (this.hit(c.kb, p)) return toggleBoard();
      if (this.hit(c.wheel, p)) { this.wheel ??= { id, from: p, at: now, on: false, y: 0 }; return dirty(); }
      if (this.hit(c.left, p)) { this.btnTouches.set(id, 1); tick(); return this.publish(); }
      if (this.hit(c.right, p)) { this.btnTouches.set(id, 2); tick(); return this.publish(); }
      if (p.y > a.y + a.h) return;
    }
    this.touches.set(id, { n: this.next, p, from: p, at: now });
    this.next = this.next % 65535 + 1;
    clearTimeout(this.held?.timer);
    this.held = null;
    if (this.touches.size === 1 && now - this.lastTap.at < 260 && near(p, this.lastTap.p.x, this.lastTap.p.y) < 12 * this.perMM) {
      this.held = { id, timer: setTimeout(() => this.press(), 650) };
    }
    this.feel(force);
    this.publish();
  }
  move(id, p, force) {
    if (this.wheel?.id === id) return this.roll(p);
    const t = this.touches.get(id);
    if (!t) return;
    t.p = p;
    if (this.held?.id === id && near(p, t.from.x, t.from.y) > 2.5 * this.perMM) { clearTimeout(this.held.timer); this.held = null; }
    this.feel(force);
  }
  /** La rotella: per il PC sono due dita affiancate che scorrono, quindi c'è anche l'inerzia. */
  roll(p) {
    const w = this.wheel, dy = p.y - w.from.y, h = this.area.h;
    if (!w.on) {
      if (Math.abs(dy) < 5 || h < 40) return;
      Object.assign(w, { on: true, ids: [this.next, this.next + 1], base: dy > 0 ? 0.08 * h : 0.92 * h, y: 0 });
      this.next = (this.next + 1) % 65534 + 1;
      this.publish();   // prima le dita ferme, poi il movimento
    }
    w.y = dy * 2.5;
  }
  up(id) {
    if (board.up(id) || this.btnTouches.delete(id)) return;
    if (this.wheel?.id === id) {
      const w = this.wheel;
      this.wheel = null;
      this.rolled += w.y;
      if (w.on || performance.now() - w.at > 400) return;
      tick();
      this.middle = true; this.publish(); this.middle = false;   // premuta e lasciata: clic centrale
      return;
    }
    const t = this.touches.get(id), now = performance.now();
    if (!t) return;
    this.touches.delete(id);
    const quick = now - t.at < 250 && near(t.p, t.from.x, t.from.y) < 2 * this.perMM;
    if (quick && this.touches.size === 0 && !this.force) tick();
    this.lastTap = quick && this.touches.size === 0 ? { at: now, p: t.p } : { at: -1e9, p: null };
    if (this.held?.id === id) { clearTimeout(this.held.timer); this.held = null; }
    if (this.touches.size === 0) this.force = false;
  }
  /** Pressione vera: i telefoni che la misurano danno valori fra 0 e 1. */
  feel(force) {
    if (!(force > 0.02 && force < 0.98) && !this.pressure) return;
    this.pressure = true;
    if (force > 0.8 && this.touches.size === 1) this.press();
  }
  press() {
    this.held = null;
    if (this.force || this.touches.size !== 1) return;
    this.force = true;
    tick(true);
    this.publish();
  }
  reset() { board.reset(); this.wheel = null; this.touches.clear(); this.btnTouches.clear(); this.force = false; clearTimeout(this.held?.timer); this.held = null; this.publish(); }
  layout() { this.publish(); }
  get buttons() {
    let b = (this.force ? 8 : 0) | (this.middle ? 4 : 0);
    for (const v of this.btnTouches.values()) b |= v;
    return b;
  }
  publish() {
    // coperto dalla tastiera il trackpad resta della sua misura, senza dita: al PC non deve sembrare un altro
    const a = this.covered ? this.areaOver(safe.bottom) : this.area, k = 100 / this.perMM, cents = (v, max) => Math.round(clamp(v, 0, max) * k);
    if (!view.w || (!this.classic && !(a.h * k > 1000))) return;
    const pw = Math.max(1200, cents(view.w, view.w)), ph = Math.max(1200, cents(a.h, a.h));
    const w = this.wheel, mid = view.w / 2;
    const rolling = w?.on && !this.touches.size ? w.ids.map((n, i) => ({ n, p: { x: mid + 80 * i - 40, y: a.y + w.base + w.y } })) : null;
    const f = rolling ?? (a.h > 10 && !this.covered ? [...this.touches.values()].slice(0, 5) : []);
    send(bytes(7 + 6 * f.length, (v) => {
      v.setUint8(0, 1); v.setUint16(1, pw, true); v.setUint16(3, ph, true);
      v.setUint8(5, this.buttons); v.setUint8(6, f.length);
      f.forEach((t, i) => {
        v.setUint16(7 + 6 * i, t.n, true); v.setUint16(9 + 6 * i, cents(t.p.x, view.w), true); v.setUint16(11 + 6 * i, cents(t.p.y - a.y, a.h), true);
      });
    }));
    dirty();
  }
  paint() {
    const { ink, paper } = colors, a = this.area, m = this.margin;
    g.fillStyle = paper; g.fillRect(0, 0, view.w, a.y);
    g.fillStyle = ink; g.fillRect(0, a.y - 2, view.w, 2);
    const ty = a.y - this.bar / 2;
    put('◆ MouseTroller', safe.left + 14, ty, 20, ink, 'left');
    put('Controller', safe.left + 146, ty, 20, ink, 'left');
    const typing = kb.open || board.open;
    if (typing) { g.fillStyle = ink; g.fillRect(safe.left + 228, Math.max(0, a.y - this.bar), 80, this.bar - 2); }
    put('Tastiera', safe.left + 268, ty, 20, typing ? paper : ink, 'center');
    const bar = switches().filter((b) => b.bar);
    let st = status(), avail = view.w - safe.left - safe.right - 324 - bar.reduce((s, b) => s + b.w + 6, 0);
    g.font = '19px VT';
    if (g.measureText(st).width > avail && link.state === 'collegato' && !link.weak && !link.ricerca) st = link.name;   // in piedi il ritardo non ci sta
    if (avail > 40 && g.measureText(st).width > avail) {
      while (st.length > 4 && g.measureText(st + '…').width > avail) st = st.slice(0, -1);
      st += '…';
    }
    if (avail > 40) put(st, view.w - safe.right - 14, ty, 19, statusColor(), 'right', 'VT');
    if (!this.covered) this.glass(a, m);
    if (board.open && !kb.open) board.paint(g, colors, view.scale);
    paintSwitches();
  }
  /** La lastra di vetro, con l'ombra piena delle finestre, e sotto il mouse. */
  glass(a, m) {
    const { ink, paper } = colors, c = this.controls, x = safe.left + m, y = a.y + m, w = Math.floor(view.w - safe.left - safe.right - 2 * m - 3);
    const h = Math.floor(Math.max(24, a.h - (c ? m : 2 * m))), fg = this.force ? paper : ink, r = Math.min(28, h / 2);
    plate(g, [x + 3, y + 3, w, h], r, ink, ink);
    plate(g, [x, y, w, h], r, ink, this.force ? ink : paper);
    if (this.touches.size === 0 && h > (c ? 190 : 330)) {
      const lines = c
        ? ['striscia per muovere · due dita per scorrere', 'tieni il sinistro per trascinare']
        : ['un dito muove · tocca per il clic', 'due dita: scorri, pizzica, gira · tocca per il destro',
          'doppio tocco e tieni: trascina (fermo: Cerca)', 'tre dita in giro: spazi e finestre'];
      g.font = '18px VT';
      const fs = Math.min(18, 18 * (w - 24) / Math.max(...lines.map((l) => g.measureText(l).width)));
      lines.forEach((l, i) => put(l, view.w / 2, y + h - 18 - (fs + 3) * (lines.length - 1 - i), fs, fg, 'center', 'VT'));
    }
    for (const t of this.touches.values()) plate(g, [Math.round(t.p.x) - 27, Math.round(t.p.y) - 27, 54, 54], 27, fg, this.force ? ink : paper, 2, 4);
    if (this.force) put('CERCA', view.w / 2, y + 30, 24, paper);
    if (c) this.mouse(c);
  }
  /** Il mouse visto da sopra: un ciottolo solo, diviso dalla rotella. */
  mouse(c) {
    const { ink, paper } = colors, held = this.buttons, r = Math.min(56, Math.floor(c.h / 2)), { left, right, wheel } = c;
    plate(g, [c.x + 3, c.y + 3, c.W, c.h], r, ink, ink);
    plate(g, [c.x, c.y, c.W, c.h], r, ink, paper);
    if (held & 1) plate(g, [left.x, left.y, left.w, left.h], [r, 0, 0, r], ink, ink);
    if (held & 2) plate(g, [right.x, right.y, right.w, right.h], [0, r, r, 0], ink, ink);
    g.fillStyle = ink; g.fillRect(wheel.x, c.y, 2, c.h); g.fillRect(wheel.x + wheel.w - 2, c.y, 2, c.h);
    put('SINISTRO', left.x + left.w / 2, c.y + c.h / 2, 20, held & 1 ? paper : ink);
    put('DESTRO', right.x + right.w / 2, c.y + c.h / 2, 20, held & 2 ? paper : ink);
    // la rotella: le tacche girano col dito
    const w = 28, h = Math.min(c.h - 12, 72), x = Math.round(wheel.x + (wheel.w - w) / 2), y = Math.round(c.y + (c.h - h) / 2);
    plate(g, [x, y, w, h], 12, ink, this.wheel ? ink : paper);
    g.save(); g.clip(pix(x + 4, y + 4, w - 8, h - 8, 8)); g.fillStyle = this.wheel ? paper : ink;
    const turn = Math.round((this.rolled + (this.wheel?.y ?? 0)) / 5) * 2;
    for (let i = ((turn % 8) + 8) % 8 - 8; i < h; i += 8) g.fillRect(x + 6, y + i, w - 12, 3);
    g.restore();
    const k = c.kb, cy = k.y + k.h / 2, on = kb.open || board.open;
    plate(g, [k.x + 3, k.y + 3, k.w, k.h], k.h / 2, ink, ink);
    plate(g, [k.x, k.y, k.w, k.h], k.h / 2, ink, on ? ink : paper);
    g.font = '20px Jersey';
    const label = on ? 'CHIUDI TASTIERA' : 'TASTIERA', tw = g.measureText(label).width, ix = Math.round(k.x + (k.w - tw - 38) / 2), col = on ? paper : ink;
    // tre tasti tondi, l'ultimo colorato
    for (let i = 0; i < 3; i++) { g.fillStyle = i === 2 ? RED : col; g.fill(pix(ix + 10 * i, cy - 4, 8, 8, 4)); }
    put(label, ix + 38 + tw / 2, cy, 20, col);
  }
}

// ---------------------------------------------------------------- controller

const STICK = 62;
/** Otto direzioni da 45 gradi. */
function cross(p, [x, y]) {
  const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy), edge = Math.sin(Math.PI / 8) * d, out = [];
  if (d > 12 && Math.abs(dx) > edge) out.push(dx > 0 ? 'right' : 'left');
  if (d > 12 && Math.abs(dy) > edge) out.push(dy > 0 ? 'down' : 'up');
  return out;
}

class Surface {
  touches = new Map();
  lit = new Set();
  constructor(model) { this.m = model; this.tall = !!model.tall; }
  /** Dallo schermo alle coordinate del modello. */
  get unit() { return this.tall ? Math.min(view.w / 430, view.h / 932) : Math.min(view.w / 932, view.h / 430); }
  get top() { return this.tall ? (view.h - 932 * this.unit) / 2 : 0; }
  local(p) { return { x: (p.x - view.w / 2) / this.unit, y: (p.y - this.top) / this.unit }; }
  reset() { this.touches.clear(); this.update(); }
  layout() { this.update(); }
  publish() { this.update(); }
  light(set) {
    const fresh = [...set].some((a) => !this.lit.has(a));
    this.lit = set;
    if (fresh) tick();
  }
  paint() {
    g.save();
    g.translate(view.w / 2, this.top);
    g.scale(this.unit, this.unit);
    draw(g, this.m, colors, (a) => this.lit.has(String(a)), this.sticks?.());
    this.extra?.();
    this.isTab = tab(this.m.name, 0, this.tall ? 4 : 8);
    g.restore();
  }
}

class Pad extends Surface {
  lifted = {};
  down(id, q) {
    const p = this.local(q);
    if (this.isTab?.(p)) return openMenu();
    this.touches.set(id, { ...this.role(p), p });
    this.update();
  }
  move(id, q) {
    const t = this.touches.get(id);
    if (!t) return;
    t.p = this.local(q);
    const d = t.stick && near(t.p, ...t.origin);
    // oltre il bordo la levetta segue il pollice: per tornare indietro basta invertire, senza rifare la strada
    if (d > STICK) t.origin = [t.p.x - (t.p.x - t.origin[0]) * STICK / d, t.p.y - (t.p.y - t.origin[1]) * STICK / d];
  }
  up(id) {
    const t = this.touches.get(id);
    if (t?.stick) this.lifted[t.stick] = performance.now();
    this.touches.delete(id);
  }
  role(p) {
    const { m } = this;
    if (this.sliding(p).length) return { slide: true };
    const k = m.keys.find((k) => !k.slides && Math.abs(p.x - k.x) < k.w / 2 + 4 && Math.abs(p.y - k.y) < k.h / 2 + 10);
    if (k) return { act: k.act };
    if (near(p, m.dpad[0], m.dpad[1]) < m.dpad[2] * 1.15) return { dpad: true };
    const side = p.x > 0 ? 'right' : 'left';
    if (m[side]) {
      // la levetta nasce sotto il pollice; due tocchi rapidi = clic (L3/R3), tenuto finché resta il pollice
      const click = m.keys.some((k) => k.act === 'l3') && performance.now() - (this.lifted[side] ?? -1e9) < 250;
      return { stick: side, origin: [p.x, p.y], click };
    }
    // senza levette tutta la metà sinistra comanda la croce
    return side === 'left' && p.y > 90 ? { dpad: true } : {};
  }
  /** Tasti sotto il pollice destro: il più vicino e, se si sta a metà, anche quello accanto. */
  sliding(p) {
    const list = this.m.keys.filter((k) => k.slides).map((k) => [k.act, near(p, k.x, k.y) / (k.w / 2)]).filter((e) => e[1] < 1.35);
    const best = Math.min(...list.map((e) => e[1]));
    return list.filter((e) => e[1] - best < 0.4).map((e) => e[0]);
  }
  update() {
    const on = new Set(), axis = { left: [0, 0], right: [0, 0] };
    const press = (a) => { on.add(String(a)); if (Array.isArray(a)) { if (a[1]) axis.right[0] = a[1]; if (a[2]) axis.right[1] = a[2]; } };
    for (const t of this.touches.values()) {
      if (t.act) press(t.act);
      if (t.slide) this.sliding(t.p).forEach(press);
      if (t.dpad) cross(t.p, this.m.dpad).forEach(press);
      if (t.stick) {
        if (t.click) press(t.stick === 'left' ? 'l3' : 'r3');
        const d = near(t.p, ...t.origin) / STICK, dead = 0.06, k = d > dead ? (Math.min(d, 1) - dead) / (1 - dead) / d / STICK : 0;
        axis[t.stick] = [(t.p.x - t.origin[0]) * k, (t.p.y - t.origin[1]) * k];
      }
    }
    this.light(on);
    const bits = Object.entries(BIT).reduce((m, [n, b]) => (on.has(n) ? m | b : m), 0);
    send(bytes(13, (v) => {
      v.setUint8(0, 2); v.setUint16(1, bits, true);
      [...axis.left, ...axis.right].forEach((a, i) => v.setInt16(3 + 2 * i, Math.round(clamp(a, -1, 1) * 32767), true));
      v.setUint8(11, on.has('lt') ? 255 : 0); v.setUint8(12, on.has('rt') ? 255 : 0);
    }));
    dirty();
  }
  sticks() {
    return ['left', 'right'].filter((s) => this.m[s]).map((s) => {
      const t = [...this.touches.values()].find((t) => t.stick === s);
      return t ? { ring: t.origin, knob: [t.p.x, t.p.y] } : { ring: this.m[s], knob: this.m[s] };
    });
  }
}

// ---------------------------------------------------------------- telecomando e puntatore

const REST = 'riposo';
class Remote extends Surface {
  gyro = REST;         // riposo, acceso, negato
  up3 = null;          // direzione «in alto» nelle coordinate del telefono
  carry = [0, 0];
  constructor(model = REMOTE) {
    super(model);
    this.onMotion = (e) => this.motion(e);
    this.again = window.isSecureContext && store.get('giroscopio') === '1';   // acceso l'altra volta: si riaccende al primo tocco
  }
  get pointing() { return [...this.touches.values()].some((t) => t.point); }
  down(id, q) {
    const p = this.local(q), { m } = this, z = m.point;
    if (this.isTab?.(p)) return openMenu();
    let k = m.keys.find((k) => k.round && near(p, k.x, k.y) < k.w / 2 + 5) ?? m.keys.find((k) => !k.round && Math.abs(p.x - k.x) < k.w / 2 + 3 && Math.abs(p.y - k.y) < k.h / 2 + 7);
    if (!k && this.isSwitch(p)) return this.wantsSwitch = true;
    const inZone = z && Math.abs(p.x - z.x) < z.w / 2 && Math.abs(p.y - z.y) < z.h / 2;
    this.touches.set(id, k ? { act: k.act, p } : inZone ? { point: true, p } : near(p, m.dpad[0], m.dpad[1]) < m.dpad[2] * 1.2 ? { dpad: true, p } : { p });
    this.update();
  }
  move(id, q) {
    const t = this.touches.get(id), p = this.local(q);
    if (!t) return;
    // senza giroscopio la zona si usa strisciando il dito
    if (t.point && this.gyro !== 'acceso') this.shift((p.x - t.p.x) * 2.6, (p.y - t.p.y) * 2.6);
    t.p = p;
  }
  up(id) { this.touches.delete(id); }
  /** Al rilascio del dito: i permessi si possono chiedere solo da lì. */
  released() {
    if (this.wantsSwitch || this.again) this.toggle();
    this.wantsSwitch = this.again = false;
  }
  isSwitch(p) { const z = this.m.point; return z && Math.abs(p.x) < 130 && Math.abs(p.y - (z.y + z.h / 2 - 22)) < 26; }
  reset() { this.carry = [0, 0]; super.reset(); }
  shift(x, y) { this.carry[0] += x; this.carry[1] += y; }
  update() {
    const on = new Set();
    for (const t of this.touches.values()) {
      if (t.act) on.add(t.act);
      if (t.dpad) this.arrows(t.p).forEach((a) => on.add(a));
    }
    this.light(on);
    this.flush();
    dirty();
  }
  arrows(p) { return cross(p, this.m.dpad); }
  flush() {
    const [x, y] = this.carry.map((v) => clamp(Math.trunc(v), -32000, 32000));
    this.carry[0] -= x; this.carry[1] -= y;
    const keys = Object.entries(KEY).reduce((m, [n, b]) => (this.lit.has(n) ? m | b : m), 0);
    const body = (dx, dy) => bytes(8, (v) => {
      v.setUint8(0, 3); v.setUint8(1, (this.lit.has('click') ? 1 : 0) | (this.lit.has('right-click') ? 2 : 0));
      v.setUint16(2, keys, true); v.setInt16(4, dx, true); v.setInt16(6, dy, true);
    });
    link.body = body(0, 0);   // i battiti ripetono i tasti, non lo spostamento
    transmit(body(x, y));
  }
  async toggle() {
    if (this.gyro === 'acceso') { store.set('giroscopio', '0'); return this.stop(); }
    if (!window.isSecureContext) {
      return message('Giroscopio', 'I browser danno il giroscopio solo alle pagine https. Si apre la stessa pagina in https: il browser dirà che il certificato non è verificato, perché l\'ha fatto il tuo PC. Scegli di proseguire (su iPhone: «Mostra dettagli», poi in fondo «consultare il sito web» e «Vai al sito web»; se l’avviso resta, ricarica la pagina una volta).',
        [['Apri in https', () => { location.href = `https://${location.host}/`; }], ['Lascia stare', null]]);
    }
    try {
      if (!window.DeviceMotionEvent) throw 0;
      if (DeviceMotionEvent.requestPermission && await DeviceMotionEvent.requestPermission() !== 'granted') throw 0;
      store.set('giroscopio', '1');
      this.start();
    } catch {
      store.set('giroscopio', '0');
      message('Giroscopio', 'Il telefono ha negato il permesso. Chiudi la pagina, riaprila e rispondi «Consenti».', [['Va bene', null]]);
    }
  }
  start() { this.gyro = 'acceso'; addEventListener('devicemotion', this.onMotion); dirty(); }
  stop() { this.gyro = REST; removeEventListener('devicemotion', this.onMotion); dirty(); }
  motion(e) {
    const a = e.accelerationIncludingGravity, r = e.rotationRate;
    if (!a || a.x === null || !r || r.alpha === null) return;
    const sign = isApple ? -1 : 1, n = Math.hypot(a.x, a.y, a.z) || 1, now = [a.x, a.y, a.z].map((v) => sign * v / n);   // iOS e Android hanno il segno opposto
    this.up3 = this.up3 ? this.up3.map((v, i) => v + 0.05 * (now[i] - v)) : now;
    if (!this.pointing) return;
    // destra/sinistra = giro attorno alla verticale; su/giù = giro attorno all'asse orizzontale di traverso al telefono
    const w = [r.alpha, r.beta, r.gamma], u = this.up3, side = [u[2], 0, -u[0]], l = Math.hypot(...side);
    const lateral = l > 0.3 ? side.map((v) => v / l) : [1, 0, 0], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const yaw = dot(w, u), pitch = dot(w, lateral), speed = Math.hypot(yaw, pitch);
    if (speed < 0.6) return;   // sotto è il tremolio della mano
    const dt = Math.min(e.interval > 1 ? e.interval / 1000 : e.interval || 0.016, 0.05), gain = 26 * Math.min(0.6 + speed / 60, 1.8);   // punti per grado
    this.shift(-yaw * dt * gain, -pitch * dt * gain);
    this.flush();
  }
  extra() {
    const { ink, paper } = colors, z = this.m.point, on = this.pointing;
    if (!z) return;
    const x = z.x - z.w / 2, y = z.y - z.h / 2, l = y + z.label, s = y + z.h - 40;
    g.fillStyle = on ? ink : g.createPattern(dither, 'repeat');
    g.fillRect(x, y, z.w, z.h);
    g.strokeStyle = ink; g.lineWidth = 3; g.strokeRect(x, y, z.w, z.h);
    const gyro = this.gyro === 'acceso';
    g.fillStyle = on ? ink : paper; g.fillRect(-118, l, 236, 56);
    put(this.swipes ? 'FRECCE' : 'PUNTA', 0, l + 18, 34, on ? paper : ink);
    put(gyro ? 'tieni premuto e muovi il telefono' : this.swipes ? 'striscia · tocca per OK' : z.hint, 0, l + 44, 18, on ? paper : ink, 'center', 'VT');
    if (this.swipes) return;
    g.fillStyle = gyro ? ink : paper; g.beginPath(); g.roundRect(-100, s, 200, 36, 5); g.fill(); g.stroke();
    put(gyro ? 'GIROSCOPIO ACCESO' : 'ACCENDI GIROSCOPIO', 0, s + 18, 20, gyro ? paper : ink);
  }
}

// ---------------------------------------------------------------- telecomando della TV (solo nell'app: un browser non può parlare con la TV)

const tv = { stato: 'cerco', nome: '', io: '', manca: false };
/** «blu»: per la TV il tablet è una tastiera Bluetooth, non serve la rete. «wifi»: più cose (puntatore, elenco delle app, accensione), ma sulla stessa rete. */
const tvVia = () => store.get('tv-via', 'blu');
function setTvVia(v) { store.set('tv-via', v); Object.assign(tv, { stato: 'cerco', nome: '' }); surface.reset(); chiedi('ciao', { via: v }); dirty(); }
const chiedi = (cosa, altro) => ponte.tv(JSON.stringify({ cosa, ...altro }));
const TV_DICE = { cerco: 'cerco la TV…', permesso: 'sulla TV: «Consenti»', spenta: 'TV spenta o fuori rete', accendo: 'accendo la TV…', nessuna: 'nessuna TV trovata', rete: 'manca il Wi-Fi', negata: 'manca il permesso', cambiata: 'non è la TV di prima', scegli: 'quale TV?',
  abbina: 'TV da abbinare', attesa: 'aspetto la TV…', 'blu-permesso': 'manca il permesso', 'blu-spento': 'Bluetooth spento', 'blu-occupato': 'Bluetooth occupato', 'blu-no': 'non si può via Bluetooth' };
const REPEAT = new Set(['up', 'down', 'left', 'right', 'volup', 'voldown', 'chup', 'chdown']);

class TvRemote extends Remote {
  constructor() { super(TV); this.sent = 0; }
  status() { return tv.manca ? 'tasto che la TV non ha' : tv.stato === 'collegata' ? tv.nome : tv.stato === 'spenta' && this.swipes ? 'TV spenta o lontana' : TV_DICE[tv.stato] ?? tv.stato; }
  /** Una tastiera non ha il puntatore: la zona fa da frecce. */
  get swipes() { return tvVia() === 'blu'; }
  isSwitch(p) { return !this.swipes && super.isSwitch(p); }
  /** Una direzione sola: in diagonale la TV riceverebbe due frecce. */
  arrows(p) {
    const dx = p.x - this.m.dpad[0], dy = p.y - this.m.dpad[1];
    if (Math.hypot(dx, dy) < 12) return [];
    return [Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')];
  }
  /** I tasti tenuti li ripete la pagina, un clic alla volta: se il collegamento cade il volume non continua a salire da solo. */
  light(set) {
    const fresh = [...set].filter((a) => !this.lit.has(a));
    super.light(set);
    if (this.held && !set.has(this.held)) { clearTimeout(this.timer); this.held = null; }
    for (const a of fresh) this.press(a);
  }
  press(a) {
    const key = { up: 'KEY_UP', down: 'KEY_DOWN', left: 'KEY_LEFT', right: 'KEY_RIGHT' }[a] ?? this.m.keys.find((k) => k.act === a)?.tv;
    if (!key || this.swipes && tv.stato !== 'collegata') return this.later = a;   // apre qualcosa: si fa al rilascio, altrimenti il dito preme anche quello che compare sotto
    chiedi('tasto', { tasto: key });
    if (!REPEAT.has(a)) return;
    clearTimeout(this.timer);
    this.held = a;
    const again = () => { chiedi('tasto', { tasto: key }); this.timer = setTimeout(again, 130); };
    this.timer = setTimeout(again, 450);
  }
  down(id, q) {
    this.later = null;
    super.down(id, q);
    const t = this.touches.get(id);
    if (t?.point) Object.assign(t, { from: t.p, since: performance.now() });
  }
  up(id) {
    const t = this.touches.get(id);
    if (t?.point && performance.now() - t.since < 250 && near(t.p, t.from.x, t.from.y) < 8) { if (this.swipes) chiedi('tasto', { tasto: 'KEY_ENTER' }); else chiedi('clic'); tick(); }
    super.up(id);
  }
  reset() { this.later = null; super.reset(); }
  stop() { clearTimeout(this.timer); clearTimeout(this.wait); this.held = null; super.stop(); }
  released() {
    super.released();
    const a = this.later;
    this.later = null;
    if (a && a !== 'pagina' && tv.stato !== 'collegata' && this.swipes) { if (tv.stato !== 'cerco') tvHelp(); return; }
    if (a === 'power') chiedi('accendi');
    if (a === 'pagina') { this.m = this.m === TV ? TV_NUMERI : TV; dirty(); }
    if (a === 'app') { if (tv.stato !== 'collegata') tvHelp(); else if (this.swipes) message('App della TV', 'Via Bluetooth la TV non dà l’elenco delle app. Premi HOME e scegli con le frecce; con SCRIVI puoi cercare dentro un’app.', [['Chiudi', null]]); else chiedi('elenco'); }
    if (a === 'scrivi') { if (tv.stato === 'collegata') tvWrite(); else tvHelp(); }
  }
  /** Lo spostamento parte al massimo trenta volte al secondo: di più la TV lo accoda. */
  flush() {
    if (this.swipes) {   // una freccia ogni centimetro scarso di dito
      const i = Math.abs(this.carry[0]) > Math.abs(this.carry[1]) ? 0 : 1, v = this.carry[i];
      if (Math.abs(v) < 110) return;
      this.carry = [0, 0];
      chiedi('tasto', { tasto: [['KEY_LEFT', 'KEY_RIGHT'], ['KEY_UP', 'KEY_DOWN']][i][+(v > 0)] });
      return tick();
    }
    const [x, y] = this.carry.map((v) => clamp(Math.trunc(v), -2000, 2000));
    if (!x && !y) return;
    const left = 33 - (performance.now() - this.sent);
    if (left > 0) { clearTimeout(this.wait); this.wait = setTimeout(() => this.flush(), left); return; }
    this.sent = performance.now();
    this.carry[0] -= x; this.carry[1] -= y;
    chiedi('muovi', { x, y });
  }
}

/** Che cosa fare quando la TV non è collegata. */
function tvHelp() {
  const again = ['Riprova', () => chiedi('riprova')], other = ['Cerca un’altra TV', () => chiedi('cerca')], no = ['Chiudi', null];
  const wifi = ['Samsung: usa il Wi-Fi', () => setTvVia('wifi')], blu = ['Usa il Bluetooth', () => setTvVia('blu')], pair = ['Abbina una TV', () => tvBrand(tvPair)];
  if (tvVia() === 'blu') return message(...({
    abbina: ['Abbina la TV', 'Si fa una volta sola e non serve il Wi-Fi: per la TV il tablet è una tastiera Bluetooth. Va con le TV che accettano una tastiera Bluetooth: Samsung, Google TV, Android TV, Fire TV, LG, Apple TV e altre.', [pair, wifi, no]],
    attesa: ['Abbina la TV', 'La TV non si è ancora collegata.', [pair, ['Chiama quelle già abbinate', () => chiedi('riprova')], no]],
    'blu-permesso': ['Permesso', 'Per parlare con la TV l’app ha bisogno del permesso «Dispositivi nelle vicinanze».', [['Dai il permesso', () => ponte.blu('permesso')], no]],
    'blu-spento': ['Bluetooth spento', 'Accendi il Bluetooth: il telecomando della TV passa da lì.', [['Apri il Bluetooth', () => ponte.blu('impostazioni')], no]],
    'blu-occupato': ['Bluetooth', 'Un’altra app sta già facendo da tastiera Bluetooth: chiudila e riprova.', [again, no]],
    'blu-no': ['Bluetooth', 'Questo dispositivo non può fare da tastiera Bluetooth. Per le TV Samsung resta il Wi-Fi.', [wifi, no]],
    cerco: ['TV', 'Sto chiamando la TV: ci può mettere qualche secondo.', [no]],
  }[tv.stato] ?? ['TV', 'Nessuna delle TV abbinate risponde. Molte, da spente, spengono anche il Bluetooth: accendila col suo telecomando e il tablet si ricollega da solo.', [again, pair, wifi, no]]));
  const text = {
    nessuna: ['Nessuna TV', 'Accendi la TV e controlla che sia sulla stessa rete Wi-Fi del tablet. Funziona con le TV Samsung in rete, dal 2016 in poi.', [other, blu, no]],
    negata: ['Permesso', 'La TV non ha dato il permesso. Tocca Riprova e poi, sulla TV, scegli «Consenti». Se la domanda non compare: Impostazioni della TV → Generali → Gestione dispositivi esterni → Gestione connessione dispositivi.', [again, no]],
    cambiata: ['Attenzione', 'A quell’indirizzo risponde una TV con un certificato diverso da quello di prima. Può succedere dopo un aggiornamento o un ripristino. Se la TV è la tua, cercala di nuovo.', [other, no]],
    rete: ['Wi-Fi', 'Il tablet non è in Wi-Fi: collegalo alla stessa rete della TV, oppure usa il Bluetooth.', [blu, again, no]],
    permesso: ['Permesso', 'Sulla TV è comparsa una domanda: scegli «Consenti» col suo telecomando. Serve una volta sola.', [no]],
  }[tv.stato] ?? ['TV', 'La TV non risponde. Prova con ACCESO, oppure accendila col suo telecomando.', [again, other, blu, no]];
  message(...text);
}
const TV_MARCHE = { samsung: 'Samsung', google: 'Google TV · Android TV', fire: 'Fire TV', lg: 'LG', apple: 'Apple TV', altra: 'Un’altra' };
const TV_DOVE = {
  samsung: 'Impostazioni → Generali → Gestione dispositivi esterni → Gestione tastiera (o Gestione dispositivi di input) → Aggiungi tastiera Bluetooth. Sui modelli nuovi: Impostazioni → Connessione',
  google: 'Impostazioni → Telecomandi e accessori → Abbina un accessorio',
  fire: 'Impostazioni → Telecomandi e dispositivi Bluetooth → Altri dispositivi Bluetooth → Aggiungi',
  lg: 'Impostazioni → Generali → Dispositivi → la voce per collegare una tastiera o un dispositivo Bluetooth (cambia con l’anno)',
  apple: 'Impostazioni → Telecomandi e dispositivi → Bluetooth',
  altra: 'nelle Impostazioni cerca la voce per aggiungere una tastiera o un accessorio Bluetooth. Se non c’è, la TV si comanda solo a infrarossi e il tablet non li ha',
};
const tvBrand = (then) => message('Che TV è?', 'Ogni marca capisce tasti diversi.', [...Object.entries(TV_MARCHE).map(([id, name]) => [name, () => then(id)]), ['Chiudi', null]]);
function tvPair(marca) {
  chiedi('abbina', { marca });
  ponte.blu('visibile');
  message('Adesso sulla TV', `1. Qui rispondi «Consenti».\n2. Col telecomando della TV: ${TV_DOVE[marca]}.\n3. Scegli «${tv.io || 'questo tablet'}» e accetta su tutti e due.\n\nNon compare? Fatti trovare di nuovo, oppure apri il Bluetooth qui, tocca il nome della TV e torna nell’app.`,
    [['Fatti trovare di nuovo', () => tvPair(marca)], ['Apri il Bluetooth', () => ponte.blu('impostazioni')], ['Chiudi', null]]);
}
function tvWrite() {
  const box = document.createElement('input');
  box.className = 'riga'; box.enterKeyHint = 'send'; box.spellcheck = false;
  // potrebbe essere una password: niente maiuscole, correzioni o suggerimenti messi dalla tastiera
  for (const [k, v] of [['autocapitalize', 'none'], ['autocorrect', 'off'], ['autocomplete', 'off']]) box.setAttribute(k, v);
  const go = () => { if (box.value) chiedi('scrivi', { testo: box.value }); };
  message('Scrivi sulla TV', tvVia() === 'blu' ? 'Prima scegli sulla TV la casella dove scrivere. Se segni come @ escono sbagliati, metti la tastiera della TV in inglese (US).' : 'Prima scegli sulla TV la casella dove scrivere. Il testo sostituisce quello che c’è.', [['Manda', go], ['Chiudi', null]]);
  $('m-testo').append(box);
  box.onkeydown = (e) => { if (e.key === 'Enter') { go(); $('messaggio').hidden = true; } };
  box.focus();
}
window.daPonte = (m) => {
  if (m.manca) { tv.manca = true; clearTimeout(tv.timer); tv.timer = setTimeout(() => { tv.manca = false; dirty(); }, 1500); dirty(); }
  if (m.stato) {
    const before = tv.stato;
    if (m.via !== tvVia()) return;   // una risposta in ritardo dell'altra strada
    Object.assign(tv, { stato: m.stato, nome: (m.nome || 'TV').replace(/^\[TV\] /, ''), io: m.io ?? '' });
    if (before !== m.stato && prefs.mode === TV.id) {
      if (m.stato === 'collegata') { $('messaggio').hidden = true; syncKeyboard(); tick(true); } else if (['nessuna', 'negata', 'cambiata', 'abbina', 'blu-permesso', 'blu-spento', 'blu-occupato', 'blu-no'].includes(m.stato) && $('messaggio').hidden) tvHelp();
    }
    dirty();
  }
  if (m.trovate) message('Quale TV?', '', m.trovate.map((t) => [`${t.nome} · ${t.modello}`, () => chiedi('scegli', { ip: t.ip })]));
  if (m.app) message('App della TV', m.app.length ? '' : 'La TV non ha mandato l’elenco.', [...m.app.map((a) => [a.nome, () => chiedi('apri', { id: a.id, tipo: a.tipo })]), ['Chiudi', null]]);
};

// ---------------------------------------------------------------- dita

let surface = null;
const at = (t) => (view.turned ? { x: t.clientY, y: view.h - t.clientX } : { x: t.clientX, y: t.clientY });
const on = (name, f) => canvas.addEventListener(name, (e) => { e.preventDefault(); f(e); }, { passive: false });
on('touchstart', (e) => { link.used = performance.now(); for (const t of e.changedTouches) surface.down(t.identifier, at(t), t.force); awake(); });
on('touchmove', (e) => { for (const t of e.changedTouches) surface.move(t.identifier, at(t), t.force); surface.publish(); });
for (const n of ['touchend', 'touchcancel']) on(n, (e) => { for (const t of e.changedTouches) surface.up(t.identifier); surface.publish(); if (n === 'touchend') surface.released?.(); });
for (const n of ['gesturestart', 'gesturechange', 'contextmenu', 'dblclick']) document.addEventListener(n, (e) => e.preventDefault(), { passive: false });

let lock = null;
async function awake() {
  if (lock && !lock.released) return;
  try { lock = await navigator.wakeLock?.request('screen'); } catch { lock = null; }
}

// ---------------------------------------------------------------- finestre

export function setMode(id) {
  closeKeyboard(true);
  board.open = id === 'tastiera';   // la tastiera sta sopra il trackpad
  if (board.open) id = 'trackpad';
  surface?.reset();
  surface?.stop?.();
  const before = prefs.mode;
  prefs.mode = id;
  store.set('modo', ponte && board.open ? 'tastiera' : id);
  if (ponte) {
    link.used = performance.now();
    if (id === TV.id) { if (link.ws) { transmit(new Uint8Array([0])); drop(); } chiedi('ciao', { via: tvVia() }); }
    else { if (before === TV.id) chiedi('basta'); connect(); }
  }
  if (!['trackpad', 'mouse', REMOTE.id, TV.id].includes(id)) store.set('ultimo', id);
  const m = MODELS.find((m) => m.id === id);
  surface = m ? new Pad(m) : id === REMOTE.id ? new Remote() : id === TV.id ? new TvRemote() : new Trackpad(id === 'mouse');
  resize();
}

function thumb(id) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), m = id === REMOTE.id ? REMOTE : id === TV.id ? TV : MODELS.find((m) => m.id === id);
  c.width = 372; c.height = 186;
  x.fillStyle = colors.paper; x.fillRect(0, 0, 372, 186);
  if (m) {
    const u = 372 / 960;
    if (m.tall) { x.translate(186 + 452 * u, 93); x.rotate(Math.PI / 2); } else x.translate(186, 2);   // il telecomando si mostra sdraiato
    x.scale(u, u);
    draw(x, m, colors);
  } else if (id === 'mouse') thumbMouse(x, colors);
  else if (id === 'tastiera') thumbBoard(x, colors);
  else {
    plate(x, [84, 18, 204, 150], 30, colors.ink, colors.paper, 6, 6);
  }
  return c;
}

function openMenu(quick) {
  closeKeyboard(true);
  surface.reset();
  if (quick) return setMode(store.get('ultimo', 'ps2'));
  const pads = MODELS.map((m) => [m.id, m.name]);
  const list = ponte ? [['tastiera', 'TASTIERA'], ['trackpad', 'TRACKPAD'], ['mouse', 'MOUSE'], ...pads, [REMOTE.id, REMOTE.name], [TV.id, TV.name]]
    : [['mouse', 'MOUSE'], ['trackpad', 'TRACKPAD'], ['tastiera', 'TASTIERA'], [REMOTE.id, REMOTE.name], ...pads];
  $('modi').replaceChildren(...list.map(([id, name]) => {
    const b = document.createElement('button');
    b.className = 'figurina' + (id === (board.open ? 'tastiera' : prefs.mode) ? ' si' : '');
    b.dataset.modo = id;
    b.append(thumb(id), name);
    b.onclick = () => { $('menu').hidden = true; setMode(id); };
    return b;
  }));
  $('computer').replaceChildren(...(pcs.length < 2 ? [] : pcs.map((p) => {
    const b = document.createElement('button');
    b.className = 'b' + (p.chiave === pc.chiave ? ' si' : '');
    b.textContent = p.nome;
    b.onclick = () => { choose(p); openMenu(); };
    return b;
  })));
  $('vibra').hidden = !canVibrate && !(isApple && isPhone);
  $('vibra').classList.toggle('si', prefs.vibra);
  $('notte').classList.toggle('si', prefs.notte);
  $('intero').hidden = !!ponte || !document.documentElement.requestFullscreen || !!document.fullscreenElement;
  const toTv = prefs.mode === TV.id;
  $('nota').textContent = ponte ? (toTv ? '' : link.ricerca ? `Su ${link.name} è aperta la finestra del Bluetooth: cerca dispositivi di continuo e rallenta il collegamento. Chiudila.` : link.state === 'collegato' ? `Collegato a ${link.name} via Bluetooth.` : `Computer: ${status()}`) : navigator.standalone === false ? 'Per averla a tutto schermo: Condividi → Aggiungi alla schermata Home.' : '';
  const byBlu = tvVia() === 'blu';
  $('altra-tv').hidden = $('tv-via').hidden = !ponte || !toTv;
  $('altra-tv').textContent = byBlu ? 'Abbina una TV' : 'Cerca un’altra TV';
  $('tv-via').textContent = byBlu ? 'TV Samsung: passa al Wi-Fi' : 'TV: passa al Bluetooth';
  $('tv-tipo').hidden = !ponte || !toTv || !byBlu || tv.stato !== 'collegata';
  $('collega').hidden = !ponte || toTv || link.state === 'collegato';
  $('menu').hidden = false;
  syncKeyboard();
}
$('chiudi').onclick = () => { $('menu').hidden = true; syncKeyboard(); };
$('vibra').onclick = () => { prefs.vibra = !prefs.vibra; store.set('vibrazione', prefs.vibra ? '1' : '0'); openMenu(); };
function night() { prefs.notte = !prefs.notte; store.set('notte', prefs.notte ? '1' : '0'); restyle(); dirty(); }
$('notte').onclick = () => { night(); openMenu(); };
$('intero').onclick = () => { document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); $('menu').hidden = true; };

$('altra-tv').onclick = () => { $('menu').hidden = true; if (tvVia() === 'blu') tvBrand(tvPair); else chiedi('cerca'); };
$('tv-tipo').onclick = () => { $('menu').hidden = true; tvBrand((marca) => chiedi('tipo', { marca })); };
$('tv-via').onclick = () => { $('menu').hidden = true; setTvVia(tvVia() === 'blu' ? 'wifi' : 'blu'); };
$('collega').onclick = () => { $('menu').hidden = true; bluHelp(); };

function message(title, body, buttons) {
  $('m-titolo').textContent = title;
  $('m-testo').textContent = body;
  $('m-tasti').replaceChildren(...buttons.map(([name, f]) => {
    const b = document.createElement('button');
    b.className = 'b';
    b.textContent = name;
    b.onclick = () => { $('messaggio').hidden = true; syncKeyboard(); f?.(); };
    return b;
  }));
  closeKeyboard(true);
  $('messaggio').hidden = false;
  syncKeyboard();
}

// ---------------------------------------------------------------- avvio

addEventListener('hashchange', () => { homeKey = readKey(); drop(); session.set('aperta', ''); usePc(firstPc()); connect(); });
addEventListener('resize', resize);
document.addEventListener('fullscreenchange', resize);
restyle();
usePc(firstPc());
// fino alla 0.8.1 l'app aveva solo la TV: chi aggiorna ritrova la tastiera
if (ponte && !store.get('dal-bluetooth')) { store.set('dal-bluetooth', '1'); prefs.mode = 'tastiera'; }
setMode([...MODELS.map((m) => m.id), REMOTE.id, ...(ponte ? [TV.id] : []), 'mouse', 'trackpad', 'tastiera'].includes(prefs.mode) ? prefs.mode : 'trackpad');
connect();
$('tacche').append(...Array.from({ length: 14 }, () => document.createElement('i')));
[...$('tacche').children].forEach((i, n) => setTimeout(() => i.classList.add('si'), 50 * n));
Promise.all([document.fonts.load('20px Jersey'), document.fonts.load('20px VT'), new Promise((r) => setTimeout(r, 800))]).finally(() => {
  $('avvio').hidden = true;
  syncKeyboard();
  if (!homeKey && !leaving && !ponte) message('Manca la chiave', 'Accendi mousetroller sul PC e inquadra di nuovo il codice QR che mostra.', []);
});
