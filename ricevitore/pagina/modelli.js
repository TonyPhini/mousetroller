// I controller: sagome, disposizione e a cosa corrisponde ogni tasto. I tasti corrispondono per posizione, non per lettera.
// Coordinate: x dal centro, y dall'alto, su uno schermo ideale di 932 × 430 punti (telecomando: 430 × 932, in piedi).

export const BIT = Object.fromEntries(['a', 'b', 'x', 'y', 'lb', 'rb', 'select', 'start', 'guide', 'l3', 'r3', 'up', 'down', 'left', 'right'].map((n, i) => [n, 1 << i]));
/** Tasti del telecomando nell'ordine di events::REMOTE_KEYS. */
export const KEY = Object.fromEntries(['up', 'down', 'left', 'right', 'ok', 'back', 'home', 'play', 'volup', 'voldown', 'mute'].map((n, i) => [n, 1 << i]));

const round = (act, face, x, y, r) => ({ act, face, x, y, w: 2 * r, h: 2 * r, round: true, slides: true });
const small = (act, face, x, y, w = 76, h = 38) => ({ act, face, x, y, w, h });
const top = (act, face, x, w) => ({ act, face, x, y: 40, w, h: 60 });
const shoulders = (a, b, c, d) => [top('lt', a, -342, 126), top('lb', b, -214, 106), top('rb', c, 214, 106), top('rt', d, 342, 126)];
const diamond = (f, x, y, d, r) => [round('a', f[0], x, y + d, r), round('b', f[1], x + d, y, r), round('x', f[2], x - d, y, r), round('y', f[3], x, y - d, r)];
const clicks = [small('l3', 'L3', -34, 392, 56, 40), small('r3', 'R3', 34, 392, 56, 40)];

const rect = (x, y, w, h, c) => { const p = new Path2D(); p.roundRect(x - w / 2, y, w, h, c); return p; };
const disc = (x, y, r) => { const p = new Path2D(); p.arc(x, y, r, 0, 7); return p; };
const grip = (x, y, w, h, deg) => { const p = new Path2D(); p.addPath(rect(0, 0, w, h, w / 2), new DOMMatrix().translate(x, y).rotate(deg)); return p; };
const pair = (f, x, ...a) => [f(-x, ...a), f(x, ...a)];
const grips = (x, y, w, h, deg) => [grip(-x, y, w, h, deg), grip(x, y, w, h, -deg)];

