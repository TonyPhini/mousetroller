#!/usr/bin/env node
// Gli otto controller: ogni tasto provato arriva giusto e si lascia, le levette, il telefono in piedi.
import { prova, wait } from './banco.mjs';

prova(process.env.MT_PORTA ?? '47833', async ({ size, touch, shot, fresh, tap, mode, check, errors }) => {
  let s;
  const tests = { ps1: [[300, 301, 'buttons: 1,'], [-300, 170, 'buttons: 2048'], [-342, 40, 'lt: 255']], ps2: [[374, 200, 'buttons: 2,'], [62, 170, 'buttons: 128'], [342, 40, 'rt: 255'], [34, 392, 'buttons: 1024']],
    xbox360: [[312, 269, 'buttons: 1,'], [-145, 275, 'buttons: 2048']], nes: [[338, 262, 'buttons: 2,'], [62, 290, 'buttons: 128']], snes: [[285, 174, 'buttons: 8,'], [290, 40, 'buttons: 32']],
    n64: [[325, 145, 'ry: -32767'], [222, 310, 'buttons: 1,'], [-214, 40, 'lt: 255']], gamecube: [[298, 230, 'buttons: 1,'], [222, 296, 'buttons: 4,'], [186, 40, 'buttons: 32']], switchpro: [[366, 210, 'buttons: 2,'], [120, 150, 'buttons: 128']] };
  for (const [m, list] of Object.entries(tests)) {
    await mode(m);
    await fresh();
    const no = [];
    for (const [x, y, want] of list) {
      await tap(466 + x, y);
      s = await fresh();
      if (!s.includes(want) || !s.trimEnd().endsWith('Pad(Pad { buttons: 0, lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0 })')) no.push(`${want} → ${s}`);
    }
    check(m, !no.length, no.join('\n'));
    if (m === 'ps2') {
      await touch('touchStart', [[90, 340], [466 + 318, 256]]);
      for (let i = 1; i <= 4; i++) await touch('touchMove', [[90, 340 - 20 * i], [466 + 318, 256]]);
      await shot('2_ps2_premuto');
      s = await fresh();
      check('levetta avanti e ✕ insieme', /buttons: 1, lx: 0, ly: -32767/.test(s), s);
      await touch('touchEnd', []);
    }
    await shot('2_' + m);
  }
  await size(430, 932);
  await wait(200);
  await fresh();
  await tap(430 - 269, 466 + 312 - 102);   // in piedi il controller si gira: x schermo = 430 − y, y schermo = 466 + x. Tasto Y dello Switch: (312, 156)… qui si prova la A
  await tap(430 - 210, 466 + 366);
  s = await fresh();
  check('telefono in piedi, controller girato', s.includes('buttons: 2,'), s);
  await shot('3_controller_in_piedi');

  check('nessun errore nella pagina', !errors.length, errors.join('\n'));
});
