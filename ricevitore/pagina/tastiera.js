// Le tastiere a tasti tondi, disegnate a pixel: forme a gradini, disposizione italiana, tasti che si tengono o si bloccano.
// Sono due, coi tasti di una tastiera vera di ciascun computer: Mac (lettere piene, opt e cmd) e PC Linux (lettere vuote, super e AltGr).
// Sdraiata copia una tastiera vera da 75 % (16 unità, colonna colorata a destra); in piedi si stringe a 11 e lascia il trackpad sopra.

export const RED = '#e3001b';

// ---------------------------------------------------------------- forme a gradini

/** Gradini di un angolo di raggio `r`, dal lato verso la cima: coppie [x, y] dall'angolo. */
function steps(r, P) {
  const n = Math.round(r / P), out = [];
  for (let j = n - 1; j >= 0; j--) {
    const d = n - j - 0.5, x = P * Math.round(n - Math.sqrt(n * n - d * d));
    out.push([x, (j + 1) * P], [x, j * P]);
  }
  return out;
}
const shapes = new Map();
/** Rettangolo con gli angoli tondi a gradini. `r`: un raggio, o quattro in senso orario da in alto a sinistra. `P`: lato del pixel. */
export function pix(x, y, w, h, r, P = 2) {
  const all = Array.isArray(r) ? r : [r, r, r, r], id = [w, h, all, P].join();
  let p = shapes.get(id);
  if (!p) {
    const [a, b, c, d] = all.map((v) => steps(Math.max(0, Math.min(v, w / 2, h / 2)), P));
    p = new Path2D();
    for (const [dx, dy] of a.length ? a : [[0, 0]]) p.lineTo(dx, dy);
    for (const [dx, dy] of b.length ? b.slice().reverse() : [[0, 0]]) p.lineTo(w - dx, dy);
    for (const [dx, dy] of c.length ? c : [[0, 0]]) p.lineTo(w - dx, h - dy);
    for (const [dx, dy] of d.length ? d.slice().reverse() : [[0, 0]]) p.lineTo(dx, h - dy);
    p.closePath();
    if (shapes.size > 400) shapes.clear();
    shapes.set(id, p);
  }
  const q = new Path2D();
  q.addPath(p, new DOMMatrix().translate(x, y));
  return q;
}
/** Lo stesso contorno per i tasti HTML, valido a qualsiasi misura. */
export function pixClip(r, P = 2) {
  const s = steps(r, P), far = (v) => `calc(100% - ${v}px)`, back = s.slice().reverse();
  return `polygon(${[...s.map(([x, y]) => `${x}px ${y}px`), ...back.map(([x, y]) => `${far(x)} ${y}px`), ...s.map(([x, y]) => `${far(x)} ${far(y)}`), ...back.map(([x, y]) => `${x}px ${far(y)}`)].join(',')})`;
}
/** Bordo pieno e dentro del colore dato: il tratto di ogni cosa. */
export function plate(g, [x, y, w, h], r, edge, fill, P = 2, line = 2) {
  g.fillStyle = edge; g.fill(pix(x, y, w, h, r, P));
  if (fill !== edge) { g.fillStyle = fill; g.fill(pix(x + line, y + line, w - 2 * line, h - 2 * line, Array.isArray(r) ? r.map((v) => Math.max(0, v - line)) : r - line, P)); }
}

// ---------------------------------------------------------------- disegnini, un carattere per pixel

