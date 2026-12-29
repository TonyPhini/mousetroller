// Il collegamento Bluetooth dell'app per Android (Blu.kt). Nel browser non si usa.

import { join } from '/cifra.js';

const text = (b) => btoa(String.fromCharCode(...b)), raw = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Si usa come un WebSocket. Ce n'è uno solo alla volta: `id` distingue le ultime parole di quello di prima. */
export class Blu {
  static last = 0;
  static onstate = null;
  readyState = 0;
  constructor(ponte) {
    this.ponte = ponte;
    this.id = ++Blu.last;
    window.daBlu = (id, kind, value) => {
      if (kind === 'stato') return Blu.onstate?.(value);
      if (id !== this.id || this.readyState === 3) return;
      if (kind === 'aperto') { this.readyState = 1; this.onopen?.(); }
      if (kind === 'chiuso') { this.readyState = 3; this.onclose?.(); }
      if (kind === 'm') this.onmessage?.({ data: raw(value).buffer });
    };
    ponte.apri(this.id);
  }
  send(b) { if (this.readyState === 1) this.ponte.manda(this.id, text(b)); }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.ponte.chiudi(this.id);
    this.onclose?.();
  }
}

const FLIGHT = 2, ROOM = 900, FEW = 8, MANY = 60;
const view = (b) => new DataView(b.buffer, b.byteOffset);
/** Quello che non si può saltare: tasti premuti e dita appoggiate. Fra due stati con la stessa firma cambiano solo le posizioni. */
function stamp(b) {
  if (b[0] === 1) { let s = `1 ${b[5]}`; for (let i = 0; i < b[6]; i++) s += ` ${view(b).getUint16(7 + 6 * i, true)}`; return s; }
  if (b[0] === 2) return `2 ${b[1]} ${b[2]} ${b[11]} ${b[12]}`;
  if (b[0] === 3) return `3 ${b[1]} ${b[2]} ${b[3]}`;
  return null;
}
/** Due stati con la stessa firma in uno: vale l'ultimo, ma gli spostamenti del telecomando si sommano. */
function merge(a, b) {
  if (b[0] !== 3) return b;
  const out = b.slice(), v = view(out), w = view(a);
  for (const i of [4, 6]) v.setInt16(i, Math.max(-32000, Math.min(32000, v.getInt16(i, true) + w.getInt16(i, true))), true);
  return out;
}

/**
 * Il Bluetooth porta 30–40 messaggi al secondo, un dito ne farebbe 60 o 120: se si mandano tutti si mettono in coda per secondi.
 * Quindi ne viaggiano al massimo due alla volta e, quando uno arriva, il prossimo porta tutto quello che è successo intanto.
 */
export class Gruppi {
  queue = [];
  flight = [];
  constructor(send, clock) { Object.assign(this, { send, clock }); }
  get busy() { return this.flight.length > 0 || this.queue.length > 0; }
  add(body) {
    const last = this.queue.at(-1), s = stamp(body);
    // coda lunga: il collegamento è fermo, inutile tenere ogni posizione
    if (this.queue.length >= FEW && s && last.s === s) Object.assign(last, { t: this.clock(), body: merge(last.body, body) });
    else this.queue.push({ t: this.clock(), body, s });
    this.pump(body[0] === 0);
  }
  /** Il computer ripete l'orologio dell'ultimo messaggio arrivato: quelli prima sono arrivati anche loro. */
  arrived(t) {
    const i = this.flight.indexOf(t);
    if (i >= 0) this.flight.splice(0, i + 1);
    this.pump();
  }
  /** `now`: il ciao parte comunque. */
  pump(now = false) {
    while (this.queue.length && (now || this.flight.length < FLIGHT)) {
      const parts = [];
      let n = 0;
      while (this.queue.length && parts.length < MANY && n + this.queue[0].body.length + 5 <= ROOM) {
        const { t, body } = this.queue.shift(), h = new Uint8Array(5);
        h[0] = body.length + 4;
        view(h).setUint32(1, t, true);
        parts.push(h, body);
        n += body.length + 5;
      }
      let t = this.clock();
      if (this.flight.includes(t)) t++;   // orologi uguali: due messaggi nello stesso istante
      const head = new Uint8Array(5);
      view(head).setUint32(0, t, true);
      head[4] = 5;
      this.flight.push(t);
      this.send(join(head, ...parts));
    }
  }
}