const PS = ['✕', '○', '□', '△'];
export const MODELS = [
  { id: 'ps1', name: 'PS1', dpad: [-300, 235, 90],
    keys: [...shoulders('L2', 'L1', 'R1', 'R2'), ...diamond(PS, 300, 235, 66, 36), small('select', 'SELECT', -56, 250), small('start', 'START', 56, 250)],
    body: [rect(0, 122, 700, 190, 60), ...pair(disc, 300, 235, 132), ...grips(335, 220, 150, 290, 12)] },
  { id: 'ps2', name: 'PS2', dpad: [-318, 200, 74], left: [-150, 318], right: [150, 318],
    keys: [...shoulders('L2', 'L1', 'R1', 'R2'), ...diamond(PS, 318, 200, 56, 31), small('select', 'SELECT', -62, 170), small('start', 'START', 62, 170), small('guide', 'ANALOG', 0, 222, 80, 34), ...clicks],
    body: [rect(0, 100, 720, 190, 60), ...pair(disc, 318, 205, 120), ...pair(disc, 150, 318, 88), rect(0, 250, 300, 70, 10), ...grips(345, 210, 150, 300, 12)] },
  { id: 'xbox360', name: 'XBOX 360', dpad: [-145, 325, 64], left: [-312, 225], right: [145, 325],
    keys: [...shoulders('LT', 'LB', 'RB', 'RT'), ...diamond(['A', 'B', 'X', 'Y'], 312, 215, 54, 31), small('select', 'BACK', -92, 170), small('start', 'START', 92, 170),
      { act: 'guide', face: 'X', x: 0, y: 170, w: 60, h: 60, round: true }, ...clicks],
    body: [rect(0, 92, 640, 326, 90), ...pair(disc, 310, 225, 135), ...grips(345, 200, 180, 320, 14)] },
  { id: 'nes', name: 'NES', dpad: [-290, 240, 92],
    keys: [small('select', 'SELECT', -62, 290, 88, 40), small('start', 'START', 62, 290, 88, 40), round('a', 'B', 222, 262, 48), round('b', 'A', 338, 262, 48)],
    body: [rect(0, 70, 860, 330, 14)] },
  { id: 'snes', name: 'SNES', dpad: [-285, 240, 88],
    keys: [top('lb', 'L', -290, 230), top('rb', 'R', 290, 230), ...diamond(['B', 'A', 'Y', 'X'], 285, 240, 66, 37), small('select', 'SELECT', -56, 270), small('start', 'START', 56, 270)],
    body: [...pair(disc, 285, 240, 168), rect(0, 92, 560, 250, 4)] },
  { id: 'n64', name: 'NINTENDO 64', dpad: [-318, 190, 70], left: [-120, 320],
    keys: [top('lb', 'L', -342, 126), top('lt', 'Z', -214, 106), top('rb', 'R', 290, 230), small('start', 'START', 0, 175), round('a', 'A', 222, 310, 37), round('x', 'B', 152, 240, 37),
      ...[[0, -1, 0], [0, 1, 180], [-1, 0, -90], [1, 0, 90]].map(([dx, dy, turn]) => ({ ...round(['stick', dx, dy], turn, 325 + 50 * dx, 195 + 50 * dy, 28) }))],
    body: [rect(0, 92, 760, 200, 90), ...pair(disc, 318, 195, 122), ...grips(350, 200, 140, 320, 8), grip(-120, 210, 180, 320, 0), disc(200, 275, 105)] },
  { id: 'gamecube', name: 'GAMECUBE', dpad: [-155, 335, 60], left: [-312, 215], right: [112, 335],
    keys: [top('lt', 'L', -310, 190), top('rb', 'Z', 186, 70), top('rt', 'R', 322, 170), small('start', 'START', 0, 190),
      round('a', 'A', 298, 230, 48), round('x', 'B', 222, 296, 28), round('b', 'X', 378, 218, 30), round('y', 'Y', 282, 144, 30)],
    body: [rect(0, 95, 600, 210, 90), ...pair(disc, 312, 215, 132), disc(-155, 335, 92), disc(112, 335, 86), ...grips(350, 200, 140, 320, 14)] },
  { id: 'switchpro', name: 'SWITCH PRO', dpad: [-145, 325, 64], left: [-312, 215], right: [145, 325],
    keys: [...shoulders('ZL', 'L', 'R', 'ZR'), ...diamond(['B', 'A', 'Y', 'X'], 312, 210, 54, 31), small('select', '−', -120, 150, 48, 40), small('start', '+', 120, 150, 48, 40), small('guide', 'HOME', 0, 175, 70, 38), ...clicks],
    body: [rect(0, 92, 700, 326, 90), ...pair(disc, 312, 215, 128), ...grips(330, 180, 200, 330, 16)] },
];

/** Telecomando in piedi: in alto la croce, al centro la zona che punta, sotto i tasti. */
export const REMOTE = {
  id: 'telecomando', name: 'TELECOMANDO', tall: true, dpad: [0, 178, 92],
  keys: [{ act: 'ok', face: 'OK', x: 0, y: 178, w: 58, h: 58, round: true },
    { act: 'click', face: 'A', x: -62, y: 618, w: 104, h: 104, round: true }, { act: 'right-click', face: 'B', x: 70, y: 618, w: 84, h: 84, round: true },
    small('back', 'INDIETRO', -104, 716, 96, 46), small('home', 'HOME', 0, 716, 96, 46), small('play', 'PLAY', 104, 716, 96, 46),
    small('voldown', 'VOL −', -104, 780, 96, 46), small('mute', 'MUTO', 0, 780, 96, 46), small('volup', 'VOL +', 104, 780, 96, 46)],
  point: { x: 0, y: 420, w: 304, h: 236, label: 60, hint: 'striscia il dito' },
  body: [rect(0, 62, 340, 780, 34)],
};