const ICONS = {
  trackpad: '#########|#.......#|#.......#|#.......#|#.......#|#.......#|#########',
  mouse: '.#####.|#..#..#|#..#..#|#..#..#|#######|#.....#|#.....#|#.....#|.#####.',
  controller: '..#####..|.#######.|##.###.##|#...#.#.#|##.###.##|#########|###...###|.#.....#.',
  finestre: '######...|#....#...|#..######|#..#....#|####....#|...#....#|...######',
  cerca: '..###....|.#...#...|#.....#..|#.....#..|#.....#..|.#...#...|..####...|......##.|.......##',
  telefono: '..#####..|.#.....#.|#..#.#..#|#..#.#..#|#.......#|#.#...#.#|#..###..#|.#.....#.|..#####..',
  copia: '######..|#....#..|#..#####|#..#...#|#..#...#|####...#|...#...#|...#####',
  incolla: '..####..|###..###|#.####.#|#......#|#.####.#|#......#|#.####.#|########',
  play: '#....#.#|##...#.#|###..#.#|####.#.#|###..#.#|##...#.#|#....#.#',
  mute: '...#.....|..##.....|####.#.#.|####..#..|####.#.#.|..##.....|...#.....',
  voldown: '...#...|..##...|####.#.|####.#.|####.#.|..##...|...#...',
  volup: '...#...#.|..##.#..#|####..#.#|####..#.#|####..#.#|..##.#..#|...#...#.',
  notte: '..####...|.###.....|###......|###......|###.....#|.###...##|..######.|...####..',
  chiudi: '#########|#.#.#.#.#|#########|.........|..#####..|...###...|....#....',
  cancella: '...#......|..##......|.#########|##########|.#########|..##......|...#......',
  invio: '........##|........##|...#....##|..##....##|.#########|##########|.#########|..##......|...#......',
  maiusc: '....#....|...###...|..#####..|.#######.|#########|...###...|...###...|...###...',
  tab: '....#....#|....##...#|#######..#|########.#|#######..#|....##...#|....#....#',
  su: '...#...|..###..|.#####.|#######', giu: '#######|.#####.|..###..|...#...',
  sinistra: '...#|..##|.###|####|.###|..##|...#', destra: '#...|##..|###.|####|###.|##..|#...',
  cmd: '.##...##.|#..#.#..#|#..#.#..#|.#######.|...#.#...|.#######.|#..#.#..#|#..#.#..#|.##...##.', opt: '####..####|....#.....|.....#....|......####', ctrl: '...#...|..#.#..|.#...#.|#.....#',
  super: '####.####|####.####|####.####|.........|####.####|####.####|####.####', schermata: '...###...|#########|#...#...#|#..#.#..#|#...#...#|#########',
  cerchio: '..###..|.#...#.|#.....#|#.....#|#.....#|.#...#.|..###..', triangolo: '#########|#.......#|.#.....#.|..#...#..|...#.#...|....#....',
  rombo: '...#...|..#.#..|.#...#.|#.....#|.#...#.|..#.#..|...#...', stella: '....#....|...#.#...|####.####|.#.....#.|..#...#..|.#..#..#.|.##...##.',
};
export function icon(g, name, cx, cy, color, P = 2) {
  const rows = ICONS[name].split('|'), w = Math.max(...rows.map((r) => r.length)), x = Math.round(cx - w * P / 2), y = Math.round(cy - rows.length * P / 2);
  g.fillStyle = color;
  rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '#') g.fillRect(x + i * P, y + j * P, P, P); });
}

// ---------------------------------------------------------------- tasti

export const SHIFT = 1, CTRL = 2, ALT = 4, CMD = 8, FN = 16, GR = 32;
/** Tasti speciali del protocollo (`Input::Key`). */
export const K = { enter: 1, back: 2, tab: 3, esc: 4, space: 5, up: 6, down: 7, left: 8, right: 9, del: 10, home: 11, end: 12, pgup: 13, pgdn: 14, f: (n) => 14 + n, copy: 27, paste: 28, find: 29, print: 30, ins: 31 };

