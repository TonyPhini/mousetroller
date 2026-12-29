#!/usr/bin/env node
// Tutti i tasti, uno per uno, sullo schermo del Galaxy Tab Active3 sdraiato e in piedi, con la tastiera del PC con Linux: che cosa arriva al PC
// si confronta con le tabelle scritte qui, che non vengono dal programma. Senza argomenti fa le quattro parti insieme, ognuna con la sua porta.
import { spawn } from 'node:child_process';
import { prova, until, wait } from './banco.mjs';

const PARTS = ['sdraiato', 'in piedi', 'controller sdraiati', 'controller in piedi'], part = process.argv[2];
if (!part) {
  const all = await Promise.all(PARTS.map((name, i) => new Promise((done) => {
    const p = spawn(process.execPath, [process.argv[1], name], { env: { ...process.env, MT_PORTA: 47840 + i } });
    let out = '';
    for (const o of [p.stdout, p.stderr]) o.on('data', (d) => { out += d; });
    p.on('close', (code) => { console.log(`-- ${name}\n${out.trimEnd()}`); done(code); });
  })));
  process.exit(all.some(Boolean) ? 1 : 0);
}
prova.extra = { MT_NOME: 'Legion', MT_SISTEMA: 'linux' };
// segno normale, con Maiusc, con AltGr: la tastiera italiana dei PC
const IT = { ...Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map((c) => [c, [c, c.toUpperCase(), c === 'e' ? '€' : c]])),
  1: '1!1', 2: '2"2', 3: '3£3', 4: '4$4', 5: '5%€', 6: '6&6', 7: '7/{', 8: '8([', 9: '9)]', 0: '0=}', "'": "'?`", ì: 'ì^~', è: 'èé[', '+': '+*]', ò: 'òç@', à: 'à°#', ù: 'ù§ù', '<': '<>|', ',': ',;,', '.': '.:.', '-': '-_-', '\\': '\\|`', '@': '@#\\' };
const SPECIAL = { enter: 1, back: 2, tab: 3, esc: 4, space: 5, up: 6, down: 7, left: 8, right: 9, del: 10, home: 11, end: 12, pgup: 13, pgdn: 14, cerca: 29, copia: 27, incolla: 28, print: 30 };
const FN = { ...Object.fromEntries([...'1234567890'].map((d, i) => [d, 15 + i])), back: 10, up: 13, down: 14, left: 11, right: 12, print: 31 };
const FN_WIDE = Object.fromEntries(['mute', 'voldown', 'volup', 'play', 'finestre', 'cerca', 'copia', 'incolla', 'telefono', 'trackpad', 'mouse', 'controller'].map((n, i) => [n, 15 + i])), FN_TALL = { "'": 25, ì: 26 };
const REMOTE = { up: 1, down: 2, left: 4, right: 8, ok: 16, back: 32, home: 64, play: 128, volup: 256, voldown: 512, mute: 1024 };
const PAD = { a: 1, b: 2, x: 4, y: 8, lb: 16, rb: 32, select: 64, start: 128, guide: 256, l3: 512, r3: 1024, up: 2048, down: 4096, left: 8192, right: 16384 };

