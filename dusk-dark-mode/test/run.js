// End-to-end check: loads the unpacked extension in Chromium, opens the
// fixtures and asserts on real computed styles.
//   node test/run.js            (needs Playwright + Chromium)
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const EXT = path.resolve(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'dusk-shots');

function serve(port, cors) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const file = path.join(FIX, path.basename(req.url.split('?')[0]) || 'light.html');
      if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
      const type = file.endsWith('.css') ? 'text/css' : 'text/html';
      res.writeHead(200, { 'content-type': type });
      res.end(fs.readFileSync(file));
    });
    srv.listen(port, '127.0.0.1', () => resolve(srv));
  });
}

const lum = (rgb) => {
  const m = rgb.match(/[\d.]+/g).map(Number);
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const servers = [await serve(8791), await serve(8792)];
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'dusk-')), {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1200, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let failures = 0;
  const check = (name, ok, detail = '') => {
    if (!ok) failures++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  };
  const styles = (page, id, shadow) =>
    page.evaluate(([id, shadow]) => {
      let el = document.getElementById(id);
      if (shadow) el = el.shadowRoot.querySelector(shadow);
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, color: cs.color, border: cs.borderTopColor, fill: cs.fill };
    }, [id, shadow]);

  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.goto('http://127.0.0.1:8791/light.html');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(SHOTS, 'light-dark.png'), fullPage: true });

  const body = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check('page background is dark', lum(body) < 0.05, body);

  const card = await page.evaluate(() => getComputedStyle(document.querySelector('.card')).backgroundColor);
  check('card (hsl(var()) triple) is dark', lum(card) < 0.05, card);

  for (const id of ['cta', 'black']) {
    const s = await styles(page, id);
    const backdrop = id === 'cta' ? await page.evaluate(() => getComputedStyle(document.querySelector('.nav')).backgroundColor) : card;
    check(`black button "${id}" stands out from its backdrop`, ratio(s.bg, backdrop) > 3, `${s.bg} on ${backdrop}`);
    check(`black button "${id}" label is legible`, ratio(s.bg, s.color) > 4.5, `${s.color} on ${s.bg}`);
  }
  let s = await styles(page, 'brand');
  check('brand button keeps its blue', s.bg === 'rgb(37, 99, 235)', s.bg);
  check('brand button label is legible', ratio(s.bg, s.color) > 4, s.color);
  s = await styles(page, 'yellow');
  check('yellow button keeps its yellow', s.bg === 'rgb(255, 212, 0)', s.bg);
  check('yellow button label is legible', ratio(s.bg, s.color) > 4.5, `${s.color} on ${s.bg}`);
  s = await styles(page, 'outline');
  check('outline button border is visible', ratio(s.border, card) > 3, s.border);
  check('outline button label is legible', ratio(s.color, card) > 4.5, s.color);
  s = await styles(page, 'herobtn');
  check('white hero button stays light on the gradient', lum(s.bg) > 0.7, s.bg);
  check('white hero button label is legible', ratio(s.bg, s.color) > 4.5, `${s.color} on ${s.bg}`);
  s = await styles(page, 'alert');
  check('pastel alert becomes a deep blue tint', lum(s.bg) < 0.06 && /rgb\((\d+), (\d+), (\d+)\)/.exec(s.bg).slice(1).map(Number)[2] > /rgb\((\d+)/.exec(s.bg).slice(1).map(Number)[0], s.bg);
  check('alert text is legible', ratio(s.bg, s.color) > 4.5, s.color);
  s = await styles(page, 'tw');
  check('rgb(var()) triple surface is dark', lum(s.bg) < 0.05, s.bg);
  s = await styles(page, 'chip');
  check('dark chip stands out', ratio(s.bg, card) > 3 && ratio(s.bg, s.color) > 4.5, `${s.bg} / ${s.color}`);
  s = await styles(page, 'link');
  check('link is legible and still blue', ratio(s.color, card) > 4.5, s.color);
  s = await styles(page, 'inline');
  check('inline style surface is dark', lum(s.bg) < 0.05 && ratio(s.bg, s.color) > 7, `${s.bg} / ${s.color}`);
  s = await styles(page, 'td');
  check('bgcolor attribute is dark', lum(s.bg) < 0.06, s.bg);
  s = await styles(page, 'td2');
  check('orange bgcolor keeps its hue', s.bg === 'rgb(255, 102, 0)', s.bg);
  s = await styles(page, 'field');
  check('styled input is dark and legible', lum(s.bg) < 0.05 && ratio(s.bg, s.color) > 7, `${s.bg} / ${s.color}`);
  s = await styles(page, 'nativefield');
  check('native input follows dark colour scheme', ratio(s.bg, s.color) > 7 && lum(s.bg) < 0.2, `${s.bg} / ${s.color}`);
  s = await styles(page, 'svgdefault');
  check('default-fill icon is light', lum(s.fill) > 0.5, s.fill);
  s = await styles(page, 'svgfill');
  check('black fill attribute icon is light', lum(s.fill) > 0.5, s.fill);
  s = await styles(page, 'inlinesheet');
  check('inline <style> sheet is handled', lum(s.bg) < 0.05 && ratio(s.bg, s.color) > 7, `${s.bg} / ${s.color}`);
  s = await styles(page, 'cross');
  check('cross-origin stylesheet is handled', lum(s.bg) < 0.05 && ratio(s.bg, s.color) > 7, `${s.bg} / ${s.color}`);
  s = await styles(page, 'mq');
  check('media query rule is handled', lum(s.bg) < 0.05, s.bg);
  s = await styles(page, 'shadowhost', '.box');
  check('shadow DOM adopted stylesheet is handled', lum(s.bg) < 0.05 && ratio(s.bg, s.color) > 7, `${s.bg} / ${s.color}`);
  s = await styles(page, 'shadowhost', '.note');
  check('shadow DOM <style> is handled', lum(s.bg) < 0.1 && ratio(s.bg, s.color) > 4.5, `${s.bg} / ${s.color}`);
  const footer = await page.evaluate(() => getComputedStyle(document.querySelector('footer')).backgroundColor);
  check('dark footer is untouched', footer === 'rgb(17, 24, 39)', footer);

  s = await styles(page, 'order');
  check('equal-specificity rules keep their source order', s.bg === 'rgb(37, 99, 235)' && s.color === 'rgb(255, 255, 255)', `${s.bg} / ${s.color}`);
  s = await styles(page, 'inverse');
  check('a section that redefines a colour variable keeps its own value', s.bg === 'rgb(0, 0, 0)' && s.color === 'rgb(255, 255, 255)', `${s.bg} / ${s.color}`);

  // dynamic content
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = 'late';
    d.style.cssText = 'background:#fff;color:#000;padding:8px';
    d.textContent = 'Added later';
    document.querySelector('main').append(d);
    const st = document.createElement('style');
    st.textContent = '.late2{background:#fafafa;color:#222}';
    document.head.append(st);
    const e = document.createElement('div');
    e.id = 'late2'; e.className = 'late2'; e.textContent = 'Late stylesheet';
    document.querySelector('main').append(e);
  });
  await page.waitForTimeout(300);
  s = await styles(page, 'late');
  check('element added later is dark', lum(s.bg) < 0.05 && ratio(s.bg, s.color) > 7, `${s.bg} / ${s.color}`);
  s = await styles(page, 'late2');
  check('stylesheet added later is handled', lum(s.bg) < 0.05 && ratio(s.bg, s.color) > 7, `${s.bg} / ${s.color}`);

  // already-dark page is left alone
  const dark = await ctx.newPage();
  await dark.goto('http://127.0.0.1:8791/dark.html');
  await dark.waitForTimeout(800);
  await dark.screenshot({ path: path.join(SHOTS, 'dark-untouched.png') });
  const d = await dark.evaluate(() => ({
    bg: getComputedStyle(document.body).backgroundColor,
    btn: getComputedStyle(document.getElementById('btn')).backgroundColor,
    own: document.querySelectorAll('[data-dusk]').length,
  }));
  check('already-dark page is untouched', d.bg === 'rgb(13, 17, 23)' && d.btn === 'rgb(255, 255, 255)' && d.own === 0, JSON.stringify(d));

  // dark design painted on a wrapper over a white <body>
  const wd = await ctx.newPage();
  await wd.goto('http://127.0.0.1:8791/wrapper-dark.html');
  await wd.waitForTimeout(800);
  const wprobe = () => wd.evaluate(() => {
    const g = (id, p) => getComputedStyle(document.getElementById(id))[p];
    return { site: g('site', 'backgroundColor'), panel: g('panel', 'backgroundColor'), line: g('nav', 'borderBottomColor'), hair: g('hair', 'borderTopColor'),
      btn: g('btn', 'backgroundColor'), own: document.querySelectorAll('[data-dusk],[data-dmi],[data-dma],[data-dmf]').length };
  });
  let w = await wprobe();
  const untouched = (v) => v.site === 'rgb(1, 1, 2)' && v.panel === 'rgb(11, 12, 16)' && v.line === 'rgba(255, 255, 255, 0.08)' && v.hair === 'rgb(35, 37, 42)' && v.btn === 'rgb(255, 255, 255)';
  check('dark wrapper over a white body counts as already dark', untouched(w) && w.own === 0, JSON.stringify(w));
  const sw0 = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  await sw0.evaluate(() => chrome.storage.local.set({ sites: { '127.0.0.1': 'on' } }));
  await wd.waitForTimeout(900);
  w = await wprobe();
  check('forcing Dusk on a dark design leaves its colours as designed', untouched(w) && w.own > 0, JSON.stringify(w));
  await sw0.evaluate(() => chrome.storage.local.set({ sites: {} }));
  await wd.waitForTimeout(600);
  await wd.close();

  // a site that switches to its own dark theme after load: Dusk yields, then returns
  const tg = await ctx.newPage();
  await tg.goto('http://127.0.0.1:8791/toggle.html');
  await tg.waitForTimeout(800);
  const probe = () => tg.evaluate(() => ({
    bg: getComputedStyle(document.body).backgroundColor,
    card: getComputedStyle(document.getElementById('card')).backgroundColor,
    btn: getComputedStyle(document.getElementById('btn')).backgroundColor,
    own: document.querySelectorAll('[data-dusk],[data-dmi],[data-dma],[data-dmf]').length,
  }));
  let g = await probe();
  check('light page with a theme switch starts out darkened by Dusk', lum(g.bg) < 0.05 && g.own > 0, JSON.stringify(g));
  check('black button on a raised card is repaired', ratio(g.btn, g.card) > 3, `${g.btn} on ${g.card}`);
  await tg.evaluate(() => document.documentElement.classList.add('dark'));
  await tg.waitForTimeout(3600);
  g = await probe();
  check('Dusk steps back when the site turns dark by itself',
    g.bg === 'rgb(13, 17, 23)' && g.card === 'rgb(22, 27, 34)' && g.btn === 'rgb(255, 255, 255)' && g.own === 0, JSON.stringify(g));
  await tg.evaluate(() => document.documentElement.classList.remove('dark'));
  await tg.waitForTimeout(3600);
  g = await probe();
  check('Dusk returns when the site goes light again', lum(g.bg) < 0.05 && g.own > 0, JSON.stringify(g));
  await tg.close();

  // popup + per-site switch
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const extId = new URL(sw.url()).host;
  await sw.evaluate(() => chrome.storage.local.set({ sites: { '127.0.0.1': 'off' } }));
  await page.waitForTimeout(500);
  const off = await page.evaluate(() => ({
    bg: getComputedStyle(document.body).backgroundColor,
    left: document.querySelectorAll('[data-dusk],[data-dmi],[data-dma],[data-dmf]').length,
    inline: document.getElementById('inline').getAttribute('style'),
  }));
  check('switching the site off restores the original page', off.bg === 'rgb(246, 247, 249)' && off.left === 0 && !off.inline.includes('--d'), JSON.stringify(off));
  await page.screenshot({ path: path.join(SHOTS, 'light-original.png'), fullPage: true });
  await sw.evaluate(() => chrome.storage.local.set({ sites: {}, theme: 'black' }));
  await page.waitForTimeout(800);
  const black = await page.evaluate(() => getComputedStyle(document.querySelector('.nav')).backgroundColor);
  check('"Black" theme applies', black === 'rgb(0, 0, 0)', black);
  await sw.evaluate(() => chrome.storage.local.set({ theme: 'dark' }));

  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 300, height: 380 });
  await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
  await popup.waitForTimeout(400);
  await popup.screenshot({ path: path.join(SHOTS, 'popup.png') });

  await ctx.close();
  servers.forEach((s) => s.close());
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  console.log('Screenshots:', SHOTS);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
