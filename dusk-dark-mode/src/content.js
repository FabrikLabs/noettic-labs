// Dusk page engine.
//
// 1. Reads the page: is it already dark? what is its background?
// 2. Rewrites every stylesheet, inline style and legacy colour attribute into
//    overrides, placed right after their source so the cascade is unchanged.
// 3. Audits the result element by element against the original design and
//    repairs anything that lost its meaning: buttons that melted into the
//    background, text that lost contrast, surfaces that were missed.
(() => {
  'use strict';
  const D = globalThis.__dusk;
  if (!D || !D.color || !D.css || D.started) return;
  D.started = true;
  if (!(document.documentElement instanceof HTMLElement)) return;
  const contentType = document.contentType || '';
  if (/^(image|video|audio)\//.test(contentType) || contentType === 'application/pdf') return;

  const C = D.color;
  const X = D.css;
  const HTML_NS = 'http://www.w3.org/1999/xhtml';
  const OWN = 'data-dusk';
  const DEFAULTS = { enabled: true, sites: {}, theme: 'dark', knownDark: {} };

  let settings = { ...DEFAULTS };
  let active = false;
  let status = 'off'; // off | pending | on | already-dark
  let evalGen = 0;
  let themeVersion = 0;
  let pending = 0; // stylesheets still being fetched
  let initialDone = false;
  let fallbackEl = null;
  let pollTimer = 0;
  let auditTimer = 0;
  let lastAuditAt = 0;
  let lastAuditCost = 0;
  let shadowDirty = false;

  const roots = new Map(); // Document | ShadowRoot -> state
  const ownStyles = new Set();
  let inlineSeen = new WeakMap();
  let attrSeen = new WeakMap();

  const isTop = (() => { try { return window.top === window; } catch { return false; } })();
  const host = (() => {
    if (!isTop) {
      const ao = location.ancestorOrigins;
      if (ao && ao.length) { try { return new URL(ao[ao.length - 1]).hostname; } catch { /* fall through */ } }
    }
    return location.hostname || location.protocol;
  })();

  const isOwn = (n) => n.nodeType === 1 && n.hasAttribute(OWN);

  // ---------- own style elements ----------

  function makeStyle(kind, css, ns) {
    const el = document.createElementNS(ns || HTML_NS, 'style');
    el.setAttribute(OWN, kind);
    el.textContent = css;
    ownStyles.add(el);
    return el;
  }

  function dropStyle(el) {
    if (!el) return;
    ownStyles.delete(el);
    el.remove();
  }

  const SIDES = [['bt', 'top'], ['br', 'right'], ['bb', 'bottom'], ['bl', 'left']];
  const INLINE_PROPS = [...Object.keys(X.PROP_ROLE), ...Object.keys(X.SHORTHANDS)];
  const ATTR_PROPS = ['background-color', 'color', 'fill', 'stroke'];

  function staticCss(forDocument) {
    const base = C.baseCss();
    const text = C.textCss();
    let css = '';
    if (forDocument) {
      css +=
        `:root{color-scheme:dark !important}` +
        `:where(html){color:${text};fill:${text}}` +
        `html[data-dusk-canvas]{background-color:${base} !important}`;
    }
    for (const p of ATTR_PROPS) css += `:where([data-dma~="${p}"]){${p}:var(--dma-${p})}`;
    for (const p of INLINE_PROPS) css += `[data-dmi~="${p}"]{${p}:var(--dmi-${p}) !important}`;
    css +=
      `[data-dmf~="bg"]{background-color:var(--dmf-bg) !important}` +
      `[data-dmf~="color"]{color:var(--dmf-color) !important}` +
      SIDES.map(([t, name]) => `[data-dmf~="${t}"]{border-${name}-color:var(--dmf-${t}) !important}`).join('') +
      `[data-dmf~="btn"]:hover{filter:brightness(.92)}`;
    return css;
  }

  // A flat dark placeholder shown from the first frame until the real
  // overrides are ready, so the page never flashes white.
  function showFallback() {
    if (fallbackEl) return;
    const base = C.baseCss();
    fallbackEl = makeStyle(
      'fallback',
      `:root{color-scheme:dark !important}` +
        `html,body,body :not(img,picture,video,canvas,svg,svg *,iframe,object,embed){` +
        `background-color:${base} !important;border-color:rgb(60,62,66) !important;color:${C.textCss()} !important}`
    );
    (document.head || document.documentElement).append(fallbackEl);
  }

  function removeFallback() {
    dropStyle(fallbackEl);
    fallbackEl = null;
  }

  function setOwnDisabled(flag) {
    for (const el of ownStyles) if (el.isConnected) el.disabled = flag;
    for (const st of roots.values()) if (st.adoptedOverride) st.adoptedOverride.disabled = flag;
  }

  // Runs `fn` with CSS transitions frozen, so computed styles read inside it
  // are final values, not the first frame of a fade.
  function noTransition(fn) {
    const el = document.createElementNS(HTML_NS, 'style');
    el.setAttribute(OWN, 'freeze');
    el.textContent = '*,*::before,*::after{transition:none !important}';
    document.documentElement.append(el);
    try {
      return fn();
    } finally {
      void getComputedStyle(document.documentElement).color;
      el.remove();
      flushObservers();
    }
  }

  function flushObservers() {
    for (const st of roots.values()) if (st.observer) st.observer.takeRecords();
  }

  // ---------- reading the page ----------

  function parseBg(cs) {
    return C.parse(cs.backgroundColor) || [0, 0, 0, 0];
  }

  const lumOf = (c) => C.luminance(c[0], c[1], c[2]);
  let themeWrappers = []; // large containers that carry the page's theme

  // The colour under everything: <body>, <html>, or the browser canvas.
  function canvasColor() {
    const html = document.documentElement;
    for (const el of [document.body, html]) {
      if (!el) continue;
      const c = parseBg(getComputedStyle(el));
      if (c[3] > 0.5) return c;
    }
    // Nothing paints a background. Light default text means the page opted
    // into a dark colour scheme.
    const text = C.parse(getComputedStyle(html).color);
    return text && lumOf(text) > 0.6 ? [18, 18, 18, 1] : [255, 255, 255, 1];
  }

  // Is the page dark as designed? Many sites leave <body> white and paint
  // the real design on a full-page wrapper or on stacked sections, so this
  // builds a top-to-bottom profile of what is actually painted across the
  // page width and measures how much of the page's length is dark.
  function isPageDark() {
    const body = document.body;
    if (!body) return false;
    const vw = innerWidth || 1;
    const docH = Math.max(document.documentElement.scrollHeight, innerHeight, 1);
    const n = Math.max(1, Math.min(400, Math.ceil(docH / 40)));
    const step = docH / n;
    const strip = new Array(n).fill(lumOf(canvasColor())); // -1 = unknown (photo)
    const wrappers = [];
    let budget = 800;

    const visit = (el, depth) => {
      for (const child of el.children) {
        if (--budget < 0) return;
        if (SKIP_TAGS.has(child.tagName.toUpperCase()) || isOwn(child)) continue;
        const r = child.getBoundingClientRect();
        if (r.width < vw * 0.6 || r.height < 40) continue;
        const cs = getComputedStyle(child);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed' || +cs.opacity < 0.5) continue;
        let paint;
        if (cs.backgroundImage !== 'none') {
          const g = gradientAverage(cs.backgroundImage);
          paint = g ? lumOf(g) : -1;
        } else {
          const bg = parseBg(cs);
          if (bg[3] >= 0.6) paint = lumOf(bg);
        }
        if (paint !== undefined) {
          const top = r.top + scrollY;
          const from = Math.max(0, Math.floor(top / step));
          const to = Math.min(n, Math.ceil((top + r.height) / step));
          for (let i = from; i < to; i++) strip[i] = paint;
        }
        if (r.height >= docH * 0.5 && wrappers.length < 8) wrappers.push(child);
        if (depth < 6) visit(child, depth + 1);
      }
    };
    visit(body, 0);
    themeWrappers = wrappers;

    let known = 0, dark = 0;
    for (const v of strip) {
      if (v < 0) continue;
      known++;
      if (v < 0.2) dark++;
    }
    return known > 0 && dark / known >= 0.65;
  }

  // ---------- stylesheet overrides ----------

  function signature(sheet, owner) {
    let n = -1;
    try { n = sheet.cssRules.length; } catch { /* unreadable */ }
    return [
      sheet.href || '',
      n,
      owner.localName === 'style' ? owner.textContent.length : 0,
      sheet.media.mediaText,
      sheet.disabled ? 1 : 0,
      themeVersion,
    ].join('|');
  }

  function setOverride(rec, owner, css, media) {
    if (!css) {
      dropStyle(rec.el);
      rec.el = null;
      return;
    }
    if (!rec.el) rec.el = makeStyle('override', '', owner.namespaceURI);
    if (rec.el.textContent !== css) rec.el.textContent = css;
    if (media && media !== 'all') rec.el.setAttribute('media', media);
    else rec.el.removeAttribute('media');
    if (owner.parentNode && rec.el.previousSibling !== owner) owner.after(rec.el);
  }

  function trackJobs(jobs, onDone) {
    if (!jobs.length) return;
    pending++;
    Promise.all(jobs).then(
      (parts) => { pending--; onDone(parts.join('')); settleInitial(); },
      () => { pending--; settleInitial(); }
    );
  }

  function generate(rec, sheet, owner) {
    const jobs = [];
    const base = sheet.href || owner.baseURI || document.baseURI;
    const media = sheet.media.mediaText;
    let css = '';
    const before = X.changeCount();
    try {
      css = X.rulesToCss(sheet.cssRules, base, jobs);
    } catch {
      if (sheet.href) jobs.push(X.fetchSheetCss(sheet.href));
    }
    if (X.changeCount() === before) css = ''; // nothing to recolour: leave the sheet alone
    setOverride(rec, owner, css, media);
    const ver = ++rec.ver;
    trackJobs(jobs, (extra) => {
      if (!active || rec.ver !== ver || !owner.isConnected) return;
      setOverride(rec, owner, extra + css, media);
      afterStyleChange();
    });
  }

  function syncRoot(st) {
    const node = st.node;
    let changed = false;

    if (!st.staticEl || !st.staticEl.isConnected) {
      if (!st.staticEl) st.staticEl = makeStyle('static', staticCss(node === document));
      const parent = node === document ? document.head || document.documentElement : node;
      parent.prepend(st.staticEl);
    }

    const seen = new Set();
    for (const sheet of node.styleSheets) {
      const owner = sheet.ownerNode;
      if (!owner || owner.nodeType !== 1 || isOwn(owner)) continue;
      seen.add(owner);
      let rec = st.sources.get(owner);
      if (!rec) { rec = { el: null, sig: '', ver: 0 }; st.sources.set(owner, rec); }
      if (sheet.disabled) {
        if (rec.el) { setOverride(rec, owner, ''); rec.sig = ''; changed = true; }
        continue;
      }
      const sig = signature(sheet, owner);
      if (sig === rec.sig) {
        if (rec.el && (!rec.el.isConnected || rec.el.previousSibling !== owner) && owner.parentNode) owner.after(rec.el);
        continue;
      }
      rec.sig = sig;
      generate(rec, sheet, owner);
      changed = true;
    }
    for (const [owner, rec] of st.sources) {
      if (seen.has(owner)) continue;
      dropStyle(rec.el);
      st.sources.delete(owner);
      changed = true;
    }

    changed = syncAdopted(st) || changed;
    return changed;
  }

  // Constructable stylesheets (design systems, web components).
  function syncAdopted(st) {
    let adopted;
    try { adopted = st.node.adoptedStyleSheets; } catch { return false; }
    if (!adopted) return false;
    const sources = adopted.filter((s) => s !== st.adoptedOverride);
    if (!sources.length) {
      if (st.adoptedOverride && adopted.length) { try { st.node.adoptedStyleSheets = []; } catch { /* ignore */ } }
      st.adoptedSig = '';
      return false;
    }
    const sig = sources.map((s) => { try { return s.cssRules.length; } catch { return -1; } }).join(',') + '|' + themeVersion;
    const inPlace = adopted[adopted.length - 1] === st.adoptedOverride;
    if (sig === st.adoptedSig && inPlace) return false;
    try {
      if (sig !== st.adoptedSig) {
        const jobs = [];
        let css = '';
        const before = X.changeCount();
        for (const s of sources) { try { css += X.rulesToCss(s.cssRules, document.baseURI, jobs); } catch { /* skip */ } }
        if (X.changeCount() === before) css = '';
        if (!st.adoptedOverride) st.adoptedOverride = new CSSStyleSheet();
        st.adoptedOverride.replaceSync(css);
        st.adoptedSig = sig;
      }
      if (!inPlace) st.node.adoptedStyleSheets = [...sources, st.adoptedOverride];
    } catch { /* adoption refused: leave the root as it is */ }
    return true;
  }

  // ---------- inline styles and legacy colour attributes ----------

  const INLINE_HINT = /color|background|border|fill|stroke|shadow|outline|--/i;

  function stripOwnProps(style, prefixes) {
    for (let i = style.length - 1; i >= 0; i--) {
      const name = style[i];
      if (name.startsWith('--') && prefixes.some((p) => name.startsWith(p))) style.removeProperty(name);
    }
  }

  function processInline(el) {
    const style = el.style;
    if (!style) return;
    const attr = el.getAttribute('style');
    if (inlineSeen.get(el) === attr) return;
    const had = el.hasAttribute('data-dmi') || (attr != null && attr.includes('--dk-'));
    if (had) stripOwnProps(style, ['--dmi-', '--dk-']);
    const tokens = [];
    if (attr && INLINE_HINT.test(attr)) {
      for (const [prop, value, , changed] of X.transformStyle(style, document.baseURI)) {
        if (prop.startsWith('--')) style.setProperty(prop, value);
        else if (changed) { style.setProperty('--dmi-' + prop, value); tokens.push(prop); }
      }
    }
    if (tokens.length) el.setAttribute('data-dmi', tokens.join(' '));
    else if (el.hasAttribute('data-dmi')) el.removeAttribute('data-dmi');
    inlineSeen.set(el, el.getAttribute('style'));
  }

  const legacyColor = (v) => (v && /^[0-9a-f]{6}$/i.test(v.trim()) ? '#' + v.trim() : v);
  const ATTR_SELECTOR = '[bgcolor],font[color],body[text],svg [fill],svg [stroke],svg[fill],svg[stroke]';
  const svgIsIcon = new WeakMap();

  // Only small SVGs are treated as icons; illustrations keep their colours.
  function isIconSvg(svg) {
    let v = svgIsIcon.get(svg);
    if (v === undefined) {
      const r = svg.getBoundingClientRect();
      v = r.width <= 64 && r.height <= 64;
      svgIsIcon.set(svg, v);
    }
    return v;
  }

  function processAttrs(el) {
    const style = el.style;
    if (!style) return;
    const svg = el instanceof SVGElement ? el.ownerSVGElement || el : null;
    const key = (el.getAttribute('bgcolor') || '') + '|' + (el.getAttribute('color') || '') + '|' +
      (el.getAttribute('text') || '') + '|' + (el.getAttribute('fill') || '') + '|' + (el.getAttribute('stroke') || '');
    if (attrSeen.get(el) === key) return;
    attrSeen.set(el, key);
    const tokens = [];
    const set = (name, raw, role) => {
      const v = raw ? X.transformValue(raw, role, '') : null;
      if (v) { style.setProperty('--dma-' + name, v); tokens.push(name); }
      else if (style.getPropertyValue('--dma-' + name)) style.removeProperty('--dma-' + name);
    };
    if (svg) {
      const icon = isIconSvg(svg);
      set('fill', icon ? el.getAttribute('fill') : null, 'icon');
      set('stroke', icon ? el.getAttribute('stroke') : null, 'icon');
    } else {
      set('background-color', legacyColor(el.getAttribute('bgcolor')), 'bg');
      set('color', legacyColor(el.getAttribute(el.localName === 'body' ? 'text' : 'color')), 'fg');
    }
    if (tokens.length) el.setAttribute('data-dma', tokens.join(' '));
    else if (el.hasAttribute('data-dma')) el.removeAttribute('data-dma');
    inlineSeen.set(el, el.getAttribute('style'));
  }

  function scanSubtree(node) {
    if (node.nodeType === 1) {
      if (node.hasAttribute('style')) processInline(node);
      if (node.matches(ATTR_SELECTOR)) processAttrs(node);
    }
    if (!node.querySelectorAll) return;
    for (const el of node.querySelectorAll('[style]')) processInline(el);
    const withAttrs = node.querySelectorAll(ATTR_SELECTOR);
    // Measure every SVG before writing anything, to avoid layout thrash.
    for (const el of withAttrs) if (el instanceof SVGElement) isIconSvg(el.ownerSVGElement || el);
    for (const el of withAttrs) processAttrs(el);
  }

  // ---------- roots (document + open shadow roots) ----------

  function addRoot(node) {
    if (roots.has(node)) return;
    const st = { node, sources: new Map(), staticEl: null, adoptedOverride: null, adoptedSig: '', observer: null };
    roots.set(node, st);
    syncRoot(st);
    scanSubtree(node === document ? document.documentElement : node);
    st.observer = new MutationObserver((records) => onMutations(st, records));
    st.observer.observe(node, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'bgcolor', 'color', 'text', 'fill', 'stroke', 'href', 'media', 'rel', 'disabled'],
    });
  }

  function removeRoot(node) {
    const st = roots.get(node);
    if (!st) return;
    st.observer && st.observer.disconnect();
    dropStyle(st.staticEl);
    for (const rec of st.sources.values()) dropStyle(rec.el);
    if (st.adoptedOverride) {
      try { node.adoptedStyleSheets = node.adoptedStyleSheets.filter((s) => s !== st.adoptedOverride); } catch { /* ignore */ }
    }
    roots.delete(node);
  }

  function scanShadow(node) {
    shadowDirty = false;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
    let el = walker.currentNode.nodeType === 1 ? walker.currentNode : walker.nextNode();
    while (el) {
      const sr = el.shadowRoot;
      if (sr && !roots.has(sr)) { addRoot(sr); scanShadow(sr); }
      el = walker.nextNode();
    }
  }

  function onMutations(st, records) {
    if (!active) return;
    let needSync = false, needAudit = false;
    for (const r of records) {
      const t = r.target;
      if (r.type === 'attributes') {
        if (isOwn(t)) continue;
        const a = r.attributeName;
        if (a === 'style') { processInline(t); needAudit = true; }
        else if (a === 'class') needAudit = true;
        else if (t.localName === 'link' || t.localName === 'style') needSync = true;
        else if (t.matches(ATTR_SELECTOR) || t.hasAttribute('data-dma')) { processAttrs(t); needAudit = true; }
      } else {
        if (t.nodeType === 1 && t.localName === 'style' && !isOwn(t)) needSync = true;
        for (const n of r.addedNodes) {
          if (n.nodeType !== 1 || isOwn(n)) continue;
          needSync = true;
          needAudit = true;
          shadowDirty = true;
          scanSubtree(n);
        }
        for (const n of r.removedNodes) {
          if (n.nodeType === 1 && !isOwn(n) && (n.localName === 'link' || n.localName === 'style')) needSync = true;
        }
      }
    }
    if (needSync && syncRoot(st)) afterStyleChange();
    else if (needAudit) scheduleAudit();
    st.observer.takeRecords();
  }

  function updateCanvasFlag() {
    const html = document.documentElement;
    html.removeAttribute('data-dusk-canvas');
    const clear = (el) => !el || (parseBg(getComputedStyle(el))[3] < 0.02 && getComputedStyle(el).backgroundImage === 'none');
    if (clear(html) && clear(document.body)) html.setAttribute('data-dusk-canvas', '');
    flushObservers();
  }

  function afterStyleChange() {
    updateCanvasFlag();
    scheduleAudit();
    if (initialDone) scheduleRecheck(); // the site's stylesheets changed: is it dark by itself now?
  }

  // ---------- the audit: compare with the original design, repair ----------

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IMG', 'PICTURE', 'VIDEO', 'CANVAS',
    'IFRAME', 'OBJECT', 'EMBED', 'HEAD', 'BR', 'HR', 'LINK', 'META', 'AUDIO', 'SOURCE', 'TRACK', 'WBR']);
  const BUTTON_SELECTOR = 'button,[role="button"],input[type="submit"],input[type="button"],input[type="reset"],' +
    'a[class*="btn" i],a[class*="button" i],a[class*="cta" i]';
  const FORM_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON']);
  const MAX_AUDIT_ELEMENTS = 6000;

  function collectElements() {
    const out = [];
    if (!document.body) return out;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (el) => (SKIP_TAGS.has(el.tagName.toUpperCase()) || isOwn(el) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    out.push(document.body);
    let el;
    while ((el = walker.nextNode()) && out.length < MAX_AUDIT_ELEMENTS) out.push(el);
    return out;
  }

  function hasOwnText(el) {
    if (FORM_TAGS.has(el.tagName)) return true;
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 && /\S/.test(n.data)) return true;
    }
    return false;
  }

  // Reads colours and resolves what is actually painted behind an element.
  // One reader per page state (dark / original): computed styles are live.
  function makeReader(canvas) {
    const snaps = new Map();
    const effs = new Map();
    function snap(el) {
      let s = snaps.get(el);
      if (!s) {
        const cs = getComputedStyle(el);
        const image = cs.backgroundImage;
        s = {
          bg: parseBg(cs),
          img: image !== 'none',
          gradient: image !== 'none' ? gradientAverage(image) : null,
          color: C.parse(cs.color) || [0, 0, 0, 1],
          clip: cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text',
          border: cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0 ? C.parse(cs.borderTopColor) : null,
          sides: null,
        };
        // Visible borders drawn in a dark neutral: candidates for the outline check.
        if (cs.borderStyle !== 'none') {
          for (const [token, name] of SIDES) {
            if (cs.getPropertyValue(`border-${name}-style`) === 'none' || !(parseFloat(cs.getPropertyValue(`border-${name}-width`)) > 0)) continue;
            const c = C.parse(cs.getPropertyValue(`border-${name}-color`));
            if (!c || c[3] < 0.3 || C.vividness(c[0], c[1], c[2]) > 0.3 || C.rgbToHsl(c[0], c[1], c[2])[2] > 0.5) continue;
            (s.sides || (s.sides = [])).push([token, c]);
          }
        }
        snaps.set(el, s);
      }
      return s;
    }
    // Opaque colour behind (and including) `el`, or null when an image or
    // gradient makes it unknowable.
    function eff(el) {
      const chain = [];
      let cur = el;
      let base;
      for (;;) {
        if (!cur || cur.nodeType !== 1) { base = canvas; break; }
        if (effs.has(cur)) { base = effs.get(cur); break; }
        chain.push(cur);
        cur = cur.parentElement || (cur.parentNode && cur.parentNode.host) || null;
      }
      for (let i = chain.length - 1; i >= 0; i--) {
        const s = snap(chain[i]);
        if (s.img) base = s.gradient;
        else if (s.bg[3] >= 0.98) base = [s.bg[0], s.bg[1], s.bg[2]];
        else if (s.bg[3] > 0.02 && base) base = C.composite(s.bg, base);
        effs.set(chain[i], base);
      }
      return effs.get(el);
    }
    return { snap, eff };
  }

  // A gradient with no image behind it is close enough to the mean of its
  // colour stops to judge contrast against. Photos stay unknown.
  function gradientAverage(image) {
    if (image.includes('url(') || !image.includes('gradient')) return null;
    const stops = image.match(/rgba?\([^)]+\)/g);
    if (!stops) return null;
    let r = 0, g = 0, b = 0, n = 0;
    for (const stop of stops) {
      const c = C.parse(stop);
      if (!c || c[3] < 0.9) return null;
      r += c[0]; g += c[1]; b += c[2]; n++;
    }
    return n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : null;
  }

  function setFix(el, token, value) {
    const cur = el.getAttribute('data-dmf');
    const tokens = cur ? cur.split(' ') : [];
    if (!tokens.includes(token)) tokens.push(token);
    el.setAttribute('data-dmf', tokens.join(' '));
    if (value) el.style.setProperty('--dmf-' + token, value);
    inlineSeen.set(el, el.getAttribute('style'));
  }

  function clearFixes() {
    for (const el of document.querySelectorAll('[data-dmf]')) {
      el.removeAttribute('data-dmf');
      stripOwnProps(el.style, ['--dmf-']);
      inlineSeen.set(el, el.getAttribute('style'));
    }
  }

  const isLightNeutral = (c) => C.rgbToHsl(c[0], c[1], c[2])[2] >= 0.6 && C.vividness(c[0], c[1], c[2]) < 0.4;
  const rgbCss = (c) => C.format(c[0], c[1], c[2], 1);

  function auditRound() {
    const dark = makeReader(C.baseColor());
    const surfaces = [], blends = [], texts = [], outlines = [];
    // How well a border shows against what lies on either side of it.
    const borderShows = (c, inside, outside) => Math.max(inside ? C.contrast(c, inside) : 0, outside ? C.contrast(c, outside) : 0);

    for (const el of collectElements()) {
      const s = dark.snap(el);
      const fixed = el.hasAttribute('data-dmf');
      const opaque = s.bg[3] >= 0.6 && !s.img;

      if (opaque && !fixed) {
        if (isLightNeutral(s.bg)) {
          surfaces.push({ el, s }); // a surface the stylesheet pass could not reach
          continue;
        }
        const backdrop = el.parentElement ? dark.eff(el.parentElement) : null;
        if (backdrop && el !== document.body) {
          const own = C.composite(s.bg, backdrop);
          const outlined = s.border && s.border[3] > 0.3 && C.contrast(s.border, backdrop) >= 1.6;
          const button = el.matches(BUTTON_SELECTOR);
          const now = C.contrast(own, backdrop);
          // Buttons must clearly read as buttons, so they get a stricter bar.
          if (!outlined && now < (button ? 1.6 : 1.2)) blends.push({ el, s, backdrop, button, now });
          else if (C.vividness(backdrop[0], backdrop[1], backdrop[2]) >= 0.4 || C.luminance(backdrop[0], backdrop[1], backdrop[2]) > 0.1) {
            // Sits on a coloured or mid-tone surface that Dusk probably left alone.
            blends.push({ el, s, backdrop, button: el.matches(BUTTON_SELECTOR), onKept: true });
          }
        }
      }
      if (s.sides && !fixed) {
        const inside = dark.eff(el);
        const outside = el.parentElement ? dark.eff(el.parentElement) : null;
        if (inside || outside) {
          const weak = s.sides.filter(([, c]) => borderShows(c, inside, outside) < 1.35);
          if (weak.length) outlines.push({ el, weak });
        }
      }
      if (!s.clip && s.color[3] > 0.1 && hasOwnText(el)) {
        const bg = dark.eff(el);
        if (bg) {
          const ratio = C.contrast(C.composite(s.color, bg), bg);
          if (ratio < 3) texts.push({ el, s, bg, ratio });
        }
      }
    }
    if (!surfaces.length && !blends.length && !texts.length && !outlines.length) return 0;

    // What did the designer intend? Read the same elements with every Dusk
    // style switched off.
    if (blends.length || texts.length || outlines.length) {
      setOwnDisabled(true);
      const orig = makeReader([255, 255, 255]);
      for (const o of outlines) {
        const os = orig.snap(o.el);
        const inside = orig.eff(o.el);
        const outside = o.el.parentElement ? orig.eff(o.el.parentElement) : null;
        // Keep only the sides that were a clear line in the original design.
        o.strong = o.weak.filter(([token]) => {
          const was = os.sides && os.sides.find(([t]) => t === token);
          return was && borderShows(was[1], inside, outside) >= 2.5;
        });
      }
      for (const b of blends) {
        const os = orig.snap(b.el);
        b.oBg = os.bg;
        b.oColor = os.color;
        b.oImg = os.img;
        b.oBackdrop = b.el.parentElement ? orig.eff(b.el.parentElement) : null;
        if (!b.button) b.rect = b.el.getBoundingClientRect();
      }
      for (const t of texts) {
        t.oColor = orig.snap(t.el).color;
        t.oBg = orig.eff(t.el);
      }
      setOwnDisabled(false);
    }

    let fixes = 0;

    for (const { el, s } of surfaces) {
      const o = C.apply('bg', s.bg);
      setFix(el, 'bg', C.format(o[0], o[1], o[2], o[3]));
      fixes++;
    }

    // Components that stood out in the original and no longer do: the black
    // button on a white page, the white button on a dark hero, tooltips, chips.
    for (const b of blends) {
      if (!b.oBackdrop || b.oImg || b.oBg[3] < 0.6) continue;
      const oOwn = C.composite(b.oBg, b.oBackdrop);
      const wasDistinct = C.contrast(oOwn, b.oBackdrop);
      if (b.onKept) {
        // The surface underneath is unchanged, so the component designed for
        // it should be unchanged too (a white button on a brand-colour hero).
        const same = Math.max(...b.oBackdrop.map((v, i) => Math.abs(v - b.backdrop[i]))) <= 14;
        const small = b.button || (b.rect.width > 0 && b.rect.width <= 640 && b.rect.height <= 220);
        const changed = Math.max(...oOwn.map((v, i) => Math.abs(v - b.s.bg[i]))) > 14;
        if (!same || !small || !changed || wasDistinct < 2) continue;
        setFix(b.el, 'bg', rgbCss(oOwn));
        setFix(b.el, 'color', rgbCss(C.composite(b.oColor, oOwn)));
        if (b.button) setFix(b.el, 'btn', '');
        fixes++;
        continue;
      }
      if (b.button) {
        if (wasDistinct < 1.5 || wasDistinct < b.now * 1.4) continue;
      } else {
        const small = b.rect.width > 0 && b.rect.width <= 640 && b.rect.height <= 220;
        if (wasDistinct < 2 || !small) continue;
      }
      const inverse = C.apply('fg', [oOwn[0], oOwn[1], oOwn[2], 1]);
      const options = [oOwn, [inverse[0], inverse[1], inverse[2]]];
      options.sort((p, q) => C.contrast(q, b.backdrop) - C.contrast(p, b.backdrop));
      const bg = options[0];
      if (C.contrast(bg, b.backdrop) < 1.5) continue;
      setFix(b.el, 'bg', rgbCss(bg));
      if (b.button) setFix(b.el, 'btn', '');
      const oText = C.composite(b.oColor, bg);
      let text = oText;
      if (C.contrast(text, bg) < 4.5) {
        const flipped = C.apply(C.luminance(bg[0], bg[1], bg[2]) > 0.3 ? 'bg' : 'fg', [oText[0], oText[1], oText[2], 1]);
        text = [flipped[0], flipped[1], flipped[2]];
        if (C.contrast(text, bg) < 4.5) text = C.ensureContrast(oText, bg, 7);
      }
      setFix(b.el, 'color', rgbCss(text));
      fixes++;
    }
    // Dark borders that were clear outlines on a light surface (an outline
    // button, a ruled table). Dark hairlines on dark surfaces never get here.
    for (const o of outlines) {
      for (const [token, c] of o.strong) {
        const n = C.outline(c[0], c[1], c[2]);
        setFix(o.el, token, C.format(n[0], n[1], n[2], c[3]));
        fixes++;
      }
    }
    if (fixes) return fixes; // re-read text against the repaired surfaces

    for (const t of texts) {
      if (!t.oBg) continue;
      const oRatio = C.contrast(C.composite(t.oColor, t.oBg), t.oBg);
      if (oRatio < 3 || oRatio < t.ratio + 0.8) continue; // it was never legible, or we did not make it worse
      const original = C.composite(t.oColor, t.bg);
      if (C.contrast(original, t.bg) >= 4.5) {
        setFix(t.el, 'color', rgbCss(original));
      } else {
        const current = C.composite(t.s.color, t.bg);
        setFix(t.el, 'color', rgbCss(C.ensureContrast(current, t.bg, Math.min(Math.max(oRatio, 4.5), 7))));
      }
      fixes++;
    }
    return fixes;
  }

  function audit() {
    if (!active || !document.body) return;
    const t0 = performance.now();
    noTransition(() => {
      clearFixes();
      for (let round = 0; round < 4; round++) if (!auditRound()) break;
    });
    lastAuditAt = performance.now();
    lastAuditCost = lastAuditAt - t0;
  }

  function scheduleAudit() {
    if (!active || !initialDone || auditTimer || !isTopLevelDocumentReady()) return;
    // Back off on heavy, constantly changing pages.
    const gap = Math.max(1200, lastAuditCost * 25);
    const wait = Math.max(250, gap - (performance.now() - lastAuditAt));
    auditTimer = setTimeout(() => {
      const run = () => { auditTimer = 0; audit(); };
      if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 800 });
      else run();
    }, wait);
  }
  const isTopLevelDocumentReady = () => !!document.body;

  // ---------- lifecycle ----------

  function settleInitial() {
    if (!active || initialDone || pending > 0) return;
    finishInitial();
  }

  function finishInitial() {
    if (!active || initialDone) return;
    initialDone = true;
    noTransition(() => {
      removeFallback();
      updateCanvasFlag();
    });
    audit();
  }

  function start() {
    if (active) return;
    active = true;
    initialDone = false;
    status = 'on';
    C.setTheme(settings.theme);
    X.resetCaches();
    themeVersion++;
    noTransition(() => {
      addRoot(document);
      scanShadow(document.documentElement);
    });
    if (pending === 0) finishInitial();
    else setTimeout(finishInitial, 3000);
    document.addEventListener('load', onResourceLoad, true);
    window.addEventListener('load', onWindowLoad);
    pollTimer = setInterval(poll, 1200);
  }

  function stop() {
    if (!active) return;
    active = false;
    clearInterval(pollTimer);
    clearTimeout(auditTimer);
    auditTimer = 0;
    document.removeEventListener('load', onResourceLoad, true);
    window.removeEventListener('load', onWindowLoad);
    const nodes = [...roots.keys()];
    for (const node of nodes) {
      for (const el of node.querySelectorAll('[data-dmi],[data-dma],[data-dmf],[style*="--dk-"]')) {
        el.removeAttribute('data-dmi');
        el.removeAttribute('data-dma');
        el.removeAttribute('data-dmf');
        if (el.style) stripOwnProps(el.style, ['--dmi-', '--dma-', '--dmf-', '--dk-']);
      }
      removeRoot(node);
    }
    document.documentElement.removeAttribute('data-dusk-canvas');
    for (const el of [...ownStyles]) dropStyle(el);
    fallbackEl = null;
    inlineSeen = new WeakMap();
    attrSeen = new WeakMap();
    status = 'off';
  }

  function onResourceLoad(e) {
    const t = e.target;
    if (t && t.nodeType === 1 && t.localName === 'link' && !isOwn(t)) {
      const st = roots.get(t.getRootNode());
      if (st && syncRoot(st)) afterStyleChange();
    }
  }

  function onWindowLoad() {
    poll();
    scheduleAudit();
  }

  function poll() {
    if (!active || document.hidden) return;
    let changed = false;
    for (const [node, st] of roots) {
      if (node !== document && !node.isConnected) { removeRoot(node); continue; }
      changed = syncRoot(st) || changed;
    }
    if (shadowDirty) scanShadow(document.documentElement);
    if (changed) afterStyleChange();
  }

  // ---------- deciding what to do on this page ----------

  function desiredMode() {
    if (!settings.enabled) return 'off';
    const m = settings.sites && settings.sites[host];
    return m === 'on' || m === 'off' ? m : 'auto';
  }

  function whenReady(cb) {
    const afterDom = () => {
      const links = [...document.querySelectorAll('link[rel~="stylesheet" i]')].filter(
        (l) => !l.sheet && !l.disabled && l.href && (!l.media || matchMedia(l.media).matches)
      );
      if (!links.length) return cb();
      let left = links.length, done = false;
      const finish = () => { if (!done) { done = true; cb(); } };
      const one = () => { if (--left <= 0) finish(); };
      for (const l of links) {
        l.addEventListener('load', one, { once: true });
        l.addEventListener('error', one, { once: true });
      }
      setTimeout(finish, 1500);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', afterDom, { once: true });
    else afterDom();
  }

  function rememberDark(isDark) {
    const known = { ...(settings.knownDark || {}) };
    if (!!known[host] === isDark) return;
    if (isDark) {
      if (Object.keys(known).length > 500) for (const k of Object.keys(known)) delete known[k];
      known[host] = 1;
    } else delete known[host];
    settings.knownDark = known;
    try { chrome.storage.local.set({ knownDark: known }); } catch { /* extension reloaded */ }
  }

  function evaluate() {
    const gen = ++evalGen;
    const mode = desiredMode();
    C.setTheme(settings.theme);

    if (mode !== 'auto') watchTheme(false);
    if (mode === 'off') {
      stop();
      removeFallback();
      status = 'off';
      return;
    }
    if (active && C.themeName() !== activeTheme) restart();

    if (mode === 'on') {
      if (active) return;
      showFallback();
      status = 'pending';
      whenReady(() => { if (gen === evalGen) begin(); });
      return;
    }

    // auto: leave pages alone that are already dark by design
    if (!active && !(settings.knownDark && settings.knownDark[host])) showFallback();
    if (!active) status = 'pending';
    whenReady(() => {
      if (gen !== evalGen) return;
      decide();
      watchTheme(true);
    });
  }

  // Looks at the page as its designer left it (every Dusk style switched
  // off) and steps in or steps back accordingly.
  function decide() {
    if (!document.body) return;
    let dark = false;
    noTransition(() => {
      setOwnDisabled(true);
      dark = isPageDark();
      setOwnDisabled(false);
    });
    if (isTop) rememberDark(dark);
    if (dark) {
      if (active) noTransition(stop);
      removeFallback();
      status = 'already-dark';
    } else begin();
  }

  // A page can change theme after it has loaded: its own dark-mode switch,
  // a theme that follows the system, a stylesheet swapped in by script.
  // In Auto mode Dusk keeps watching and yields as soon as the site is dark
  // by itself (and returns if the site goes light again).
  let themeObserver = null;
  let recheckTimer = 0;
  let lastRecheckAt = 0;
  const schemeQuery = matchMedia('(prefers-color-scheme: dark)');
  const OWN_ROOT_ATTRS = new Set(['data-dusk-canvas', 'data-dmi', 'data-dma', 'data-dmf']);

  function scheduleRecheck() {
    if (recheckTimer || desiredMode() !== 'auto' || status === 'pending') return;
    const wait = Math.max(200, 3000 - (performance.now() - lastRecheckAt));
    recheckTimer = setTimeout(() => {
      recheckTimer = 0;
      lastRecheckAt = performance.now();
      if (desiredMode() === 'auto' && status !== 'pending') { decide(); watchTheme(true); }
    }, wait);
  }

  function watchTheme(on) {
    if (themeObserver) { themeObserver.disconnect(); themeObserver = null; }
    schemeQuery.removeEventListener('change', scheduleRecheck);
    clearTimeout(recheckTimer);
    recheckTimer = 0;
    if (!on) return;
    themeObserver = new MutationObserver((records) => {
      if (records.some((r) => !OWN_ROOT_ATTRS.has(r.attributeName))) scheduleRecheck();
    });
    // Theme switches live on <html> or <body>: a class, data-theme, a style.
    themeObserver.observe(document.documentElement, { attributes: true });
    if (document.body) themeObserver.observe(document.body, { attributes: true });
    for (const el of themeWrappers) if (el.isConnected) themeObserver.observe(el, { attributes: true });
    schemeQuery.addEventListener('change', scheduleRecheck);
  }

  let activeTheme = 'dark';
  function begin() {
    if (active) return;
    activeTheme = C.themeName();
    start();
  }

  function restart() {
    noTransition(() => {
      stop();
      activeTheme = C.themeName();
      start();
    });
  }

  // ---------- wiring ----------

  try {
    chrome.storage.local.get(DEFAULTS, (s) => {
      if (chrome.runtime.lastError || !s) return;
      settings = s;
      evaluate();
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let relevant = false;
      for (const key of ['enabled', 'sites', 'theme']) {
        if (!changes[key]) continue;
        const before = key === 'sites' ? (settings.sites || {})[host] : settings[key];
        settings[key] = changes[key].newValue ?? DEFAULTS[key];
        const after = key === 'sites' ? (settings.sites || {})[host] : settings[key];
        if (before !== after) relevant = true;
      }
      if (changes.knownDark) settings.knownDark = changes.knownDark.newValue || {};
      if (relevant) evaluate();
    });

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || !isTop) return;
      if (msg.type === 'dusk:status') {
        sendResponse({ host, status, mode: desiredMode(), enabled: settings.enabled, theme: settings.theme });
      } else if (msg.type === 'dusk:toggle') {
        const sites = { ...(settings.sites || {}) };
        sites[host] = active ? 'off' : 'on';
        chrome.storage.local.set({ sites, enabled: active ? settings.enabled : true });
        sendResponse({ ok: true });
      }
    });
  } catch { /* extension context gone */ }

  // Exposed for the test harness only (isolated world, not the page).
  D.debug = { status: () => status, audit, isPageDark };
})();