/** Un carattere: normale, con Maiusc, con Alt. Le lettere accentate hanno il Maiusc della tastiera italiana (è → é). */
const c = (ch, up = ch.toUpperCase(), alt = '', more = {}) => ({ id: ch, c: ch, up, alt, w: 1, ...more });
const letters = (s) => [...s].map((ch) => c(ch, undefined, ch === 'e' ? '€' : ''));
const key = (id, k, face, w = 1, more = {}) => ({ id, k, face, w, ...more });
const mod = (id, m, face, w = 1, under = '') => ({ id, m, face, w, under });
const act = (id, face = id, more = {}) => ({ id, act: id, face, w: 1, ...more });
const red = (id, k, face, sign) => ({ id, k, face, sign, w: 1, red: true, rep: k === K.pgup || k === K.pgdn });
const digits = [...'1234567890'].map((d, i) => c(d, '!"£$%&/()='[i], ['', '', '', '', '€', '', '{', '[', ']', '}'][i], { fn: K.f(i + 1), fnFace: `F${i + 1}` }));
const quote = c("'", '?', '`'), igrave = c('ì', '^', '~'), egrave = c('è', 'é', '['), plus = c('+', '*', ']'), ograve = c('ò', 'ç', '@'), agrave = c('à', '°', '#'), ugrave = c('ù', '§');
const comma = c(',', ';'), dot = c('.', ':', '…'), dash = c('-', '_', '–');
const back = (w, face) => key('back', K.back, face, w, { rep: true, fn: K.del, fnFace: 'canc' });
const arrows = {
  up: key('up', K.up, 'su', 1, { rep: true, fn: K.pgup, fnFace: 'pg↑' }), down: key('down', K.down, 'giu', 1, { rep: true, fn: K.pgdn, fnFace: 'pg↓' }),
  left: key('left', K.left, 'sinistra', 1, { rep: true, fn: K.home, fnFace: 'home' }), right: key('right', K.right, 'destra', 1, { rep: true, fn: K.end, fnFace: 'end' }),
};
const [home, end, pgup, pgdn] = [red('home', K.home, 'home', 'cerchio'), red('end', K.end, 'end', 'triangolo'), red('pgup', K.pgup, 'pg↑', 'rombo'), red('pgdn', K.pgdn, 'pg↓', 'stella')];
const frow = (...names) => names.map((a, i) => act(a, a, { fn: K.f(i + 1), fnFace: `F${i + 1}`, under: `F${i + 1}`, rep: a.startsWith('vol') }));
const caps = { id: 'caps', caps: true, face: 'caps lock', w: 1.75 }, canc = key('del', K.del, 'canc', 1, { rep: true });
const space = (w) => key('space', K.space, '', w, { rep: true, dark: true });

const wide = (top, low, dots) => ({ cols: 16, rows: [
  [key('esc', K.esc, 'esc'), ...top, act('chiudi'), canc],
  [c('\\', '|', '`'), ...digits, quote, igrave, back(2, 'backspace'), home],
  [key('tab', K.tab, 'tab', 1.5), ...letters('qwertyuiop'), egrave, plus, key('enter', K.enter, 'enter', 1.5, { iso: true }), end],
  [caps, ...letters('asdfghjkl'), ograve, agrave, ugrave, key('enter', K.enter, '', 1.25, { ghost: true }), pgup],
  [mod('shift', SHIFT, 'shift', 1.25), c('<', '>', '|'), ...letters('zxcvbnm'), comma, ...dots, mod('shift2', SHIFT, 'shift', 1.75), arrows.up, pgdn],
  [...low, arrows.left, arrows.down, arrows.right],
] });
const tall = (top, low, dots) => ({ cols: 11, rows: [
  [key('esc', K.esc, 'esc'), key('tab', K.tab, 'tab'), ...top.map((a) => act(a, a, { rep: a.startsWith('vol') })), home, end, pgup, pgdn],
  [...digits, back(1, 'cancella')],
  [...letters('qwertyuiop'), egrave],
  [...letters('asdfghjkl'), ograve, agrave],
  [mod('shift', SHIFT, 'maiusc', 1.5), ...letters('zxcvbnm'), key('enter', K.enter, 'invio', 2.5)],
  [c('@', '#', '\\'), c('<', '>', '|'), { ...quote, fn: K.f(11), fnFace: 'F11' }, { ...igrave, fn: K.f(12), fnFace: 'F12' }, ugrave, plus, comma, ...dots, arrows.up, act('telefono')],
  [...low, arrows.left, arrows.down, arrows.right],
] });
const fn = mod('fn', FN, 'fn'), ctrl = mod('ctrl', CTRL, 'ctrl', 1, 'ctrl'), opt = mod('alt', ALT, 'opt', 1, 'opt'), cmd = (id, w) => mod(id, CMD, 'cmd', w, 'cmd');
const pcCtrl = (id, w) => mod(id, CTRL, 'Ctrl', w), sup = mod('cmd', CMD, 'super', 1, 'super'), pcAlt = mod('alt', ALT, 'Alt'), altgr = { ...mod('altgr', GR, 'AltGr'), small: 'Gr' };
const pcDots = [dot, dash].map((k) => ({ ...k, alt: '' }));   // … e – non ci sono sulla tastiera italiana di Linux
/** Per sistema: sdraiata e in piedi. L'ordine dei tasti in alto e in basso è quello delle tastiere vere. */
const LAYOUTS = {
  mac: {
    wide: wide([...frow('trackpad', 'mouse', 'controller', 'finestre', 'cerca', 'telefono', 'copia', 'incolla', 'play', 'mute', 'voldown', 'volup'), act('notte')],
      [fn, ctrl, opt, cmd('cmd', 1.25), space(6.5), cmd('cmd2', 1.25), { ...opt, id: 'alt2' }], [dot, dash]),
    tall: tall(['cerca', 'play', 'mute', 'voldown', 'volup'], [fn, ctrl, opt, cmd('cmd', 1), space(4)], [dot, dash]),
  },
  linux: {
    wide: wide([...frow('mute', 'voldown', 'volup', 'play', 'finestre', 'cerca', 'copia', 'incolla', 'telefono', 'trackpad', 'mouse', 'controller'), key('print', K.print, 'schermata', 1, { under: 'stamp', fn: K.ins, fnFace: 'ins' })],
      [pcCtrl('ctrl', 1.25), fn, sup, pcAlt, space(6.5), altgr, pcCtrl('ctrl2', 1.25)], pcDots),
    tall: tall(['mute', 'voldown', 'volup', 'play', 'cerca'], [pcCtrl('ctrl', 1), fn, sup, pcAlt, space(3), altgr], pcDots),
  },
};

