#!/usr/bin/env node
// Prova del Mac vero: un finto telefono sposta il puntatore di 60 punti a destra e poi lo riporta indietro.
// Niente clic né tasti. Serve mousetroller acceso (senza --finto) e il permesso di Accessibilità. Serve Node 22+.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Channel, hello, join as glue, random16, readWelcome } from './pagina/cifra.js';

const dir = process.env.XDG_CONFIG_HOME ?? join(process.env.HOME, '.config');
const text = readFileSync(join(dir, 'mousetroller/chiave'), 'utf8').trim();
const key = Uint8Array.from(Buffer.from(text, 'base64url'));
const where = () => execFileSync(process.env.DOVE ?? 'swift', process.env.DOVE ? [] : ['-e', 'import CoreGraphics; let p = CGEvent(source: nil)!.location; print(p.x, p.y)']).toString().trim().split(' ').map(Number);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const ws = new WebSocket(`ws://127.0.0.1:${process.env.MT_PORTA ?? 47821}/ws`), cr = random16();
ws.binaryType = 'arraybuffer';
const welcome = new Promise((ok, no) => { ws.onmessage = (e) => ok(new Uint8Array(e.data)); ws.onerror = no; setTimeout(() => no(new Error('nessuna risposta')), 3000); });
await new Promise((r) => { ws.onopen = r; });
ws.send(hello(key, cr));
const w = readWelcome(key, cr, await welcome);
if (!w) throw new Error('chiave diversa');
const ch = new Channel(key, cr, w.sr);
const remote = (dx) => {
  const b = new Uint8Array(12), v = new DataView(b.buffer);
  v.setUint32(0, 0, true); v.setUint8(4, 3); v.setInt16(8, dx, true);
  ws.send(ch.seal(b));
};
// trackpad come lo manda la pagina: 1 dito che scorre 20 mm verso destra in 300 ms (misure in centesimi di mm)
const touch = (fingers) => {
  const b = new Uint8Array(4 + 7 + 6 * fingers.length), v = new DataView(b.buffer);
  v.setUint8(4, 1); v.setUint16(5, 14000, true); v.setUint16(7, 6000, true); v.setUint8(9, 0); v.setUint8(10, fingers.length);
  fingers.forEach(([x, y], i) => { v.setUint16(11 + 6 * i, 7, true); v.setUint16(13 + 6 * i, x, true); v.setUint16(15 + 6 * i, y, true); });
  ws.send(ch.seal(b));
};
const start = where();
for (let i = 0; i <= 18; i++) { touch([[5000 + i * 111, 3000]]); await wait(16); }
touch([]); await wait(150);
const swiped = where();
console.log(`trackpad: da ${start} a ${swiped} (spostato di ${(swiped[0] - start[0]).toFixed(0)} punti)`);
const before = where();
for (let i = 0; i < 6; i++) { remote(10); await wait(30); }
remote(0); await wait(150);
const after = where();
for (let i = 0; i < 6; i++) { remote(-10); await wait(30); }
remote(0); await wait(150);
const back = where();
ws.send(ch.seal(glue(new Uint8Array(4), new Uint8Array([0]))));
ws.close();
const dx = after[0] - before[0], home = Math.hypot(back[0] - before[0], back[1] - before[1]);
console.log(`puntatore: da ${before} a ${after} (spostato di ${dx}), poi di nuovo a ${back}`);
const edge = before[0] > 2000;   // se era già sul bordo destro non può andare oltre
console.log(swiped[0] - start[0] > 20 && dx >= 55 && dx <= 65 && home < 2 ? 'ok' : edge ? 'puntatore sul bordo: rifare con il puntatore al centro' : 'NO');
