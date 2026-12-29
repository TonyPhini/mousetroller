#!/usr/bin/env node
// La tastiera a tasti tondi, quella del telefono che si apre da lì, e il mouse con la rotella. Si può lanciare insieme a prova_pagina.mjs.
import { prova, until, wait } from './banco.mjs';

prova(process.env.MT_PORTA ?? '47832', async ({ cdp, js, size, touch, shot, fresh, tap, mode, btn, check, errors }) => {
  let s;
  const board = (f) => js(`import('/app.js').then(({ board }) => (${f})(board))`);
  const at = async (id) => board(`(b) => { const k = b.key(${JSON.stringify(id)}); return [k.x + k.cw / 2, k.y + k.ch / 2]; }`);
  const type = async (...ids) => { for (const id of ids) { await tap(...(await at(id))); } };
  const keys = (t) => [...t.matchAll(/Key \{ mods: (\d+), key: (\d+), text: "((?:\\.|[^"\\])*)" \}/g)].map((m) => [+m[1], +m[2], JSON.parse(`"${m[3].replace(/\\'/g, "'")}"`)]);
  const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got) + ' invece di ' + JSON.stringify(want));
  const edges = (top, side, bottom) => cdp('Emulation.setSafeAreaInsetsOverride', { insets: { top, topMax: top, left: side, leftMax: side, bottom, bottomMax: bottom, right: side, rightMax: side } });
  // misure dell'iPhone 14 Pro Max aperto dall'icona sulla schermata Home
  const flat = async () => { await edges(0, 59, 21); await size(932, 430); await js(`dispatchEvent(new Event('resize')); 1`); await wait(250); }, stand = async () => { await edges(59, 0, 34); await size(430, 932); await js(`dispatchEvent(new Event('resize')); 1`); await wait(250); };

  await flat(); await fresh();
  await tap(59 + 268, 15); await wait(150);
  s = await fresh();
  check('«Tastiera» apre quella nostra, senza quella del telefono', await board('(b) => b.open && b.full') && await js(`document.getElementById('barra-tastiera').hidden && document.activeElement?.id !== 'campo'`));
  await shot('0d_tastiera');
  for (const [name, set] of [['sdraiata', flat], ['in piedi', stand]]) {
    await set();
    same(`${name}: ogni tasto risponde al suo centro, dentro lo schermo e senza sovrapporsi`, await board(`(b) => {
      const no = [], ks = b.keys.filter((k) => !k.ghost);
      for (const k of ks) {
        if (b.at({ x: k.bx + k.bw / 2, y: k.by + k.bh / 2 }).id !== k.id) no.push('centro ' + k.id);
        if (k.bx < b.box.x || k.by < b.box.y || k.bx + k.bw > b.box.x + b.box.w || k.by + k.bh > b.box.y + b.box.h) no.push('fuori ' + k.id);
        if (k.bx + k.bw > innerWidth || k.by + k.bh > innerHeight) no.push('oltre lo schermo ' + k.id);
        for (const q of b.keys) if (q !== k && q.id !== k.id && k.bx < q.bx + q.bw && q.bx < k.bx + k.bw && k.by < q.by + q.bh && q.by < k.by + k.bh) no.push(k.id + ' sopra ' + q.id);
      }
      return no; }`), []);
    same(`${name}: ci sono tutti i caratteri`, await board(`(b) => { const can = new Set(b.keys.filter((k) => k.c).flatMap((k) => [0, 1, 4].map((a) => b.glyph(k, a)))); b.caps = true; b.keys.filter((k) => k.c).forEach((k) => can.add(b.glyph(k, 0))); b.caps = false;
      return [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789àèéìòùÀÈÌÒÙ\\'"!?.,;:-_+*/=()[]{}<>@#%&$€£§°^~|\`' + String.fromCharCode(92)].filter((c) => !can.has(c)); }`), []);
  }
  await flat(); await fresh();

  await type('c', 'i', 'a', 'ò', 'space', '1');
  same('scrive', keys(await fresh()), [[0, 0, 'c'], [0, 0, 'i'], [0, 0, 'a'], [0, 0, 'ò'], [0, 5, ''], [0, 0, '1']]);
  await type('shift', 'q', 'w', 'shift', 'è', 'shift', '7'); await wait(350);
  same('Maiusc vale per un tasto', keys(await fresh()), [[0, 0, 'Q'], [0, 0, 'w'], [0, 0, 'é'], [0, 0, '/']]);
  await type('alt', 'ò', 'alt', '8', 'alt', 'e'); await wait(350);
  same('Alt: @ [ €', keys(await fresh()), [[0, 0, '@'], [0, 0, '['], [0, 0, '€']]);
  await type('caps', 'a', 'è', '1'); await shot('0h_maiuscole'); await type('caps', 'a');
  same('blocco maiuscole', keys(await fresh()), [[0, 0, 'A'], [0, 0, 'È'], [0, 0, '1'], [0, 0, 'a']]);
  await type('cmd', 'l', 'ctrl', 'shift', 'tab', 'esc', 'up', 'enter', 'back');
  same('scorciatoie e tasti speciali', keys(await fresh()), [[8, 0, 'l'], [3, 3, ''], [0, 4, ''], [0, 6, ''], [0, 1, ''], [0, 2, '']]);
  const cmd = await at('cmd'), c = await at('c'), v = await at('v');
  // alzare un dito solo: si ripete la mossa senza di lui
  const C = [...cmd, 0];
  await touch('touchStart', [C]); await touch('touchStart', [C, [...c, 1]]); await touch('touchMove', [C]); await touch('touchStart', [C, [...v, 2]]); await shot('0i_cmd_v'); await touch('touchMove', [C]); await touch('touchEnd', []);
  await type('x');
  same('Cmd tenuto vale per più tasti, poi si lascia', keys(await fresh()), [[8, 0, 'c'], [8, 0, 'v'], [0, 0, 'x']]);
  await wait(350); await tap(...cmd); await tap(...cmd); await type('c', 'v'); await tap(...cmd); await type('x');
  same('Cmd toccato due volte resta', keys(await fresh()), [[8, 0, 'c'], [8, 0, 'v'], [0, 0, 'x']]);
  await touch('touchStart', [await at('back')]); await wait(800); await touch('touchEnd', []);
  s = keys(await fresh()); await wait(200);
  check('cancella si ripete se tenuto, e smette', s.length >= 4 && s.length <= 8 && s.every((k) => k[1] === 2) && !keys(await fresh()).length, JSON.stringify(s));
  const [ax, ay] = await at('a'), [sx, sy] = await at('s');
  await touch('touchStart', [[ax, ay]]); await touch('touchStart', [[ax, ay], [sx, sy]]); await touch('touchMove', [[sx, sy, 1]]); await touch('touchEnd', []);
  same('due dita veloci: nessun tasto perso', keys(await fresh()), [[0, 0, 'a'], [0, 0, 's']]);
  await type('home', 'end', 'pgup', 'pgdn', 'fn', 'cerca', 'fn', 'left', 'cerca', 'copia', 'incolla');
  same('tasti rossi, fn e fila in alto', keys(await fresh()).map((k) => k[1]), [11, 12, 13, 14, 19, 11, 29, 27, 28]);
  await type('volup', 'play', 'finestre');
  s = await fresh();
  same('volume, play e finestre passano dal telecomando e si lasciano', [...s.matchAll(/keys: (\d+)/g)].map((m) => +m[1]), [256, 0, 128, 0, 64, 0]);
  check('la tastiera non manda dita al trackpad', !s.includes('Finger'), s);

  await tap(...(await at('telefono'))); await wait(450);
  check('la faccina apre la tastiera del telefono', await js(`!document.getElementById('barra-tastiera').hidden && document.activeElement?.id === 'campo'`));
  check('campo compatibile con iOS Safari (user-select: text)', await js(`(() => { const s = getComputedStyle(document.getElementById('campo')); return s.webkitUserSelect === 'text' || s.userSelect === 'text'; })()`));
  await fresh();
  await cdp('Input.insertText', { text: 'è ok 🙂' });
  await cdp('Input.insertText', { text: '\n' });
  await js(`const c = document.getElementById('campo'); c.value = '_'; c.dispatchEvent(new Event('input')); 1`);
  same('telefono: testo, invio e cancella', keys(await fresh()), [[0, 0, 'è ok 🙂'], [0, 1, ''], [0, 2, '']]);
  await tap(...(await btn('[data-m="8"]'))); await shot('0j_tastiera_del_telefono');
  await cdp('Input.insertText', { text: 'l' }); await tap(...(await btn('[data-k="4"]'))); await tap(...(await btn('[data-k="9"]')));
  same('telefono: Cmd+L, Esc, freccia', keys(await fresh()), [[8, 0, 'l'], [0, 4, ''], [0, 9, '']]);
  await touch('touchStart', [[300, 180]]); await touch('touchMove', [[340, 180]]); await touch('touchEnd', []);
  check('telefono: il trackpad resta usabile', (await fresh()).includes('Finger {') && await js(`document.activeElement?.id === 'campo'`));
  await tap(...(await btn('#chiudi-tastiera'))); await wait(350);
  check('FINE torna ai tasti tondi', await js(`document.getElementById('barra-tastiera').hidden`) && await board('(b) => b.open'));
  await fresh();

  await stand();
  const dims = (t) => t.match(/w: \d+, h: \d+/)?.[0];
  await fresh();
  await touch('touchStart', [[200, 300]]); await touch('touchMove', [[240, 300]]); await touch('touchEnd', []); await type('g');
  s = await fresh();
  check('in piedi: trackpad sopra e tastiera sotto', s.includes('Finger {') && keys(s).some((k) => k[2] === 'g'), s);
  await shot('0k_tastiera_in_piedi');
  await type('shift'); await tap(...(await at('shift'))); await type('a', 'b', 'shift', 'a'); await wait(350);
  same('in piedi: due tocchi su Maiusc = tutte maiuscole', keys(await fresh()), [[0, 0, 'A'], [0, 0, 'B'], [0, 0, 'a']]);
  await touch('touchStart', [await at('g')]); await shot('0l_tasto_premuto'); await touch('touchEnd', []);
  await tap(268, 59 + 15); await wait(200);
  check('«Tastiera» la richiude', !(await board('(b) => b.open')));
  await flat(); await fresh();
  await touch('touchStart', [[300, 200]]); await touch('touchEnd', []); const open = dims(await fresh());
  await tap(59 + 268, 15); await wait(200); await type('a'); const shut = dims(await fresh());
  check('sdraiata: per il PC il trackpad resta lo stesso', shut === undefined || shut === open, `${open} ${shut}`);
  await edges(0, 47, 21); await size(844, 298); await wait(250); await shot('0m_tastiera_in_safari');
  check('ci sta anche dentro Safari sdraiato', await board('(b) => b.d >= 28'), String(await board('(b) => b.d')));
  await flat(); await type('notte'); await shot('0n_tastiera_notte'); await type('notte');
  await type('mouse'); await wait(300);
  check('il secondo tasto in alto passa al mouse', await js(`localStorage.getItem('modo')`) === 'mouse' && !(await board('(b) => b.open')));

  await edges(0, 0, 0); await size(932, 430); await js(`dispatchEvent(new Event('resize')); 1`); await wait(250); await fresh();
  await shot('0e_mouse');
  await tap(220, 390); await tap(700, 390);
  s = await fresh();
  check('mouse: sinistro e destro', s.includes('buttons: 1, fingers: []') && s.includes('buttons: 2, fingers: []') && s.trimEnd().endsWith('buttons: 0, fingers: [] }'), s);
  await touch('touchStart', [[220, 390], [350, 160]]); await touch('touchMove', [[220, 390], [410, 160]]); await touch('touchEnd', []);
  s = await fresh();
  check('mouse: tieni sinistro e trascina', /buttons: 1, fingers: \[Finger/.test(s), s);
  await tap(466, 390); s = await fresh();
  check('rotella premuta = clic centrale', s.includes('buttons: 4, fingers: []') && s.trimEnd().endsWith('buttons: 0, fingers: [] }') && !s.includes('Finger'), s);
  await touch('touchStart', [[466, 400]]);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [[466, 400 - 5 * i]]); if (i === 5) await shot('0o_rotella'); }
  await touch('touchEnd', []);
  s = await fresh();
  const ys = [...s.matchAll(/fingers: \[Finger \{ id: \d+, x: \d+, y: (\d+) \}, Finger/g)].map((m) => +m[1]);
  check('rotella: due dita che scorrono in su, senza salti', ys.length >= 7 && ys.every((y, i) => !i || y < ys[i - 1]) && s.trimEnd().endsWith('fingers: [] }'), s);
  check('rotella: il primo passo basta a non sembrare un tocco (2 mm)', ys[0] - ys.at(-1) > 200, ys.join());
  await tap(700, 340); await wait(200);
  check('mouse: il tasto sopra il destro apre la tastiera', await board('(b) => b.open'));
  await type('t', 'v'); same('mouse: scrive', keys(await fresh()), [[0, 0, 't'], [0, 0, 'v']]);
  await stand(); await shot('0g_mouse_tastiera'); await fresh();
  const [lx, ly] = await js(`import('/app.js').then(({ board }) => [100, board.box.y - 40])`);
  await tap(lx, ly); s = await fresh();
  check('mouse in piedi: clic e tastiera insieme', s.includes('buttons: 1, fingers: []'), s);
  await tap(268, 59 + 15); await wait(200); await shot('0f_mouse_in_piedi');
  await tap(80, 59 + 15); await wait(200); await shot('1b_menu_in_piedi');
  await js(`document.querySelector('[data-modo="tastiera"]').click(); 1`); await wait(200);
  check('dal menu', await board('(b) => b.open'));
  check('nessun errore nella pagina', !errors.length, errors.join('\n'));
});