const DOUBLE = 300;

/**
 * `send(mods, key, text)` manda un tasto al PC, `act(nome)` fa le cose del telefono, `tick()` vibra, `changed()` ridisegna.
 * `system` sceglie la tastiera («mac» o «linux»), `name` è scritto sulla barra spaziatrice.
 * Maiusc, Ctrl, Alt, Cmd e fn: un tocco vale per il tasto dopo, tenuti valgono finché si tengono, due tocchi li bloccano (Maiusc: tutte maiuscole).
 */
export class Board {
  system = 'mac';
  name = '';
  open = false;
  full = false;
  mods = 0;
  lock = 0;
  caps = false;
  touches = new Map();
  glow = new Map();
  /** Coi modificatori di quando è stato premuto: Maiusc vale per un tasto e si spegne subito, ma il segno da mostrare è quello scritto. */
  typed = new Map();
  keys = [];
  box = null;
  lastMod = { bit: 0, at: -1e9 };
  constructor(hooks) { Object.assign(this, hooks); }

  /**
   * Sistema i tasti nello schermo, sotto `top`. Se avanza posto resta in basso, altrimenti lo prende tutto.
   * `strip`: lascia sopra una striscia (`this.strip`) per i tasti dei computer; se rimpicciolirebbe i tasti non la lascia.
   */
  fit(view, safe, top, strip) {
    const tall = view.h > view.w, m = tall ? 5 : 8, pad = tall ? 6 : 8, { cols, rows } = LAYOUTS[this.system][tall ? 'tall' : 'wide'];
    const bottom = Math.max(safe.bottom, m + 3), x = safe.left + m, w = Math.floor(view.w - safe.left - safe.right - 2 * m - 3), u = (w - 2 * pad) / cols;
    const all = Math.floor(view.h - top - m - bottom), tallStrip = tall ? 46 : 40, gap = strip && (tall || (all - tallStrip - 2 * pad) / rows.length >= u) ? tallStrip : 0;
    const room = all - gap, most = (room * (tall ? 0.62 : 1) - 2 * pad) / rows.length;
    let row = Math.min(u * (tall ? 1.14 : 1.2), most);
    this.full = room - (row * rows.length + 2 * pad) < 150;
    if (this.full) row = (room - 2 * pad) / rows.length;
    const h = Math.round(row * rows.length + 2 * pad), y = Math.floor(view.h - bottom - h), d = 2 * Math.floor((Math.min(u, row) - 3) / 2);
    Object.assign(this, { tall, u, row, d, box: { x, y, w, h }, top: y - gap, strip: gap ? { x, y: y - gap, w, h: gap - 8 } : null });
    this.keys = rows.flatMap((list, j) => {
      let at = 0;
      return list.map((k) => {
        const kx = x + pad + at * u, ky = y + pad + j * row, kw = k.w * u, bw = k.w === 1 ? d : 2 * Math.floor((kw - 3) / 2);
        at += k.w;
        return { ...k, x: kx, y: ky, cw: kw, ch: row, bw, bh: d, bx: Math.round(kx + (kw - bw) / 2), by: Math.round(ky + (row - d) / 2) };
      });
    });
    this.shown = null;
  }
  key(id) { return this.keys.find((k) => k.id === id && !k.ghost); }
  /** Ogni punto della tastiera è di un tasto: niente buchi fra un tondo e l'altro. */
  at(p) {
    const far = (v, a, l) => Math.max(a - v, v - a - l, 0);
    return this.keys.reduce((best, k) => { const d = Math.hypot(far(p.x, k.x, k.cw), far(p.y, k.y, k.ch)); return d < best.d ? { k, d } : best; }, { k: null, d: 1e9 }).k;
  }