prova(process.env.MT_PORTA ?? '47837', async ({ js, cdp, size, touch, shot, fresh, tap, btn, check, errors }) => {
  const board = (f) => js(`import('/app.js').then(({ board }) => (${f})(board))`);
  const go = (id) => js(`import('/app.js').then(({ setMode }) => { setMode('${id}'); })`);
  const keys = (t) => [...t.matchAll(/Key \{ mods: (\d+), key: (\d+), text: "((?:\\.|[^"\\])*)" \}/g)].map((m) => [+m[1], +m[2], JSON.parse(`"${m[3].replace(/\\'/g, "'")}"`)].join(' '));
  /** Confronta due elenchi e dice solo dove cambiano. */
  const same = (name, got, want, ids) => { const no = want.map((w, i) => (w === got[i] ? '' : `${ids[i]}: «${got[i]}» invece di «${w}»`)).filter(Boolean); check(`${name}: ${want.length} tasti`, !no.length && got.length === want.length, `${got.length} arrivati; ` + no.slice(0, 8).join(', ')); };
  const stand = async (w, h) => { await size(w, h); await js(`dispatchEvent(new Event('resize')); 1`); await wait(250); };
  await cdp('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-T575) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' });

  const sizes = [['sdraiato', 1280, 800], ['in piedi', 800, 1280]];
  for (const [how, w, h] of sizes.filter((s) => s[0] === part)) {
    await stand(w, h); await go('tastiera'); await wait(200);
    const pos = Object.fromEntries(await board(`(b) => b.keys.filter((k) => !k.ghost).map((k) => [k.id, [k.x + k.cw / 2, k.y + k.ch / 2]])`)), ids = Object.keys(pos);
    const chars = ids.filter((i) => i in IT), special = ids.filter((i) => i in SPECIAL), fns = { ...FN, ...(w > h ? FN_WIDE : FN_TALL) };
    const known = new Set([...chars, ...special, ...Object.keys(REMOTE), 'shift', 'shift2', 'caps', 'ctrl', 'ctrl2', 'fn', 'cmd', 'alt', 'altgr', 'finestre', 'telefono', 'trackpad', 'mouse', 'controller', 'chiudi']);
    check(`${how}: ogni tasto è conosciuto da questa prova`, ids.every((i) => known.has(i)), ids.filter((i) => !known.has(i)).join());
    check(`${how}: ci sono tutte le lettere, le cifre e i segni`, Object.keys(IT).every((i) => i in pos || i === (w > h ? '@' : '\\')), Object.keys(IT).filter((i) => !(i in pos)).join());
    /** Preme una serie di tasti, con un modificatore tenuto da un altro dito. */
    const series = async (list, mod) => {
      await fresh(30);
      // Chrome non sa alzare un dito finto solo: con un modificatore tenuto i tocchi si danno alla pagina direttamente
      if (mod) await js(`(async () => {
        const c = document.getElementById('scena'), go = (type, id, [x, y]) => c.dispatchEvent(new TouchEvent(type, { cancelable: true, changedTouches: [new Touch({ identifier: id, target: c, clientX: x, clientY: y })] }));
        go('touchstart', 100, ${JSON.stringify(pos[mod])});
        for (const p of ${JSON.stringify(list.map((i) => pos[i]))}) { go('touchstart', 101, p); await new Promise((r) => setTimeout(r, 8)); go('touchend', 101, p); }
        go('touchend', 100, ${JSON.stringify(pos[mod])}); })()`);
      else for (const i of list) { await touch('touchStart', [pos[i]]); await wait(6); await touch('touchEnd', []); await wait(4); }
      return keys(await fresh(250));
    };
    same(`${how}, normale`, await series(chars), chars.map((i) => `0 0 ${IT[i][0]}`), chars);
    same(`${how}, Maiusc tenuto`, await series(chars, 'shift'), chars.map((i) => `0 0 ${IT[i][1]}`), chars);
    if (w > h) same(`${how}, Maiusc di destra`, await series(chars, 'shift2'), chars.map((i) => `0 0 ${IT[i][1]}`), chars);
    same(`${how}, AltGr`, await series(chars, 'altgr'), chars.map((i) => `0 0 ${IT[i][2]}`), chars);
    for (const [m, n] of [['ctrl', 2], ['alt', 4], ['cmd', 8]]) same(`${how}, ${m}`, await series(chars, m), chars.map((i) => `${n} 0 ${i}`), chars);
    same(`${how}, tasti speciali`, await series(special), special.map((i) => `0 ${SPECIAL[i]} `), special);
    const shifted = special.filter((i) => !['cerca', 'copia', 'incolla'].includes(i));
    same(`${how}, speciali con Maiusc`, await series(shifted, 'shift'), shifted.map((i) => `1 ${SPECIAL[i]} `), shifted);
    const f = ids.filter((i) => i in fns); same(`${how}, fn`, await series(f, 'fn'), f.map((i) => `0 ${fns[i]} `), f);
    // blocco maiuscole: solo le lettere, i segni restano quelli di sotto
    if (w > h) await tap(...pos.caps); else { await tap(...pos.shift); await tap(...pos.shift); }
    same(`${how}, blocco maiuscole`, await series(chars), chars.map((i) => `0 0 ${IT[i][0].toUpperCase()}`), chars);
    await tap(...pos[w > h ? 'caps' : 'shift']); await wait(350);
    check(`${how}: il blocco si toglie`, (await series(['a'])).join() === '0 0 a');
    // Maiusc toccato e lasciato: la bolla e il tasto premuto devono mostrare il segno che è partito
    const wrong = [];
    for (const i of chars) {
      await touch('touchStart', [pos.shift]); await touch('touchEnd', []); await touch('touchStart', [pos[i]]);
      const seen = await board(`(b) => b.glyph(b.key(${JSON.stringify(i)}), b.typed.get(${JSON.stringify(i)}))`);
      if (seen !== IT[i][1]) wrong.push(`${i} mostra ${seen}`);
      if (i === "'") { await wait(60); await shot(`9_punto_interrogativo_${w > h ? 'sdraiato' : 'in_piedi'}`); }
      await touch('touchEnd', []);
    }
    check(`${how}: la bolla mostra il segno scritto, su ${chars.length} tasti`, !wrong.length, wrong.join(', '));
    same(`${how}, Maiusc toccato prima`, keys(await fresh(200)), chars.map((i) => `0 0 ${IT[i][1]}`), chars);
    const media = ids.filter((i) => ['mute', 'voldown', 'volup', 'play'].includes(i));
    await fresh(); for (const i of media) await tap(...pos[i]);
    const sent = [...(await fresh(200)).matchAll(/keys: (\d+)/g)].map((m) => +m[1]);
    check(`${how}: volume, muto, play`, JSON.stringify(sent) === JSON.stringify(media.flatMap((i) => [REMOTE[i], 0])), JSON.stringify(sent));
    if (pos.finestre) { await tap(...pos.finestre); check(`${how}: finestre = Super+W`, keys(await fresh(150)).join() === '8 0 w'); }
    for (const [i, now] of [['trackpad', 'trackpad'], ['mouse', 'mouse'], ['controller', 'ps2'], ['chiudi', 'trackpad']]) if (pos[i]) {
      await go('tastiera'); await wait(80); await tap(...pos[i]); await wait(120);
      const mode = await js(`localStorage.getItem('modo')`), open = await board('(b) => b.open');
      check(`${how}: tasto «${i}»`, !open && (mode === now || i === 'controller' && !['tastiera', 'trackpad', 'mouse'].includes(mode)), `${mode} ${open}`);
    }
  }

  // i controller: tutti i tasti, la croce e le levette
  const models = JSON.parse(await js(`import('/modelli.js').then(({ MODELS, REMOTE }) => JSON.stringify([...MODELS, REMOTE].map((m) => ({ id: m.id, dpad: m.dpad, left: m.left, right: m.right, keys: m.keys.map((k) => [k.act, k.x, k.y, k.face]) }))))`));
  let count = 0;
  for (const [how, w, h] of sizes.filter((s) => part.startsWith('controller') && part.includes(s[0].slice(0, 5)))) for (const m of models.slice(0, -1)) {
    const u = Math.min(Math.max(w, h) / 932, Math.min(w, h) / 430);
    const at = (x, y) => { const a = Math.max(w, h) / 2 + x * u, b = y * u; return w > h ? [a, b] : [w - b, a]; };
    await stand(w, h); await go(m.id); await wait(120); await fresh();
    const no = [], arm = m.dpad[2] * 0.7, want = [...m.keys.map(([a, x, y]) => [a, x, y]), ...[['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]].map(([a, x, y]) => [a, m.dpad[0] + x * arm, m.dpad[1] + y * arm])];
    for (const [a, x, y] of want) {
      await touch('touchStart', [at(x, y)]); await wait(25); await touch('touchEnd', []);
      const p = [...(await fresh(45)).matchAll(/Pad\(Pad \{ buttons: (\d+), lx: (-?\d+), ly: (-?\d+), rx: (-?\d+), ry: (-?\d+), lt: (\d+), rt: (\d+) \}\)/g)].map((q) => q.slice(1).map(Number)), first = p.find((q) => q.some(Boolean)) ?? [];
      const ok = Array.isArray(a) ? first[0] === 0 && first[3] === a[1] * 32767 && first[4] === a[2] * 32767 : a === 'lt' ? first[5] === 255 && !first[0] : a === 'rt' ? first[6] === 255 && !first[0] : first[0] === PAD[a] && !first.slice(1).some(Boolean);
      if (!ok || p.at(-1)?.some(Boolean)) no.push(`${a}: ${JSON.stringify(p)}`);
      count++;
    }
    for (const [side, i] of [['left', 1], ['right', 3]]) if (m[side]) for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const c = at(...m[side]), e = at(m[side][0] + dx * 80, m[side][1] + dy * 80);
      await touch('touchStart', [c]); await touch('touchMove', [e]); await wait(25); await touch('touchEnd', []); await wait(260);
      const p = [...(await fresh(30)).matchAll(/Pad\(Pad \{ buttons: (\d+), lx: (-?\d+), ly: (-?\d+), rx: (-?\d+), ry: (-?\d+)/g)].map((q) => q.slice(1).map(Number));
      if (!p.some((q) => q[i] === dx * 32767 && q[i + 1] === dy * 32767 && !q[0]) || p.at(-1)?.some(Boolean)) no.push(`levetta ${side} ${dx},${dy}: ${JSON.stringify(p)}`);
      count++;
    }
    check(`${how}: ${m.id}, ${want.length} tasti${m.left ? ' e le levette' : ''}`, !no.length, no.slice(0, 5).join('\n'));
  }
  if (count) console.log(`   ${count} pressioni sui controller`);
  if (part !== 'in piedi') return check('nessun errore nella pagina', !errors.length, errors.join('\n'));

  // il telecomando del computer
  const r = models.at(-1);
  await stand(800, 1280); await go(r.id); await wait(150); await fresh();
  const u = Math.min(800 / 430, 1280 / 932), at = (x, y) => [400 + x * u, (1280 - 932 * u) / 2 + y * u], no = [], arm = r.dpad[2] * 0.75;
  for (const [a, x, y] of [...r.keys, ['up', r.dpad[0], r.dpad[1] - arm], ['down', r.dpad[0], r.dpad[1] + arm], ['left', r.dpad[0] - arm, r.dpad[1]], ['right', r.dpad[0] + arm, r.dpad[1]]]) {
    await touch('touchStart', [at(x, y)]); await wait(25); await touch('touchEnd', []);
    const p = [...(await fresh(45)).matchAll(/Remote \{ buttons: (\d+), keys: (\d+)/g)].map((q) => [+q[1], +q[2]]), want = a === 'click' ? [1, 0] : a === 'right-click' ? [2, 0] : [0, REMOTE[a]];
    if (JSON.stringify(p) !== JSON.stringify([want, [0, 0]])) no.push(`${a}: ${JSON.stringify(p)}`);
  }
  check(`telecomando del computer: ${r.keys.length + 4} tasti`, !no.length, no.join('\n'));

  // il menu: ogni figurina porta al suo modo, i pulsanti fanno quello che dicono
  await stand(1280, 800);
  const menu = async () => { await go('trackpad'); await wait(60); await tap(60, 15); await wait(120); };
  await menu();
  const figures = await js(`[...document.querySelectorAll('.figurina')].map((f) => f.dataset.modo)`), lost = [];
  for (const f of figures) { await menu(); await tap(...(await btn(`.figurina[data-modo="${f}"]`))); await wait(100); const now = f === 'tastiera' ? await board('(b) => b.open') : (await js(`localStorage.getItem('modo')`)) === f; if (!now || !(await js(`document.getElementById('menu').hidden`))) lost.push(f); }
  check(`menu: ${figures.length} figurine`, figures.length === 12 && !lost.length, lost.join());
  for (const [id, item] of [['vibra', 'vibrazione'], ['notte', 'notte']]) { await menu(); const a = await js(`localStorage.getItem('${item}')`); await tap(...(await btn('#' + id))); const b = await js(`localStorage.getItem('${item}')`); await tap(...(await btn('#' + id))); const c = await js(`localStorage.getItem('${item}')`); check(`menu: «${item}» si accende e si spegne`, b !== a && c !== b, [a, b, c].join()); }
  await tap(...(await btn('#chiudi'))); check('menu: si chiude', await js(`document.getElementById('menu').hidden`));
  check('nessun errore nella pagina', !errors.length, errors.join('\n'));
});