/** Telecomando della TV (solo nell'app): stesso corpo, più tasti. `tv` è il nome del tasto per la TV; senza, ci pensa l'app. */
const row = (y, w, h, ...keys) => keys.map(([act, face, tv], i) => ({ ...small(act, face, (i - (keys.length - 1) / 2) * (w + 8), y, w, h), tv }));
const top3 = (pagina) => [{ ...small('power', 'ACCESO', -104, 100, 96, 46), red: true }, { ...small('source', 'INGRESSO', 0, 100, 96, 46), tv: 'KEY_SOURCE' }, small('pagina', pagina, 104, 100, 96, 46),
  { act: 'ok', face: 'OK', x: 0, y: 232, w: 58, h: 58, round: true, tv: 'KEY_ENTER' },
  ...row(358, 96, 46, ['back', 'INDIETRO', 'KEY_RETURN'], ['home', 'HOME', 'KEY_HOME'], ['app', 'APP'])];
const media = (y) => row(y, 70, 46, ['rew', '◀◀', 'KEY_REWIND'], ['play', 'PLAY', 'KEY_PLAY'], ['pause', 'PAUSA', 'KEY_PAUSE'], ['ff', '▶▶', 'KEY_FF']);
const tvBody = { id: 'tv', name: 'TV', tall: true, dpad: [0, 232, 92], body: [rect(0, 62, 340, 780, 34)] };
export const TV = { ...tvBody,
  keys: [...top3('123'),
    ...row(574, 96, 52, ['volup', 'VOL +', 'KEY_VOLUP'], ['mute', 'MUTO', 'KEY_MUTE'], ['chup', 'CAN +', 'KEY_CHUP']),
    ...row(634, 96, 52, ['voldown', 'VOL −', 'KEY_VOLDOWN'], ['scrivi', 'SCRIVI'], ['chdown', 'CAN −', 'KEY_CHDOWN']),
    ...media(696),
    ...row(750, 70, 46, ['guide', 'GUIDA', 'KEY_GUIDE'], ['menu', 'MENU', 'KEY_MENU'], ['info', 'INFO', 'KEY_INFO'], ['exit', 'ESCI', 'KEY_EXIT']),
    ...row(804, 70, 46, ['red', 'ROSSO', 'KEY_RED'], ['green', 'VERDE', 'KEY_GREEN'], ['yellow', 'GIALLO', 'KEY_YELLOW'], ['blue', 'BLU', 'KEY_CYAN'])],
  point: { x: 0, y: 464, w: 304, h: 148, label: 12, hint: 'striscia · tocca per il clic' },
};
/** La stessa coi numeri al posto della zona che punta. */
export const TV_NUMERI = { ...tvBody,
  keys: [...top3('TASTI'),
    ...[[1, 2, 3], [4, 5, 6], [7, 8, 9]].flatMap((r, i) => row(428 + 72 * i, 96, 64, ...r.map((n) => ['n' + n, String(n), 'KEY_' + n]))),
    ...row(644, 96, 64, ['dash', '−', 'KEY_PLUS100'], ['n0', '0', 'KEY_0'], ['prech', 'ULTIMO', 'KEY_PRECH']),
    ...row(716, 70, 46, ['voldown', 'VOL −', 'KEY_VOLDOWN'], ['volup', 'VOL +', 'KEY_VOLUP'], ['chdown', 'CAN −', 'KEY_CHDOWN'], ['chup', 'CAN +', 'KEY_CHUP']),
    ...media(780)],
};

const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export const inks = () => ({ ink: css('--ink'), paper: css('--paper') });

function label(c, s, x, y, size, color) {
  c.fillStyle = color;
  c.font = `${size}px Jersey`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(s, x, y + size * 0.04);
}