  get active() {
    let a = this.mods | this.lock;
    for (const t of this.touches.values()) if (t.k.m) a |= t.held;
    return a;
  }
  /** Il tasto dei segni in più: opt sul Mac, AltGr sul PC, dove Alt serve solo per le scorciatoie. */
  get third() { return this.system === 'linux' ? GR : ALT; }
  /** Il carattere che esce adesso da un tasto. */
  glyph(k, a = this.active) {
    if ((a & (CTRL | ALT | CMD | GR)) === this.third && k.alt) return k.alt;
    const plain = k.up === k.c.toUpperCase() && k.up !== k.c;
    if (plain) return !(a & SHIFT) !== !this.caps ? k.up : k.c;
    return a & SHIFT ? k.up : this.caps ? k.c.toUpperCase() : k.c;
  }

  down(id, p) {
    const k = this.at(p), now = performance.now();
    if (!k) return;
    this.tick();
    const t = { k, held: 0, used: true };
    this.touches.set(id, t);
    clearTimeout(this.glow.get(k.id));
    this.glow.delete(k.id);
    if (k.m) this.modifier(t, now);
    else if (k.caps) { this.caps = !this.caps; this.lastMod = { bit: 0, at: -1e9 }; }
    else {
      for (const o of this.touches.values()) o.used = true;
      const a = this.active;
      this.typed.set(k.id, a);
      this.mods = 0;
      this.lastMod = { bit: 0, at: -1e9 };   // Maiusc, lettera, Maiusc in fretta non è un doppio tocco
      const fire = () => this.fire(k, a);
      if (k.rep) t.wait = setTimeout(() => { t.every = setInterval(fire, 70); }, 420);
      fire();
    }
    this.changed();
  }
  modifier(t, now) {
    const bit = t.k.m, twice = this.lastMod.bit === bit && now - this.lastMod.at < DOUBLE;
    this.lastMod = { bit: 0, at: -1e9 };
    if (bit === SHIFT && this.caps && this.tall) this.caps = false;
    else if (this.lock & bit) this.lock &= ~bit;
    else if (twice) {
      this.mods &= ~bit;
      if (bit === SHIFT) this.caps = true;
      else if (bit === CMD && this.system === 'linux') this.send(0, K.find, '');   // Super da solo apre il lanciatore
      else this.lock |= bit;
    } else if (this.mods & bit) this.mods &= ~bit;
    else Object.assign(t, { held: bit, used: false });
  }
  fire(k, a) {
    const mods = a & 15;
    if (a & FN && k.fn) return this.send(mods, k.fn, '');
    if (k.act) return this.act(k.act);
    if (k.k) return this.send(mods, k.k, '');
    // con Ctrl, Cmd o Alt è una scorciatoia: parte il tasto, non il carattere. Opt da solo scrive i segni in più (@ # [ ] €)
    if (a & (CTRL | CMD) || (a & ALT && !(this.third === ALT && k.alt))) return this.send(mods, 0, k.c);
    this.send(0, 0, this.glyph(k, a));
  }
  up(id) {
    const t = this.touches.get(id);
    if (!t) return false;
    clearTimeout(t.wait);
    clearInterval(t.every);
    this.touches.delete(id);
    if (t.held && !t.used) {
      this.mods |= t.held;
      this.lastMod = { bit: t.held, at: performance.now() };
    }
    // un tocco rapido si deve vedere lo stesso
    if (!t.k.m) this.glow.set(t.k.id, setTimeout(() => { this.glow.delete(t.k.id); this.changed(); }, 90));
    this.changed();
    return true;
  }
  reset() {
    for (const t of this.touches.values()) { clearTimeout(t.wait); clearInterval(t.every); }
    this.touches.clear();
    this.mods = this.lock = 0;
  }

