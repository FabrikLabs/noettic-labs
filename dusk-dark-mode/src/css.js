// Dusk CSS rewriter: reads style rules and produces override rules in which
// every colour has been re-derived for its role (surface, text, border).
(() => {
  'use strict';
  const D = globalThis.__dusk;
  const C = D.color;

  const NAMED = new Set(
    ('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown ' +
      'burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
      'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid ' +
      'darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
      'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ' +
      'ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
      'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow ' +
      'lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
      'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine ' +
      'mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise ' +
      'mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab ' +
      'orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru ' +
      'pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
      'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan ' +
      'teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' ')
  );
  const COLOR_FNS = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix']);

  // Each custom property gets one variant per role, because the same
  // variable can be a background in one rule and a text colour in the next.
  const VAR_PREFIX = { bg: '--dk-bg-', fg: '--dk-fg-', icon: '--dk-fg-', border: '--dk-bd-' };
  const VARIANT_ROLES = ['bg', 'fg', 'border'];
  const isOwnProp = (p) => p.startsWith('--dk-') || p.startsWith('--dmi-') || p.startsWith('--dma-') || p.startsWith('--dmf-');

  const PROP_ROLE = {
    color: 'fg',
    '-webkit-text-fill-color': 'fg',
    'caret-color': 'fg',
    'text-decoration-color': 'fg',
    'text-emphasis-color': 'fg',
    '-webkit-text-stroke-color': 'fg',
    fill: 'icon',
    stroke: 'icon',
    'background-color': 'bg',
    'background-image': 'bg',
    'box-shadow': 'bg',
    '-webkit-box-shadow': 'bg',
    'text-shadow': 'bg',
    'border-color': 'border',
    'border-top-color': 'border',
    'border-right-color': 'border',
    'border-bottom-color': 'border',
    'border-left-color': 'border',
    'border-block-color': 'border',
    'border-inline-color': 'border',
    'border-block-start-color': 'border',
    'border-block-end-color': 'border',
    'border-inline-start-color': 'border',
    'border-inline-end-color': 'border',
    'outline-color': 'border',
    'column-rule-color': 'border',
  };

  // Shorthands are split into their colour longhands so an override never
  // resets the non-colour parts (images, widths, styles) of a later rule.
  const SIDES = ['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color'];
  const SHORTHANDS = {
    background: { role: 'bg', longhands: ['background-color', 'background-image'] },
    border: { role: 'border', longhands: SIDES },
    'border-top': { role: 'border', longhands: ['border-top-color'] },
    'border-right': { role: 'border', longhands: ['border-right-color'] },
    'border-bottom': { role: 'border', longhands: ['border-bottom-color'] },
    'border-left': { role: 'border', longhands: ['border-left-color'] },
    'border-block': { role: 'border', longhands: ['border-block-start-color', 'border-block-end-color'] },
    'border-inline': { role: 'border', longhands: ['border-inline-start-color', 'border-inline-end-color'] },
    'border-block-start': { role: 'border', longhands: ['border-block-start-color'] },
    'border-block-end': { role: 'border', longhands: ['border-block-end-color'] },
    'border-inline-start': { role: 'border', longhands: ['border-inline-start-color'] },
    'border-inline-end': { role: 'border', longhands: ['border-inline-end-color'] },
    outline: { role: 'border', longhands: ['outline-color'] },
    'column-rule': { role: 'border', longhands: ['column-rule-color'] },
    'text-decoration': { role: 'fg', longhands: ['text-decoration-color'] },
    '-webkit-text-stroke': { role: 'fg', longhands: ['-webkit-text-stroke-color'] },
  };

  let valueCache = new Map();
  function resetCaches() {
    valueCache = new Map();
  }

  // ---------- value scanner ----------

  const isIdentStart = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '-';
  const isIdentChar = (c) => isIdentStart(c) || (c >= '0' && c <= '9');
  const isDigit = (c) => c >= '0' && c <= '9';

  function skipString(s, i) {
    const q = s[i];
    let j = i + 1;
    while (j < s.length && s[j] !== q) j += s[j] === '\\' ? 2 : 1;
    return Math.min(j + 1, s.length);
  }

  // `i` points at "("; returns the index just past the matching ")".
  function matchParen(s, i) {
    let depth = 0;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (c === '"' || c === "'") { j = skipString(s, j) - 1; continue; }
      if (c === '(') depth++;
      else if (c === ')' && --depth === 0) return j + 1;
    }
    return s.length;
  }

  function splitTopComma(s) {
    let depth = 0;
    for (let j = 0; j < s.length; j++) {
      const c = s[j];
      if (c === '"' || c === "'") { j = skipString(s, j) - 1; continue; }
      if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (c === ',' && depth === 0) return [s.slice(0, j), s.slice(j + 1)];
    }
    return [s, null];
  }

  function absolutizeUrl(inner, base) {
    let u = inner.trim();
    if ((u[0] === '"' || u[0] === "'") && u[u.length - 1] === u[0]) u = u.slice(1, -1);
    if (!u || u[0] === '#' || /^(data:|blob:|[a-z][a-z0-9+.-]*:\/\/)/i.test(u) || !base) return `url(${inner})`;
    try {
      return `url("${new URL(u, base).href.replace(/"/g, '%22')}")`;
    } catch {
      return `url(${inner})`;
    }
  }

  // Rewrites every colour and var() reference in a CSS value for `role`.
  // Returns the new value, or null when nothing needed to change.
  function transformValue(value, role, base) {
    const r = rewrite(value, role, base);
    return r.changed ? r.out : null;
  }

  // Full result: `out` (urls made absolute, colours converted), `changed`
  // (a colour or var() was rewritten) and `saw` (the value holds a colour,
  // even one that needed no change).
  function rewrite(value, role, base) {
    const key = role + '\n' + (value.includes('url(') ? base : '') + '\n' + value;
    let hit = valueCache.get(key);
    if (hit !== undefined) return hit;
    hit = scan(value, role, base);
    if (valueCache.size > 50000) valueCache.clear();
    valueCache.set(key, hit);
    return hit;
  }

  function scan(value, role, base) {
    const n = value.length;
    let out = '';
    let changed = false;
    let saw = false;
    let i = 0;
    const colour = (tok) => {
      if (!C.parse(tok)) return tok;
      saw = true;
      const conv = C.convert(tok, role);
      if (conv) { changed = true; return conv; }
      return tok;
    };
    while (i < n) {
      const ch = value[i];
      if (ch === '"' || ch === "'") {
        const j = skipString(value, i);
        out += value.slice(i, j);
        i = j;
        continue;
      }
      if (ch === '#') {
        let j = i + 1;
        while (j < n && isIdentChar(value[j])) j++;
        const tok = value.slice(i, j);
        out += /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(tok) ? colour(tok) : tok;
        i = j;
        continue;
      }
      if (isDigit(ch) || (ch === '.' && isDigit(value[i + 1] || ''))) {
        let j = i + 1;
        while (j < n && (isIdentChar(value[j]) || value[j] === '.' || value[j] === '%')) j++;
        out += value.slice(i, j);
        i = j;
        continue;
      }
      if (isIdentStart(ch) && !(ch === '-' && isDigit(value[i + 1] || ''))) {
        let j = i + 1;
        while (j < n && isIdentChar(value[j])) j++;
        const word = value.slice(i, j);
        const lower = word.toLowerCase();
        if (value[j] === '(') {
          const end = matchParen(value, j);
          const inner = value.slice(j + 1, end - 1);
          if (lower === 'url') {
            out += absolutizeUrl(inner, base);
          } else if (lower === 'light-dark') {
            out += value.slice(i, end); // the page already supplies its own dark value
          } else if (lower === 'var') {
            const [rawName, fallback] = splitTopComma(inner);
            const name = rawName.trim();
            if (name.startsWith('--') && !isOwnProp(name)) {
              let fb = '';
              if (fallback != null) fb = ',' + rewrite(fallback, role, base).out;
              out += `var(${VAR_PREFIX[role]}${name.slice(2)},var(${name}${fb}))`;
              changed = true;
              saw = true;
            } else out += value.slice(i, end);
          } else if (COLOR_FNS.has(lower) && !inner.includes('var(')) {
            out += colour(value.slice(i, end));
          } else {
            const r = rewrite(inner, role, base);
            out += word + '(' + r.out + ')';
            if (r.changed) changed = true;
            if (r.saw) saw = true;
          }
          i = end;
          continue;
        }
        out += NAMED.has(lower) ? colour(lower) : word;
        i = j;
        continue;
      }
      out += ch;
      i++;
    }
    return { out, changed, saw };
  }

  // ---------- custom properties ----------

  // Design systems often store bare channels ("222 47% 11%" or "15, 23, 42")
  // and wrap them at the point of use: hsl(var(--x)) / rgb(var(--x)).
  const HSL_TRIPLE = /^\s*(-?\d*\.?\d+)(deg)?(\s*,\s*|\s+)(\d*\.?\d+)%(\s*,\s*|\s+)(\d*\.?\d+)%\s*$/;
  const RGB_TRIPLE = /^\s*(\d{1,3})(\s*,\s*|\s+)(\d{1,3})(\s*,\s*|\s+)(\d{1,3})\s*$/;

  function transformTriple(value, role) {
    let m = HSL_TRIPLE.exec(value);
    if (m) {
      const rgb = C.hslToRgb(+m[1], +m[4] / 100, +m[6] / 100);
      const o = C.apply(role, [rgb[0], rgb[1], rgb[2], 1]);
      if (o[0] === rgb[0] && o[1] === rgb[1] && o[2] === rgb[2]) return null;
      const [h, s, l] = C.rgbToHsl(o[0], o[1], o[2]);
      const r1 = (v) => Math.round(v * 10) / 10;
      return `${r1(h)}${m[2] || ''}${m[3]}${r1(s * 100)}%${m[5]}${r1(l * 100)}%`;
    }
    m = RGB_TRIPLE.exec(value);
    if (m && +m[1] <= 255 && +m[3] <= 255 && +m[5] <= 255) {
      const o = C.apply(role, [+m[1], +m[3], +m[5], 1]);
      if (o[0] === +m[1] && o[1] === +m[3] && o[2] === +m[5]) return null;
      return `${o[0]}${m[2]}${o[1]}${m[4]}${o[2]}`;
    }
    return undefined; // not a triple
  }

  // [[name, value, changed], …] role variants for one custom property.
  // A colour that needs no change still gets its variants: otherwise a
  // section that redefines a variable (say, to black) would inherit the
  // converted value of the same variable from an ancestor.
  function variantsFor(name, value, base) {
    const out = [];
    for (const role of VARIANT_ROLES) {
      const t = transformTriple(value, role);
      if (t !== undefined) { out.push([VAR_PREFIX[role] + name.slice(2), t ?? value, t != null]); continue; }
      const r = rewrite(value, role, base);
      if (r.saw) out.push([VAR_PREFIX[role] + name.slice(2), r.out, r.changed]);
    }
    return out;
  }

  // ---------- declarations ----------

  // Splits "a: b; c: d !important;" respecting strings and brackets.
  function splitDeclarations(text) {
    const out = [];
    let depth = 0, start = 0;
    const push = (end) => {
      const chunk = text.slice(start, end);
      const colon = chunk.indexOf(':');
      if (colon > 0) {
        const prop = chunk.slice(0, colon).trim();
        let value = chunk.slice(colon + 1).trim();
        let important = false;
        const m = /\s*!\s*important\s*$/i.exec(value);
        if (m) { important = true; value = value.slice(0, m.index); }
        if (prop && value) out.push({ prop: prop.startsWith('--') ? prop : prop.toLowerCase(), value, important });
      }
    };
    for (let j = 0; j < text.length; j++) {
      const c = text[j];
      if (c === '"' || c === "'") { j = skipString(text, j) - 1; continue; }
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth--;
      else if (c === ';' && depth === 0) { push(j); start = j + 1; }
    }
    push(text.length);
    return out;
  }

  const HINT = /color|background|border|fill|stroke|shadow|outline|column-rule|text-decoration|--/;

  // Colour declarations of a CSSStyleDeclaration as
  // [prop, value, important, changed]. Unchanged ones are included so a
  // stylesheet override can mirror the source order exactly: two rules of
  // equal specificity must keep resolving the way the author wrote them.
  function transformStyle(style, base) {
    const text = style.cssText;
    const res = [];
    if (!text || !HINT.test(text)) return res;
    for (const d of splitDeclarations(text)) {
      if (d.prop.startsWith('--')) {
        if (isOwnProp(d.prop)) continue;
        for (const [n, v, changed] of variantsFor(d.prop, d.value, base)) res.push([n, v, d.important, changed]);
        continue;
      }
      const sh = SHORTHANDS[d.prop];
      if (sh) {
        if (d.value.includes('var(')) {
          const r = rewrite(d.value, sh.role, base);
          res.push([d.prop, r.out, d.important, r.changed]);
          continue;
        }
        for (const lh of sh.longhands) {
          const lv = style.getPropertyValue(lh);
          if (!lv) continue;
          const r = rewrite(lv, PROP_ROLE[lh], base);
          res.push([lh, r.out, d.important, r.changed]);
        }
        continue;
      }
      const role = PROP_ROLE[d.prop];
      if (!role) continue;
      const r = rewrite(d.value, role, base);
      res.push([d.prop, r.out, d.important, r.changed]);
    }
    return res;
  }

  let changeCount = 0;

  function styleToCss(style, base) {
    let out = '';
    for (const [p, v, imp, changed] of transformStyle(style, base)) {
      if (changed) changeCount++;
      out += `${p}:${v}${imp ? ' !important' : ''};`;
    }
    return out;
  }

  // ---------- rules ----------

  function prelude(rule) {
    switch (rule.constructor.name) {
      case 'CSSMediaRule': return '@media ' + rule.conditionText;
      case 'CSSSupportsRule': return '@supports ' + rule.conditionText;
      case 'CSSContainerRule': return '@container ' + rule.conditionText;
      case 'CSSLayerBlockRule': return '@layer ' + rule.name;
      case 'CSSStartingStyleRule': return '@starting-style';
      default: {
        const t = rule.cssText;
        return t.slice(0, t.indexOf('{'));
      }
    }
  }

  function wrapImport(rule) {
    return (css) => {
      if (!css) return '';
      if (rule.layerName != null) css = `@layer ${rule.layerName}{${css}}`;
      if (rule.supportsText) css = `@supports (${rule.supportsText}){${css}}`;
      const media = rule.media && rule.media.mediaText;
      if (media && media !== 'all') css = `@media ${media}{${css}}`;
      return css;
    };
  }

  // Builds override CSS for a rule list. Anything that needs the network
  // (unreadable @imports) is pushed to `jobs` as a Promise<string>.
  function rulesToCss(rules, base, jobs, depth = 0) {
    let out = '';
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      const type = rule.type;
      if (type === 1 || (type === 0 && 'selectorText' in rule)) {
        const decls = styleToCss(rule.style, base);
        const nested = rule.cssRules && rule.cssRules.length ? rulesToCss(rule.cssRules, base, jobs, depth) : '';
        if (decls || nested) out += `${rule.selectorText}{${decls}${nested}}`;
      } else if (type === 3) {
        if (depth > 4) continue;
        const wrap = wrapImport(rule);
        let href = rule.href;
        try { href = new URL(rule.href, base).href; } catch { /* keep as is */ }
        try {
          const sub = rule.styleSheet;
          if (sub) out += wrap(rulesToCss(sub.cssRules, sub.href || href, jobs, depth + 1));
        } catch {
          jobs.push(fetchSheetCss(href, depth + 1).then(wrap));
        }
      } else if (type === 7) {
        const before = changeCount;
        let body = '';
        for (const kf of rule.cssRules) body += `${kf.keyText}{${kf.style.cssText}${styleToCss(kf.style, base)}}`;
        if (changeCount > before) out += `@keyframes ${CSS.escape(rule.name)}{${body}}`;
      } else if (type === 5 || type === 6) {
        // @font-face, @page: nothing to recolour
      } else if (rule.cssRules) {
        const inner = rulesToCss(rule.cssRules, base, jobs, depth);
        if (inner) out += `${prelude(rule)}{${inner}}`;
      } else if (rule.style && rule.constructor.name === 'CSSNestedDeclarations') {
        out += styleToCss(rule.style, base);
      }
    }
    return out;
  }

  // ---------- stylesheets the page cannot read ----------

  const fetchCache = new Map();

  function fetchText(url) {
    let p = fetchCache.get(url);
    if (!p) {
      p = new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage({ type: 'dusk:fetch', url }, (res) => {
            void chrome.runtime.lastError;
            resolve(res && res.ok ? res.text : '');
          });
        } catch {
          resolve('');
        }
      });
      fetchCache.set(url, p);
    }
    return p;
  }

  const IMPORT_RE = /@import\s+(?:url\(\s*)?(["']?)([^"')\s;]+)\1\s*\)?\s*([^;]*);/gi;

  async function fetchSheetCss(url, depth = 0) {
    if (depth > 4) return '';
    const text = await fetchText(url);
    if (!text) return '';
    const jobs = [];
    const head = text.replace(/\/\*[\s\S]*?\*\//g, '');
    let m;
    IMPORT_RE.lastIndex = 0;
    while ((m = IMPORT_RE.exec(head))) {
      let child;
      try { child = new URL(m[2], url).href; } catch { continue; }
      let tail = m[3].trim();
      let layer = null;
      tail = tail.replace(/\blayer(?:\(([^)]*)\))?/i, (_, name) => { layer = name || ''; return ''; });
      tail = tail.replace(/\bsupports\([^)]*\)/i, '').trim();
      jobs.push(
        fetchSheetCss(child, depth + 1).then((css) => {
          if (!css) return '';
          if (layer != null) css = `@layer ${layer}{${css}}`;
          if (tail) css = `@media ${tail}{${css}}`;
          return css;
        })
      );
    }
    let own = '';
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(head.replace(IMPORT_RE, ''));
      own = rulesToCss(sheet.cssRules, url, jobs, depth);
    } catch {
      own = '';
    }
    const parts = await Promise.all(jobs);
    return parts.join('') + own;
  }

  D.css = {
    transformValue,
    transformStyle,
    changeCount: () => changeCount,
    splitDeclarations,
    variantsFor,
    rulesToCss,
    fetchSheetCss,
    resetCaches,
    isOwnProp,
    PROP_ROLE,
    SHORTHANDS,
  };
})();
