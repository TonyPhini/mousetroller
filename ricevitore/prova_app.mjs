#!/usr/bin/env node
// La pagina come sta nell'app per Android: niente QR e niente rete, i messaggi passano da un ponte finto a un canale lento come il Bluetooth
// misurato sul Galaxy Tab Active3 (circa 35 messaggi al secondo).
import net from 'node:net';
import { prova, until, wait } from './banco.mjs';

const BLU = 47846, SLOW = 28;
process.env.MT_BLU = `${BLU},${SLOW}`;
prova.extra = { MT_NOME: 'Legion', MT_SISTEMA: 'linux' };

prova(process.env.MT_PORTA ?? '47836', async ({ cdp, js, size, touch, shot, fresh, tap, btn, check, errors, log }) => {
  const calls = [], tell = (id, kind, value = '') => js(`window.daBlu?.(${id}, '${kind}', '${value}')`);
  let radio = 'acceso', socket = null, sent = 0, still = null;
  prova.called = (payload) => {
    const [what, id, m] = JSON.parse(payload);
    if (what === 'manda') { sent++; const b = Buffer.from(m, 'base64'), n = Buffer.alloc(2); n.writeUInt16BE(b.length); const d = Buffer.concat([n, b]); return socket?.id === id && (still ? still.push(d) : socket.write(d)); }
    calls.push(what === 'tv' || what === 'blu' ? `${what} ${id}` : what);
    if (what === 'chiudi' && socket?.id === id) return socket.end();
    if (what !== 'apri') return;
    if (radio !== 'acceso') { tell(id, 'stato', radio); return tell(id, 'chiuso'); }
    const s = socket = net.connect(BLU, '127.0.0.1');
    s.id = id; s.setNoDelay(true);
    let left = Buffer.alloc(0);
    s.on('connect', () => { tell(id, 'stato', 'collegato'); tell(id, 'aperto'); });
    s.on('data', (d) => {
      left = Buffer.concat([left, d]);
      while (left.length >= 2 && left.length >= 2 + left.readUInt16BE(0)) { const n = left.readUInt16BE(0); tell(id, 'm', left.subarray(2, 2 + n).toString('base64')); left = left.subarray(2 + n); }
    });
    s.on('error', () => {});
    s.on('close', () => tell(id, 'chiuso'));
  };
  await cdp('Runtime.addBinding', { name: 'nodo' });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.Ponte = Object.fromEntries(['tv', 'apri', 'manda', 'chiudi', 'blu'].map((n) => [n, (...a) => nodo(JSON.stringify([n, ...a]))]));` });
  const open = async () => { await cdp('Page.reload'); await until(() => js(`document.getElementById('avvio')?.hidden ?? false`)); await wait(200); };
  const linked = () => js(`import('/app.js').then(({ link }) => link.state === 'collegato')`);
  const board = (f) => js(`import('/app.js').then(({ board }) => (${f})(board))`);
  const at = (id) => board(`(b) => { const k = b.key(${JSON.stringify(id)}); return [k.x + k.cw / 2, k.y + k.ch / 2]; }`);
  const keys = (t) => [...t.matchAll(/Key \{ mods: (\d+), key: (\d+), text: "([^"]*)" \}/g)].map((m) => +m[2] ? `<${m[2]}>` : m[3]).join('');
  const touches = (t) => [...t.matchAll(/Finger \{ id: (\d+), x: (\d+), y: (\d+) \}/g)].map((m) => +m[2]);
  const says = () => js(`document.getElementById('messaggio').hidden ? '' : document.getElementById('m-titolo').textContent`);
  const go = (id) => js(`import('/app.js').then(({ setMode }) => { setMode('${id}'); })`);

  await cdp('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-T575 Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Safari/537.36' });
  await size(1280, 800);   // il Tab Active3 sdraiato
  await js(`localStorage.clear(); localStorage.setItem('modo', 'tv')`);   // come lo lascia la 0.8.1
  await open();
  check('si collega senza QR', await until(linked), log());
  check('chi aggiorna dalla 0.8.1 trova la tastiera, quella per Linux', await board(`(b) => b.open && !b.full && b.system === 'linux' && b.name === 'Legion'`));
  check('la chiave non resta scritta', !(await js(`JSON.stringify(localStorage)`)).match(/"chiave\\*":\\*"[^\\"]/), await js(`JSON.stringify(localStorage)`));
  check('la TV non viene cercata se non serve', !calls.some((c) => c.startsWith('tv')), calls.join());
  await wait(400); await shot('8a_app_tastiera'); await fresh();

  // si scrive in fretta: 12 tasti al secondo, più del doppio di una persona veloce
  const word = 'provaprovaprova';
  const spots = Object.fromEntries(await Promise.all([...new Set(word)].map(async (c) => [c, await at(c)])));
  for (const c of word) { await touch('touchStart', [spots[c]]); await wait(40); await touch('touchEnd', []); await wait(40); }
  let s = keys(await fresh(300));
  check('scrivendo in fretta non si perde niente', s === word, s);
  const q = await at("'"), sayQ = () => board(`(b) => b.glyph(b.key("'"), b.typed.get("'"))`);
  await tap(...(await at('shift'))); await wait(60); await touch('touchStart', [q]); await wait(60);
  check('Maiusc e poi «?»: la bolla mostra «?»', (await sayQ()) === '?', await sayQ()); await shot('8f_punto_interrogativo');
  await touch('touchEnd', []); await tap(...q); await wait(30);
  check('senza Maiusc è un apostrofo', (await sayQ()) === "'", await sayQ());
  s = await fresh(300); check('e così arrivano', /text: "\?"[^]*text: "\\?'"/.test(s), s);

  // la radio si ferma quattro secondi: il collegamento resta, e quello che si è scritto intanto arriva dopo
  still = []; await tap(...spots.p); await wait(2000);
  const saysWeak = await js(`import('/app.js').then(({ link }) => link.weak && link.state === 'collegato')`);
  await shot('8g_linea_ferma'); await tap(...spots.r); await wait(2000);
  const kept = still; still = null; kept.forEach((d) => socket.write(d));
  s = await fresh(700);
  check('linea ferma quattro secondi: lo dice e non cade', saysWeak && /linea ferma/.test(s) && /ripresa/.test(s) && !/scollegato/.test(s) && await linked(), s);
  check('i tasti scritti intanto arrivano', keys(s) === 'pr', keys(s));
  check('e l’avviso sparisce', await until(() => js(`import('/app.js').then(({ link }) => !link.weak)`), 1000));

  await tap(...(await at('volup')));
  s = await fresh(300);
  check('il volume si preme e si lascia', /keys: 256/.test(s) && /keys: 0/.test(s), s);

  await go('trackpad'); await wait(300);
  await js(`import('/app.js').then(({ board, link }) => { window.L = link; })`);
  await fresh();
  // il dito striscia per 2 secondi, più veloce di quanto il canale possa portare
  const heard = []; prova.heard = (d) => { if (d.includes('Finger')) heard.push(performance.now()); };
  sent = 0;
  // 120 posizioni al secondo: da fuori Chrome non ce la fa, quindi le dita le muove la pagina
  const [x, ...flight] = await js(`new Promise((done) => {
    const c = document.getElementById('scena'), t0 = performance.now();
    let x = 200, n = 0;
    const e = (type) => { const t = new Touch({ identifier: 1, target: c, clientX: x, clientY: 400 }); c.dispatchEvent(new TouchEvent(type, { changedTouches: [t], touches: type === 'touchend' ? [] : [t], cancelable: true })); };
    e('touchstart');
    const go = setInterval(() => {
      for (const now = performance.now() - t0; n < now / 8.33 && n < 240; n++) { x += 3; e('touchmove'); }
      if (n < 240) return;
      clearInterval(go);
      const out = [x, L.gruppi.queue.length, L.gruppi.flight.length];
      e('touchend');
      done(out);
    }, 4);
  })`);
  const msgs = sent, end = performance.now();
  await wait(500);
  s = await fresh(0); prova.heard = null;
  const xs = touches(s), stopped = heard.at(-1) - end, want = Math.round((x * 100) / (160 / 25.4));
  check('il dito arriva dove deve', Math.abs(xs.at(-1) - want) < 60, `${xs.at(-1)} invece di ${want}`);
  check('il puntatore si ferma col dito, senza coda', stopped < 200, `${Math.round(stopped)} ms dopo`);
  check('non passano più messaggi di quanti il canale ne porta', msgs < 2100 / SLOW + 6 && flight[1] <= 2 && flight[0] <= 12, `${msgs} messaggi, coda ${flight}`);
  check('le posizioni sono molte più dei messaggi', new Set(xs).size > msgs * 2, `${new Set(xs).size} posizioni in ${msgs} messaggi`);
  // il passo: quanto tempo passa fra una posizione e l'altra sul computer
  const gaps = heard.slice(1).map((t, i) => t - heard[i]).sort((a, b) => a - b);
  check('il puntatore non va a scatti', gaps[Math.floor(gaps.length * 0.95)] < 30, `95% entro ${Math.round(gaps[Math.floor(gaps.length * 0.95)])} ms`);
  console.log(`   ${msgs} messaggi, ${new Set(xs).size} posizioni, passo mediano ${gaps[gaps.length >> 1].toFixed(0)} ms, fermo dopo ${Math.round(stopped)} ms, andata e ritorno ${Math.round(await js('L.delay'))} ms`);

  // un tocco brevissimo mentre il canale è pieno
  await go('xbox360'); await wait(400); await fresh();
  await js(`(() => { const e = (b) => { const v = new Uint8Array(13); v[0] = 2; v[1] = b; L.gruppi.add(v); }; for (let i = 0; i < 12; i++) { e(1); e(0); } })()`);
  s = await fresh(700);
  const presses = [...s.matchAll(/buttons: (\d+), lx/g)].map((m) => +m[1]).filter((b, i, l) => b !== l[i - 1]);
  check('dodici tocchi in un istante: nessuno perso', presses.filter((b) => b === 1).length === 12, presses.join());
  await shot('8b_app_controller');

  // spostamenti del telecomando: a canale fermo si sommano
  await go('telecomando'); await wait(400); await fresh();
  await js(`(() => { for (let i = 0; i < 100; i++) { const v = new Uint8Array(8); v[0] = 3; v[4] = 3; v[6] = 2; L.gruppi.add(v); } })()`);
  s = await fresh(700);
  const sum = [0, 0]; for (const m of s.matchAll(/dx: (-?\d+), dy: (-?\d+)/g)) { sum[0] += +m[1]; sum[1] += +m[2]; }
  check('gli spostamenti accodati si sommano', sum[0] === 300 && sum[1] === 200, sum.join());

  // il menu: c'è tutto
  await js(`document.getElementById('menu').hidden || document.getElementById('chiudi').click()`);
  await go('trackpad'); await wait(200); await tap(60, 15); await wait(300);
  const list = await js(`[...document.querySelectorAll('#modi [data-modo]')].map((b) => b.dataset.modo).join()`);
  check('nel menu ci sono tastiera, trackpad, mouse, otto controller, telecomando e TV', list === 'tastiera,trackpad,mouse,ps1,ps2,xbox360,nes,snes,n64,gamecube,switchpro,telecomando,tv', list);
  check('il menu dice a chi è collegato', (await js(`document.getElementById('nota').textContent`)).includes('Legion via Bluetooth'));
  await shot('8c_app_menu');
  await js(`import('/app.js').then(({ link }) => { link.ricerca = true; })`);
  await js(`document.getElementById('chiudi').click()`); await tap(60, 15); await wait(200);
  check('se il computer cerca dispositivi spiega di chiudere quella finestra', (await js(`document.getElementById('nota').textContent`)).includes('Chiudila')); await shot('8h_ricerca');
  await js(`import('/app.js').then(({ link }) => { link.ricerca = false; })`);
  await fresh();
  await tap(...(await btn('[data-modo="tv"]')));
  await wait(500);
  check('con la TV il computer si saluta', /telefono scollegato/.test(await fresh()) && calls.includes('tv {"cosa":"ciao","via":"blu"}') && !(await linked()), calls.join(' '));
  await go('tastiera');
  check('tornando alla tastiera si ricollega e lascia la TV', await until(linked) && calls.includes('tv {"cosa":"basta"}'), calls.join(' '));
  await open();
  check('si riapre com’era', await board(`(b) => b.open`) && await until(linked));

  // il canale cade in mezzo a un tasto tenuto
  await go('xbox360'); await wait(300); await fresh();
  socket.destroy();
  check('caduto il canale il computer lascia tutto', /telefono scollegato/.test(await fresh(300)));
  check('e si ricollega da sola', await until(linked, 6000));
  radio = 'nessuno'; socket.destroy();
  check('nessun computer abbinato: lo spiega', await until(async () => (await says()) === 'Abbina il computer', 6000), await says());
  await shot('8d_app_abbina');
  await tap(...(await btn('#m-tasti button')));
  check('e apre le impostazioni', calls.at(-1) === 'blu impostazioni' || calls.includes('blu impostazioni'), calls.join(' '));
  await wait(2500);
  await size(800, 1280); await go('tastiera');
  // i caratteri arrivano dopo il primo disegno, come alla prima apertura dell'app
  await cdp('Network.enable'); await cdp('Network.setCacheDisabled', { cacheDisabled: true });
  prova.event = (m) => { if (m.method === 'Fetch.requestPaused') setTimeout(() => cdp('Fetch.continueRequest', { requestId: m.params.requestId }), 700); };
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*.ttf' }] });
  await open(); await cdp('Fetch.disable'); await wait(300);
  check('in piedi, senza computer: i caratteri sono quelli giusti anche nel primo disegno', true === await board(`async (b) => {
    const now = b.sheet.toDataURL(); b.shown = null; dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 200)); return now === b.sheet.toDataURL() && document.fonts.check('16px VT'); }`));
  await shot('8e_app_in_piedi'); await js(`document.querySelector('#m-tasti button:last-child')?.click()`); await size(1280, 800); await wait(2500);
  check('la spiegazione non ricompare da sola', (await says()) === '', await says());
  radio = 'permesso';
  check('manca il permesso: lo chiede', await until(async () => (await says()) === 'Permesso', 6000), await says());
  await js(`document.querySelector('#m-tasti button').click()`);
  radio = 'acceso';
  check('dopo, si collega', calls.includes('blu permesso') && await until(linked, 6000));
  check('nessun errore nella pagina', !errors.filter((e) => !/WebSocket/.test(e)).length, errors.join(' | '));
});