  // ---------------------------------------------------------------- disegno

  paint(g, colors, scale) {
    const { box } = this, a = this.active, lit = new Set([...[...this.touches.values()].map((t) => t.k.id), ...this.glow.keys()]);
    // il primo disegno può arrivare prima dei caratteri: quando ci sono si rifà
    const state = [document.fonts.check('16px VT') && document.fonts.check('16px Jersey'), this.system, this.name, a, this.lock, this.caps, scale, colors.ink, box.x, box.y, box.w, box.h, ...[...lit].map((id) => `${id} ${this.typed.get(id)}`)].join();
    // il disegno intero si rifà solo se cambia qualcosa: il trackpad sopra ridisegna a ogni movimento
    if (this.shown !== state) {
      this.sheet ??= document.createElement('canvas');
      this.sheet.width = (box.w + 4) * scale; this.sheet.height = (box.h + 4) * scale;
      const s = this.sheet.getContext('2d');
      s.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
      plate(s, [box.x + 3, box.y + 3, box.w, box.h], this.tall ? 22 : 28, colors.ink, colors.ink);
      plate(s, [box.x, box.y, box.w, box.h], this.tall ? 22 : 28, colors.ink, colors.paper);
      for (const k of this.keys) if (!k.ghost) this.cap(s, k, lit.has(k.id), lit.has(k.id) ? this.typed.get(k.id) ?? a : a, colors);
      this.shown = state;
    }
    g.drawImage(this.sheet, box.x, box.y, box.w + 4, box.h + 4);
    for (const id of lit) this.bubble(g, this.key(id), this.typed.get(id) ?? a, colors);
  }
  /** Il dito copre il tasto: il carattere si vede sopra. */
  bubble(g, k, a, { ink, paper }) {
    if (!k?.c) return;
    const d = 2 * Math.round(this.d * 0.7), x = Math.round(k.bx + k.bw / 2 - d / 2), y = Math.max(2, k.by - d - 6);
    plate(g, [x, y, d, d], d / 2, ink, paper, 2, 3);
    text(g, a & FN && k.fn ? k.fnFace : this.glyph(k, a), x + d / 2, y + d / 2, d > 54 ? 40 : 30, ink);
  }
  cap(g, k, pressed, a, { ink, paper }) {
    const { bx, by, bw, bh } = k, cx = bx + bw / 2, cy = by + bh / 2, r = this.d / 2, big = this.d >= 42;
    const on = pressed || (k.m && a & k.m) || (k.caps && this.caps) || (k.m === SHIFT && this.tall && this.caps);
    const dark = !!(k.c || k.dark) !== (this.system === 'linux'), fill = k.red ? (pressed ? ink : RED) : dark !== !!on ? ink : paper, fg = k.red ? (pressed ? paper : '#fff') : fill === ink ? paper : ink;
    if (k.iso) {
      // invio come sulle tastiere europee: largo sopra, stretto e lungo fino alla riga sotto
      const low = this.keys.find((q) => q.ghost), wide = bx + bw - low.bx, parts = [[bx, by, bw, bh], [low.bx, by, wide, low.by + low.bh - by]];
      g.fillStyle = ink; for (const [x, y, w, h] of parts) g.fill(pix(x, y, w, h, r));
      g.fillStyle = fill; for (const [x, y, w, h] of parts) g.fill(pix(x + 2, y + 2, w - 4, h - 4, r - 2));
      return text(g, k.face, low.bx + wide / 2, cy, big ? 20 : 16, fg, wide - 8);
    }
    plate(g, [bx, by, bw, bh], r, fill === RED ? RED : ink, fill);
    if (k.m && this.lock & k.m || (on && !pressed && (k.caps || (k.m === SHIFT && this.caps)))) { g.fillStyle = RED; g.fillRect(cx - 3, by + 4, 6, 4); }
    if (a & FN && k.fn) return text(g, k.fnFace, cx, cy, big ? 20 : 16, fg, bw - 12);
    if (k.c) {
      const now = this.glyph(k, a), letter = /^[a-z]$/.test(k.c);
      if (letter && now.toLowerCase() === k.c) return text(g, k.up, cx, cy, big ? 30 : 20, fg);
      if (!big || now !== k.c || (a & ~SHIFT & 15)) return text(g, now, cx, cy, big ? 30 : 20, fg);
      if (k.alt && k.alt !== '`' && k.alt !== '~' && k.alt !== '…' && k.alt !== '–' && k.alt !== '|') {
        if (/[0-9]/.test(k.c)) { text(g, k.up, cx, cy - 9, 20, fg); text(g, k.c, cx - 7, cy + 9, 20, fg); return text(g, k.alt, cx + 9, cy + 9, 20, fg); }
        text(g, k.c, cx - 8, cy, 20, fg); return text(g, k.alt, cx + 9, cy, 20, fg);
      }
      if (/[^\p{L}]/u.test(k.c)) { text(g, k.up, cx, cy - 9, 20, fg); return text(g, k.c, cx, cy + 9, 20, fg); }
      return text(g, k.c, cx, cy, 30, fg);
    }
    if (k.sign && big) { icon(g, k.sign, cx, cy - 8, fg); return text(g, k.face, cx, cy + 9, 16, fg); }
    if (ICONS[k.face]) {
      if (k.under && big) { const f = k.under[0] === 'F'; icon(g, k.face, cx, cy - (f ? 7 : 9), fg); return text(g, k.under, cx, cy + (f ? 11 : 8), 16, fg); }
      return icon(g, k.face, cx, cy, fg);
    }
    text(g, k.id === 'space' ? this.name : (!big && k.small) || k.face, cx, cy, big || k.dark ? 20 : 16, fg, bw - 12);
  }
}

