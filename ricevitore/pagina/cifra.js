// Lo stesso protocollo di src/protocol.rs. Le funzioni crittografiche sono scritte qui perché i browser danno
// quelle di sistema solo alle pagine https, e questa di solito arriva in http.

const K = new Uint32Array(64), H0 = new Uint32Array(8);
{
  const frac = (x) => Math.floor((x - Math.floor(x)) * 2 ** 32);
  for (let n = 2, i = 0; i < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (!prime) continue;
    if (i < 8) H0[i] = frac(Math.sqrt(n));
    K[i++] = frac(Math.cbrt(n));
  }
}

export function sha256(data) {
  const n = data.length, len = ((n + 8) >> 6 << 6) + 64, m = new Uint8Array(len), v = new DataView(m.buffer);
  m.set(data);
  m[n] = 0x80;
  v.setUint32(len - 8, Math.floor(n / 2 ** 29));
  v.setUint32(len - 4, n << 3);
  const h = H0.slice(), w = new Uint32Array(64), r = (x, s) => (x >>> s) | (x << (32 - s));
  for (let o = 0; o < len; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = v.getUint32(o + 4 * i);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      w[i] = w[i - 16] + (r(a, 7) ^ r(a, 18) ^ (a >>> 3)) + w[i - 7] + (r(b, 17) ^ r(b, 19) ^ (b >>> 10));
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const x = (k + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const y = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + x) | 0; d = c; c = b; b = a; a = (x + y) | 0;
    }
    [a, b, c, d, e, f, g, k].forEach((x, i) => { h[i] += x; });
  }
  const out = new Uint8Array(32), o = new DataView(out.buffer);
  h.forEach((x, i) => o.setUint32(4 * i, x));
  return out;
}

export const join = (...p) => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of p) { out.set(x, at); at += x.length; }
  return out;
};
const same = (a, b) => a.length === b.length && a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0;
const text = (s) => new TextEncoder().encode(s);

export function hmac(key, data) {
  const k = new Uint8Array(64);
  k.set(key.length > 64 ? sha256(key) : key);
  return sha256(join(k.map((x) => x ^ 0x5c), sha256(join(k.map((x) => x ^ 0x36), data))));
}
/** HKDF-SHA256, 32 byte. */
export const derive = (key, salt, info) => hmac(hmac(salt.length ? salt : new Uint8Array(32), key), join(text(info), new Uint8Array([1])));

function block(key, nonce, counter) {
  const s = new Uint32Array(16), kv = new DataView(key.buffer, key.byteOffset), nv = new DataView(nonce.buffer, nonce.byteOffset);
  s.set([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]);
  for (let i = 0; i < 8; i++) s[4 + i] = kv.getUint32(4 * i, true);
  s[12] = counter;
  for (let i = 0; i < 3; i++) s[13 + i] = nv.getUint32(4 * i, true);
  const x = s.slice(), turn = (a, n) => (a << n) | (a >>> (32 - n));
  const q = (a, b, c, d) => {
    x[a] += x[b]; x[d] = turn(x[d] ^ x[a], 16); x[c] += x[d]; x[b] = turn(x[b] ^ x[c], 12);
    x[a] += x[b]; x[d] = turn(x[d] ^ x[a], 8); x[c] += x[d]; x[b] = turn(x[b] ^ x[c], 7);
  };
  for (let i = 0; i < 10; i++) {
    q(0, 4, 8, 12); q(1, 5, 9, 13); q(2, 6, 10, 14); q(3, 7, 11, 15);
    q(0, 5, 10, 15); q(1, 6, 11, 12); q(2, 7, 8, 13); q(3, 4, 9, 14);
  }
  const out = new Uint8Array(64), o = new DataView(out.buffer);
  for (let i = 0; i < 16; i++) o.setUint32(4 * i, x[i] + s[i], true);
  return out;
}

function chacha(key, nonce, data) {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 64) {
    const b = block(key, nonce, 1 + i / 64);
    for (let j = i; j < Math.min(i + 64, data.length); j++) out[j] = data[j] ^ b[j - i];
  }
  return out;
}

const little = (b) => { let n = 0n; for (let i = b.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(b[i]); return n; };

function tag(key, nonce, aad, sealed) {
  const one = block(key, nonce, 0), p = (1n << 130n) - 5n;
  const r = little(one.subarray(0, 16)) & 0x0ffffffc0ffffffc0ffffffc0fffffffn, s = little(one.subarray(16, 32));
  const pad = (x) => new Uint8Array((16 - (x.length % 16)) % 16), sizes = new Uint8Array(16), v = new DataView(sizes.buffer);
  v.setUint32(0, aad.length, true);
  v.setUint32(8, sealed.length, true);
  const m = join(aad, pad(aad), sealed, pad(sealed), sizes);
  let a = 0n;
  for (let i = 0; i < m.length; i += 16) a = ((a + little(m.subarray(i, i + 16)) + (1n << 128n)) * r) % p;
  a += s;
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) { out[i] = Number(a & 255n); a >>= 8n; }
  return out;
}

const VER = 1;
const mac = (key, p) => hmac(derive(key, new Uint8Array(0), 'mousetroller hello'), p).subarray(0, 16);
export const random16 = () => crypto.getRandomValues(new Uint8Array(16));

export function hello(key, cr) {
  const p = join(new Uint8Array([VER, 1]), cr);
  return join(p, mac(key, p));
}

/** {sr, name} se il benvenuto risponde proprio al nostro cr. */
export function readWelcome(key, cr, p) {
  if (p.length < 51 || p[0] !== VER || p[1] !== 2 || !same(p.subarray(2, 18), cr)) return null;
  const body = p.subarray(0, p.length - 16);
  if (body.length !== 35 + p[34] || !same(mac(key, body), p.subarray(p.length - 16))) return null;
  return { sr: p.slice(18, 34), name: new TextDecoder().decode(body.subarray(35)) };
}

export class Channel {
  constructor(key, cr, sr) {
    const salt = join(cr, sr);
    this.sid = sr.slice(0, 4);
    this.tx = derive(key, salt, 'mousetroller telefono>pc');
    this.rx = derive(key, salt, 'mousetroller pc>telefono');
    this.sent = 0;
    this.seen = 0;
  }
  static nonce(n) {
    const b = new Uint8Array(12), v = new DataView(b.buffer);
    v.setUint32(4, n >>> 0, true);
    v.setUint32(8, Math.floor(n / 2 ** 32), true);
    return b;
  }
  seal(body) {
    const n = Channel.nonce(++this.sent), head = join(new Uint8Array([VER, 3]), this.sid, n.subarray(4));
    const sealed = chacha(this.tx, n, body);
    return join(head, sealed, tag(this.tx, n, head, sealed));
  }
  open(p) {
    if (p.length < 30 || p[0] !== VER || p[1] !== 3 || !same(p.subarray(2, 6), this.sid)) return null;
    const v = new DataView(p.buffer, p.byteOffset), n = v.getUint32(6, true) + v.getUint32(10, true) * 2 ** 32;
    if (n <= this.seen) return null;
    const nonce = Channel.nonce(n), sealed = p.subarray(14, p.length - 16);
    if (!same(tag(this.rx, nonce, p.subarray(0, 14), sealed), p.subarray(p.length - 16))) return null;
    this.seen = n;
    return chacha(this.rx, nonce, sealed);
  }
}