function arrow(c, x, y, s, deg, color) {
  c.save();
  c.translate(x, y);
  c.rotate(deg * Math.PI / 180);
  c.beginPath();
  c.moveTo(0, -s * 0.8); c.lineTo(s, s * 0.7); c.lineTo(-s, s * 0.7);
  c.closePath();
  c.fillStyle = color;
  c.fill();
  c.restore();
}

function face(c, k, color) {
  const s = k.w * 0.23, { x, y } = k;
  if (typeof k.face === 'number') return arrow(c, x, y, s * 0.9, k.face, color);
  c.strokeStyle = color;
  c.lineWidth = 4;
  c.beginPath();
  switch (k.face) {
    case '✕': c.moveTo(x - s * 0.9, y - s * 0.9); c.lineTo(x + s * 0.9, y + s * 0.9); c.moveTo(x + s * 0.9, y - s * 0.9); c.lineTo(x - s * 0.9, y + s * 0.9); break;
    case '○': c.arc(x, y, s, 0, 7); break;
    case '□': c.rect(x - s * 0.9, y - s * 0.9, 1.8 * s, 1.8 * s); break;
    case '△': c.moveTo(x, y - s * 1.1); c.lineTo(x + s * 1.1, y + s * 0.75); c.lineTo(x - s * 1.1, y + s * 0.75); c.closePath(); break;
    default: return label(c, k.face, x, y, k.round ? k.w * (k.face.length > 1 ? 0.48 : 0.6) : k.face.length === 1 ? 30 : k.h > 52 && k.face.length < 6 ? 28 : 20, color);
  }
  c.stroke();
}

/** `lit(act)` dice se un'azione è premuta. `sticks`: posizione di anelli e pomelli, per ogni levetta. */
export function draw(c, m, { ink, paper }, lit = () => false, sticks = null) {
  const shape = (p, on) => { c.fillStyle = on ? ink : paper; c.fill(p); c.strokeStyle = ink; c.lineWidth = 3; c.stroke(p); };
  // corpo unico: prima ombra e contorni in nero, poi tutti i pieni in bianco sopra
  c.fillStyle = c.strokeStyle = ink;
  c.lineWidth = 5;
  c.save();
  c.translate(4, 4);
  for (const p of m.body) { c.stroke(p); c.fill(p); }
  c.restore();
  for (const p of m.body) c.stroke(p);
  c.fillStyle = paper;
  for (const p of m.body) c.fill(p);

  const [x, y, l] = m.dpad, a = l * 0.34, cross = new Path2D();
  [[-a, -l], [a, -l], [a, -a], [l, -a], [l, a], [a, a], [a, l], [-a, l], [-a, a], [-l, a], [-l, -a], [-a, -a]].forEach(([dx, dy]) => cross.lineTo(x + dx, y + dy));
  cross.closePath();
  shape(cross, false);
  for (const [act, dx, dy, turn] of [['up', 0, -1, 0], ['down', 0, 1, 180], ['left', -1, 0, -90], ['right', 1, 0, 90]]) {
    const on = lit(act), d = (l + a) / 2, w = dx ? l - a : 2 * a, h = dy ? l - a : 2 * a;
    if (on) { c.fillStyle = ink; c.fillRect(x + dx * d - w / 2, y + dy * d - h / 2, w, h); }
    arrow(c, x + dx * d, y + dy * d, a * 0.62, turn, on ? paper : ink);
  }
  for (const k of m.keys) {
    const p = new Path2D(), on = lit(k.act);
    p.roundRect(k.x - k.w / 2 + 1.5, k.y - k.h / 2 + 1.5, k.w - 3, k.h - 3, k.round ? k.w / 2 - 1.5 : k.h > 50 ? 12 : 5);
    shape(p, on);
    if (k.red && !on) { c.fillStyle = '#e3001b'; c.fill(p); }
    face(c, k, on || k.red ? paper : ink);
  }
  const at = sticks ?? [m.left, m.right].filter(Boolean).map((p) => ({ ring: p, knob: p }));
  for (const { ring, knob } of at) {
    shape(disc(...ring, 62), true);
    shape(disc(...knob, 36), false);
  }
}