/** Jersey a multipli di 10 e VT323 a 16: solo così i pixel dei caratteri restano netti. Le frecce non ci sono: si disegnano. */
function text(g, s, x, y, size, color, room = 1e9) {
  const arrow = s.length > 1 && (s.endsWith('↑') ? 'su' : s.endsWith('↓') ? 'giu' : ''), word = arrow ? s.slice(0, -1) : s;
  g.font = `${size}px Jersey`;
  const small = size === 16 || g.measureText(word).width + (arrow ? 18 : 0) > room;
  if (small) g.font = '16px VT';
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (arrow) {
    const w = g.measureText(word).width, a = small ? 7 : 14, left = x - (w + 2 + a) / 2;
    icon(g, arrow, left + w + 2 + a / 2, y, color, small ? 1 : 2);
    x = left + w / 2;
  }
  // l'apostrofo di Jersey è un quadratino e sembra un punto
  if (word === "'") { const u = size / 10; return g.fillRect(Math.round(x - u / 2), Math.round(y - 3 * u), u, 3 * u); }
  g.fillText(word, x, y + 1);
}

/** Figurine per il menu, su un foglio di 372 × 186. */
export function thumbBoard(g, { ink, paper }) {
  plate(g, [36, 24, 300, 138], 36, ink, paper, 6, 6);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 9; i++) if (j < 3 || i < 2 || i > 6) { g.fillStyle = i === 8 ? RED : ink; g.fill(pix(57 + 30 * i, 40 + 28 * j, 24, 24, 12, 6)); }
  g.fillStyle = ink; g.fill(pix(117, 124, 144, 24, 12, 6));
}
export function thumbMouse(g, { ink, paper }) {
  plate(g, [126, 9, 120, 168], 60, ink, paper, 6, 6);
  g.fillStyle = ink; g.fillRect(183, 12, 6, 66); g.fillRect(129, 75, 114, 6);
  plate(g, [171, 27, 30, 42], 12, ink, paper, 6, 6);
  g.fillStyle = RED; g.fill(pix(174, 96, 24, 24, 12, 6));
}
