// Banco di prova: la pagina vera in Chrome (senza finestra) con dita finte, contro `mousetroller --finto`. Figure in ../prove/. Serve Node 22+.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 50) { if (await f()) return true; await wait(50); } return false; };

/** `port`: una porta diversa per ogni prova, così girano insieme e non toccano il mousetroller acceso. */
export async function prova(port, run) {
  const here = dirname(fileURLToPath(import.meta.url)), tmp = mkdtempSync(join(tmpdir(), 'mt-')), out = join(here, '../prove');
  mkdirSync(out, { recursive: true });
  const CHROME = process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
  // MT_BIN=target/debug/mousetroller mentre si lavora: si compila in un secondo
  prova.env = { ...process.env, XDG_CONFIG_HOME: tmp, MT_PORTA: port, MT_NOME: 'Mac', MT_SISTEMA: 'mac', ...prova.extra };
  let rx, log = '', bad = 0, mark = 0, ws;
  const start = () => { rx = spawn(join(here, process.env.MT_BIN ?? 'target/release/mousetroller'), ['--finto'], { env: prova.env }); for (const o of [rx.stdout, rx.stderr]) o.on('data', (d) => { log += d; prova.heard?.(String(d)); }); };
  prova.stop = () => rx.kill();
  prova.restart = async () => { rx.kill(); await wait(100); const n = log.length; start(); await until(() => log.slice(n).includes('acceso')); };
  start();
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(tmp, 'chrome')}`, '--no-first-run', '--ignore-certificate-errors', 'about:blank'], { stdio: 'ignore' });
  const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok ' : 'NO '} ${name} ${ok ? '' : extra}`); if (!ok) bad++; };
  // prima di tutto la sintassi: un solo errore e la pagina resta bianca
  for (const f of ['app.js', 'blu.js', 'cifra.js', 'modelli.js', 'tastiera.js']) {
    try { execFileSync(process.execPath, ['--check', join(here, 'pagina', f)], { stdio: 'pipe' }); } catch (e) { check('sintassi di ' + f, false, e.stderr.toString()); }
  }
  try {
    await until(() => log.includes('acceso'));
    const home = log.match(/http:\/\/\S+/)[0];   // l'indirizzo di rete: su 127.0.0.1 il browser concede tutto come in https
    let dev;
    await until(() => { try { dev = readFileSync(join(tmp, 'chrome/DevToolsActivePort'), 'utf8').split('\n')[0]; return true; } catch { return false; } });
    const page = (await (await fetch(`http://127.0.0.1:${dev}/json`)).json()).find((t) => t.type === 'page');
    const calls = new Map(), errors = [];
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    let id = 0;
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) { calls.get(m.id)(m); calls.delete(m.id); }
      if (m.method === 'Runtime.bindingCalled') prova.called?.(m.params.payload);
      if (m.method) prova.event?.(m);
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
    };
    const cdp = async (method, params = {}) => { const n = ++id, p = new Promise((r) => calls.set(n, r)); ws.send(JSON.stringify({ id: n, method, params })); const m = await p; if (m.error) throw new Error(method + ': ' + m.error.message); return m.result; };
    const js = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result.value;
    const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    const touch = (type, pts) => cdp('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id], i) => ({ x, y, id: id ?? i })) });
    const shot = async (n) => writeFileSync(join(out, n + '.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'));
    const fresh = async (ms = 120) => { await wait(ms); const s = log.slice(mark); mark = log.length; return s; };
    const tap = async (x, y) => { await touch('touchStart', [[x, y]]); await wait(50); await touch('touchEnd', []); await wait(30); };
    const mode = async (m) => { await js(`localStorage.setItem('modo', '${m}')`); await cdp('Page.reload'); await until(() => js(`document.getElementById('avvio')?.hidden ?? false`)); await wait(300); };
    const btn = (sel) => js(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);

    for (const d of ['Page', 'Runtime', 'Log']) await cdp(d + '.enable');
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await size(932, 430);
    await cdp('Page.navigate', { url: home });
    check('si collega', await until(() => log.includes('telefono collegato')), log);
    await until(() => js(`document.getElementById('avvio').hidden`));
    await wait(300);
    await fresh();
    await run({ home, cdp, js, size, touch, shot, fresh, tap, mode, btn, check, errors, log: () => log, rewind: () => { mark = log.length; } });
  } catch (e) { console.error(e); bad++; } finally { ws?.close(); chrome.kill(); rx.kill(); }
  const drops = (log.match(/telefono scollegato/g) ?? []).length;
  if (bad && drops) console.log(`(il collegamento è caduto ${drops} volte durante la prova)`);
  console.log(bad ? `${bad} prove fallite` : 'tutte superate');
  process.exit(bad ? 1 : 0);
}
