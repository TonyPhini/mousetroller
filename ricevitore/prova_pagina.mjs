#!/usr/bin/env node
// Trackpad, menu, telecomando, https e giroscopio. Il resto è in prova_controller.mjs e prova_tastiera.mjs: `prove.sh` le lancia insieme.
import { prova, until, wait } from './banco.mjs';

prova(process.env.MT_PORTA ?? '47831', async ({ home, cdp, js, size, touch, shot, fresh, tap, mode, check, errors, log, rewind }) => {
  let s, from = 0;
  check('scrive le richieste', log().includes('  GET /app.js'));
  await shot('0a_vetro');
  await size(430, 932); await wait(300); await shot('0c_vetro_in_piedi'); await size(932, 430); await wait(300); await fresh();

  await touch('touchStart', [[300, 150]]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [[300 + 20 * i, 150]]);
  await touch('touchEnd', []);
  s = await fresh();
  check('un dito si muove', (s.match(/Finger/g) ?? []).length >= 5 && s.trimEnd().endsWith('fingers: [] }'), s);
  await touch('touchStart', [[300, 150], [400, 150], [500, 150]]);
  await shot('0_trackpad');
  await touch('touchEnd', []);
  check('tre dita insieme', /Finger.*Finger.*Finger/.test(await fresh()));
  await tap(200, 410);
  s = await fresh();
  check('vetro fino in fondo, niente tasti', /Finger \{ id: \d+, x: \d+, y: \d+ \}/.test(s) && !/buttons: [1-7],/.test(s), s);
  await wait(400); await fresh();
  await tap(400, 200); await touch('touchStart', [[400, 200]]); await wait(900);
  await shot('0b_cerca');
  await touch('touchEnd', []);
  s = await fresh();
  check('doppio tocco e dito fermo = Force Touch', s.includes('buttons: 8,') && s.trimEnd().endsWith('buttons: 0, fingers: [] }'), s);
  await wait(400); await fresh();
  const press = (type, f) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 500 + 10 * f, y: 250, id: 0, force: f }] });
  await press('touchStart', 0.3); await press('touchMove', 0.5); await press('touchMove', 0.9); await wait(60); await press('touchEnd');
  s = await fresh();
  check('premere forte = Force Touch', s.includes('buttons: 8,'), s);

  await tap(80, 15); await wait(200);
  await shot('1_menu');
  check('menu', !(await js(`document.getElementById('menu').hidden`)) && await js(`document.querySelectorAll('.figurina').length`) === 12);

  await size(430, 932);
  await mode('telecomando');
  await fresh();
  await tap(215 - 62, 618); await tap(215 + 104, 780); await tap(215, 100);
  s = await fresh();
  check('telecomando: clic, volume, su', s.includes('buttons: 1, keys: 0') && s.includes('keys: 256') && s.includes('keys: 1,'), s);
  await touch('touchStart', [[215, 360]]);
  for (let i = 1; i <= 4; i++) await touch('touchMove', [[215 + 10 * i, 360]]);
  await shot('4_telecomando');
  await touch('touchEnd', []);
  s = await fresh();
  check('zona che punta, col dito', (s.match(/dx: (\d+)/g) ?? []).reduce((n, d) => n + +d.slice(4), 0) === 104, s);
  await tap(215, 516); await wait(200);
  check('giroscopio: spiega che serve https', !(await js(`document.getElementById('messaggio').hidden`)));
  await shot('5_https');

  rewind(); from = log().length;
  await js(`document.querySelector('#m-tasti .b').click()`);
  check('si collega anche in https', await until(() => log().slice(from).includes('telefono collegato')), log().slice(from));
  check('in https la chiave non resta nell\'indirizzo', (await js('location.href')) === home.replace('http:', 'https:').replace(/#.*/, ''), await js('location.href'));
  await js(`localStorage.setItem('notte', '1')`);
  await cdp('Browser.grantPermissions', { permissions: ['sensors'] });
  await cdp('Page.reload'); await wait(1800);
  await tap(215, 400); await wait(300);
  await touch('touchStart', [[215, 400]]);
  await fresh();
  await js(`for (let i = 0; i < 10; i++) dispatchEvent(Object.assign(new Event('devicemotion'), { accelerationIncludingGravity: { x: 0, y: 0, z: ${process.platform === 'darwin' ? -9.8 : 9.8} }, rotationRate: { alpha: 0, beta: 0, gamma: -60 }, interval: 16 }))`);
  s = await fresh();
  const dx = (s.match(/dx: (-?\d+)/g) ?? []).map((d) => +d.slice(4));
  check('giroscopio: girando a destra il puntatore va a destra', dx.some((v) => v > 0) && !dx.some((v) => v < 0), s);
  await shot('6_notte_giroscopio');
  await touch('touchEnd', []);
  check('nessun errore nella pagina', !errors.length, errors.join('\n'));
  await cdp('Page.navigate', { url: 'about:blank' });
  check('chiudendo la pagina si scollega', await until(() => log().trimEnd().endsWith('telefono scollegato'), 2000), log().slice(-300));
  // la pagina https ricorda una chiave vecchia: deve andare a prendere quella giusta dalla pagina http
  const plain = home.replace('http:', 'https:').replace(/#.*/, '');
  await cdp('Page.navigate', { url: plain });
  await wait(1500);
  await js(`localStorage.setItem('chiave', '${'A'.repeat(43)}'); sessionStorage.clear(); 1`);
  rewind(); from = log().length;
  await cdp('Page.reload');
  check('https con chiave vecchia: la riprende', await until(() => log().slice(from).includes('telefono collegato'), 12000), log().slice(from));
  check('…e poi la toglie dall\'indirizzo', (await js('location.href')) === plain, await js('location.href'));
  await cdp('Page.navigate', { url: home.replace(/#.*/, '#' + 'A'.repeat(43)) });
  check('chiave sbagliata: lo dice', await until(() => js(`!document.getElementById('messaggio').hidden && document.getElementById('m-titolo').textContent === 'Chiave cambiata'`), 8000));
  check('nessun errore nemmeno dopo', !errors.length, errors.join('\n'));
});
