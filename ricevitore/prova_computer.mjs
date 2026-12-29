#!/usr/bin/env node
// Due computer finti, un Mac e un Legion, che si conoscono: la pagina arriva dal Mac e passa dall'uno all'altro coi due tasti sopra la tastiera.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prova, until, wait } from './banco.mjs';

const here = dirname(fileURLToPath(import.meta.url)), bin = join(here, process.env.MT_BIN ?? 'target/release/mousetroller');
const mac = process.env.MT_PORTA ?? '47834', legion = String(+mac + 1), tmp = mkdtempSync(join(tmpdir(), 'mt-legion-'));
const env = { ...process.env, XDG_CONFIG_HOME: tmp, MT_PORTA: legion, MT_NOME: 'Legion', MT_SISTEMA: 'linux' };
let log = '', other = null;
const start = async () => { other = spawn(bin, ['--finto'], { env }); for (const o of [other.stdout, other.stderr]) o.on('data', (d) => { log += d; }); const n = log.length; await until(() => log.slice(n).includes('acceso')); };
process.on('exit', () => other?.kill());

prova(mac, async ({ cdp, js, size, shot, fresh, tap, check, errors, log: macLog, home }) => {
  const add = (to, card) => execFileSync(bin, ['aggiungi'], { env: to, input: card }).toString(), card = (of) => execFileSync(bin, ['scheda'], { env: of }).toString();
  const board = (f) => js(`import('/app.js').then(({ board }) => (${f})(board))`);
  const at = (id) => board(`(b) => { const k = b.key(${JSON.stringify(id)}); return [k.x + k.cw / 2, k.y + k.ch / 2]; }`);
  const type = async (...ids) => { for (const id of ids) await tap(...(await at(id))); };
  const keys = (t) => [...t.matchAll(/Key \{ mods: (\d+), key: (\d+), text: "((?:\\.|[^"\\])*)" \}/g)].map((m) => [+m[1], +m[2], JSON.parse(`"${m[3].replace(/\\'/g, "'")}"`)]);
  const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got) + ' invece di ' + JSON.stringify(want));
  let seen = 0;
  const there = async (ms = 150) => { await wait(ms); const s = log.slice(seen); seen = log.length; return s; };
  const button = (n) => js(`import('/app.js').then(({ switches }) => { const b = switches()[${n}]; return b && [b.x + b.w / 2, b.y + b.h / 2]; })`);
  const edges = (top, side, bottom) => cdp('Emulation.setSafeAreaInsetsOverride', { insets: { top, topMax: top, left: side, leftMax: side, bottom, bottomMax: bottom, right: side, rightMax: side } });
  const flat = async () => { await edges(0, 59, 21); await size(932, 430); await js(`dispatchEvent(new Event('resize')); 1`); await wait(250); }, stand = async () => { await edges(59, 0, 34); await size(430, 932); await js(`dispatchEvent(new Event('resize')); 1`); await wait(250); };
  const linked = (name) => until(() => js(`import('/app.js').then(({ link, board }) => link.state === 'collegato' && link.name === '${name}' && board.name === '${name}')`));

  same('da solo: niente tasti dei computer', await js(`import('/app.js').then(({ switches }) => switches().length)`), 0);
  await start();
  const cards = [card(prova.env), card(env)];
  check('si presentano l\'uno all\'altro', add(prova.env, cards[1]).includes('Aggiunto Legion (linux)') && add(env, cards[0]).includes('Aggiunto Mac (mac)'));
  other.kill(); await start();
  await prova.restart();
  check('il Mac risponde di nuovo', await linked('Mac'));
  await js(`localStorage.setItem('modo', 'tastiera'); 1`); await cdp('Page.reload'); await until(() => js(`document.getElementById('avvio')?.hidden ?? false`)); await wait(300);
  await linked('Mac'); await flat(); await fresh(); await there();

  await tap(59 + 268, 15); await wait(200);
  if (!(await board('(b) => b.open'))) { await tap(59 + 268, 15); await wait(200); }
  same('due tasti sopra la tastiera, il Mac per primo', await js(`import('/app.js').then(({ switches, board }) => switches().map((b) => [b.pc.nome, b.y + b.h <= board.box.y]))`), [['Mac', true], ['Legion', true]]);
  await shot('0p_tastiera_mac');
  await type('a'); same('scrive sul Mac', [keys(await fresh()), keys(await there())], [[[0, 0, 'a']], []]);
  await tap(...(await button(1)));
  check('passa al Legion', await linked('Legion'));
  await wait(200); await shot('0q_tastiera_legion');
  check('la tastiera cambia: AltGr e super al posto di opt e cmd', await board(`(b) => b.system === 'linux' && !!b.key('altgr') && !b.key('cmd2')`));
  await fresh(); await there();
  await type('b', 'altgr', 'ò', 'alt', 'tab', 'alt', 'è', 'cmd', 'l', 'finestre', 'print');
  same('scrive sul Legion e non sul Mac', [keys(await there()), keys(await fresh())], [[[0, 0, 'b'], [0, 0, '@'], [4, 3, ''], [4, 0, 'è'], [8, 0, 'l'], [8, 0, 'w'], [0, 30, '']], []]);
  await wait(350); await type('cmd', 'cmd', 'x');
  same('due tocchi su super aprono il lanciatore', keys(await there()), [[0, 29, ''], [0, 0, 'x']]);
  for (const [name, set] of [['sdraiata', flat], ['in piedi', stand]]) {
    await set();
    same(`Legion ${name}: tasti al loro posto`, await board(`(b) => {
      const no = [];
      for (const k of b.keys.filter((k) => !k.ghost)) {
        if (b.at({ x: k.bx + k.bw / 2, y: k.by + k.bh / 2 }).id !== k.id) no.push('centro ' + k.id);
        if (k.bx < b.box.x || k.by < b.box.y || k.bx + k.bw > b.box.x + b.box.w || k.by + k.bh > b.box.y + b.box.h || k.by + k.bh > innerHeight) no.push('fuori ' + k.id);
        for (const q of b.keys) if (q.id !== k.id && k.bx < q.bx + q.bw && q.bx < k.bx + k.bw && k.by < q.by + q.bh && q.by < k.by + k.bh) no.push(k.id + ' sopra ' + q.id);
      }
      return no; }`), []);
    same(`Legion ${name}: ci sono tutti i caratteri`, await board(`(b) => { const can = new Set(b.keys.filter((k) => k.c).flatMap((k) => [0, 1, 32].map((a) => b.glyph(k, a)))); b.caps = true; b.keys.filter((k) => k.c).forEach((k) => can.add(b.glyph(k, 0))); b.caps = false;
      return [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789àèéìòùÀÈÌÒÙ\\'"!?.,;:-_+*/=()[]{}<>@#%&$€£§°^~|\`' + String.fromCharCode(92)].filter((c) => !can.has(c)); }`), []);
  }
  await there(); await shot('0r_legion_in_piedi');
  await tap(200, (await board('(b) => b.top')) - 60); const pad = await there();
  await tap(4, (await board('(b) => b.top')) + 20); const strip = await there();
  check('in piedi: il trackpad resta sopra i due tasti', pad.includes('Finger') && !strip.includes('Finger'), strip);
  await cdp('Page.reload'); await until(() => js(`document.getElementById('avvio')?.hidden ?? false`));
  check('ricaricata: resta sul Legion', await linked('Legion'));
  await stand();
  if (!(await board('(b) => b.open'))) { await tap(268, 59 + 15); await wait(200); }
  await tap(...(await button(0))); check('torna al Mac', await linked('Mac')); await wait(150); await shot('0s_mac_in_piedi');

  // il Legion si spegne: lo si sceglie lo stesso, lo cerca, e quando torna si collega da solo
  other.kill(); await wait(300); await tap(...(await button(1))); await wait(500); await shot('0t_cerca_legion');
  check('spento: lo cerca e lo dice', await js(`import('/app.js').then(({ link, board }) => link.state === 'cerco' && board.name === 'Legion')`));
  await fresh(); await type('z'); same('mentre lo cerca non scrive sull\'altro', keys(await fresh()), []);
  await start(); check('riacceso: si ricollega da solo', await linked('Legion'));

  await js(`localStorage.setItem('modo', 'mouse'); 1`); await cdp('Page.reload'); await until(() => js(`document.getElementById('avvio')?.hidden ?? false`)); await linked('Legion'); await stand(); await shot('0u_mouse_computer');
  await tap(...(await button(0))); check('anche dal mouse', await linked('Mac'));
  await tap(80, 59 + 15); await wait(200); await shot('0v_menu_computer');
  await js(`[...document.querySelectorAll('#computer button')].find((b) => b.textContent === 'Legion').click(); 1`);
  check('anche dal menu', await linked('Legion'));
  await js(`document.getElementById('menu').hidden = true; 1`);
  await edges(0, 47, 21); await size(844, 298); await js(`dispatchEvent(new Event('resize')); 1`); await wait(250);
  await js(`import('/app.js').then(({ setMode }) => setMode('tastiera'))`); await wait(200); await shot('0w_safari_computer');
  same('in Safari sdraiato i due tasti vanno nella barra, senza rimpicciolire la tastiera', await js(`import('/app.js').then(({ switches, board }) => [switches().length, switches().every((b) => b.bar), board.d >= 28])`), [2, true, true]);
  // il Mac spento: la pagina, già aperta, comanda ancora il Legion
  prova.stop(); await there(); await wait(300); await type('q');
  same('col Mac spento la pagina comanda ancora il Legion', keys(await there()), [[0, 0, 'q']]);
  check('nessun errore nella pagina', !errors.filter((e) => !/ERR_CONNECTION|WebSocket|Failed to load/.test(e)).length, errors.join('\n'));
});
