// Dusk colour engine: parsing, and the three role-aware transforms
// (surface, text, border) that turn a light palette into a dark one
// without losing its hue relationships.
(() => {
  'use strict';
  const D = (globalThis.__dusk = globalThis.__dusk || {});

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  // `base` is the lightness a pure white surface lands on.
  const THEMES = {
    soft: { base: 0.135 },
    dark: { base: 0.085 },
    black: { base: 0.0 },
  };
  let theme = THEMES.dark;
  let themeName = 'dark';
  let cache = new Map();

  function setTheme(name) {
    themeName = THEMES[name] ? name : 'dark';
    theme = THEMES[themeName];
    cache = new Map();
  }

  // ---------- conversions ----------

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    if (d === 0) return [0, 0, l];
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return [h * 60, s, l];
  }

  function hslToRgb(h, s, l) {
    h = (((h % 360) + 360) % 360) / 360;
    if (s === 0) {
      const v = Math.round(l * 255);
      return [v, v, v];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const f = (t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)];
  }

  function luminance(r, g, b) {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }

  function contrast(a, b) {
    const la = luminance(a[0], a[1], a[2]);
    const lb = luminance(b[0], b[1], b[2]);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  // Source-over compositing of `top` (with alpha) on an opaque `under`.
  function composite(top, under) {
    const a = top[3] == null ? 1 : top[3];
    return [
      Math.round(top[0] * a + under[0] * (1 - a)),
      Math.round(top[1] * a + under[1] * (1 - a)),
      Math.round(top[2] * a + under[2] * (1 - a)),
    ];
  }

  const chroma = (r, g, b) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  // 0 for greys and faint tints, 1 for clearly coloured (brand) colours.
  const vividness = (r, g, b) => clamp((chroma(r, g, b) - 0.2) / 0.25, 0, 1);

  const mix = (a, b, t) => [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
  ];

  // ---------- parsing ----------

  const parseCache = new Map();
  let ctx2d = null;

  function getCtx() {
    if (ctx2d) return ctx2d;
    try {
      ctx2d = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    } catch {
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      ctx2d = c.getContext('2d', { willReadFrequently: true });
    }
    return ctx2d;
  }

  function parseHex(s) {
    const h = s.slice(1);
    if (!/^[0-9a-f]+$/.test(h)) return null;
    if (h.length === 3 || h.length === 4) {
      const v = [...h].map((c) => parseInt(c + c, 16));
      return [v[0], v[1], v[2], h.length === 4 ? v[3] / 255 : 1];
    }
    if (h.length === 6 || h.length === 8) {
      const n = (i) => parseInt(h.slice(i, i + 2), 16);
      return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
    }
    return null;
  }

  const RGB_RE = /^rgba?\(\s*(\d*\.?\d+)\s*[, ]\s*(\d*\.?\d+)\s*[, ]\s*(\d*\.?\d+)\s*(?:[,/]\s*(\d*\.?\d+)(%?)\s*)?\)$/;

  function parseRgb(s) {
    const m = RGB_RE.exec(s);
    if (!m) return null;
    let a = m[4] == null ? 1 : parseFloat(m[4]);
    if (m[5]) a /= 100;
    return [
      clamp(Math.round(+m[1]), 0, 255),
      clamp(Math.round(+m[2]), 0, 255),
      clamp(Math.round(+m[3]), 0, 255),
      clamp(a, 0, 1),
    ];
  }

  // Anything else (named colours, hsl, oklch, color-mix…) is resolved by the
  // browser itself through a 1px canvas.
  function parseCanvas(s) {
    const ctx = getCtx();
    if (!ctx) return null;
    ctx.fillStyle = '#000000';
    ctx.fillStyle = s;
    const a = ctx.fillStyle;
    ctx.fillStyle = '#ffffff';
    ctx.fillStyle = s;
    if (ctx.fillStyle !== a) return null; // not a colour
    if (typeof a === 'string') {
      if (a[0] === '#') return parseHex(a);
      const quick = parseRgb(a);
      if (quick) return quick;
    }
    ctx.globalCompositeOperation = 'copy';
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  }

  // Returns [r, g, b, a] or null.
  function parse(str) {
    if (!str) return null;
    const s = str.trim().toLowerCase();
    let res = parseCache.get(s);
    if (res !== undefined) return res;
    res = null;
    if (s[0] === '#') res = parseHex(s);
    else if (s.startsWith('rgb')) res = parseRgb(s) || parseCanvas(s);
    else res = parseCanvas(s);
    if (parseCache.size > 20000) parseCache.clear();
    parseCache.set(s, res);
    return res;
  }

  // ---------- transforms ----------

  // Surfaces: light neutrals become dark, pastels become deep tints of the
  // same hue, brand colours and anything already dark are left alone.
  function surface(r, g, b) {
    const [h, s, l] = rgbToHsl(r, g, b);
    if (l < 0.5) return [r, g, b];
    const c = chroma(r, g, b);
    const x = (1 - l) * 2;
    const nl = theme.base + x * (0.5 - theme.base);
    const ns = Math.min(s, c * 6, 0.75) * 0.6;
    return mix(hslToRgb(h, ns, nl), [r, g, b], vividness(r, g, b));
  }

  // The surface most text will sit on, used as the contrast reference.
  function referenceSurface() {
    const v = Math.round((theme.base + 0.06) * 255);
    return [v, v, v];
  }

  // Lightest/darkest version of a colour (same hue) that reaches `target`
  // contrast against `bg`.
  function ensureContrast(rgb, bg, target) {
    if (contrast(rgb, bg) >= target) return [rgb[0], rgb[1], rgb[2]];
    const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    const lighten = luminance(bg[0], bg[1], bg[2]) < 0.3;
    let lo = l, hi = lighten ? 0.97 : 0.03;
    let best = hslToRgb(h, s, hi);
    if (contrast(best, bg) < target) return lighten ? [240, 240, 240] : [16, 16, 16];
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      const c = hslToRgb(h, s, mid);
      if (contrast(c, bg) >= target) { best = c; hi = mid; } else lo = mid;
    }
    return best;
  }

  // Text and icons: dark neutrals become light; coloured text keeps its hue
  // and is lifted only as far as legibility needs.
  function text(r, g, b) {
    const [h, s, l] = rgbToHsl(r, g, b);
    const t = vividness(r, g, b);
    const neutral = hslToRgb(h, s, Math.max(l, 0.9 - 0.5 * l));
    if (t === 0) return neutral;
    const vivid = ensureContrast([r, g, b], referenceSurface(), 5);
    return mix(neutral, vivid, t);
  }

  // Borders and dividers. Light hairlines become dark hairlines. A dark
  // border is ambiguous without context: a strong outline on a light design,
  // or a quiet hairline on a dark one. Only near-black is safe to lift here;
  // the rest is left alone and judged in place by the audit (see outline()).
  function border(r, g, b) {
    const [h, s, l] = rgbToHsl(r, g, b);
    if (l <= 0.5 && l >= 0.08) return [r, g, b];
    const nl = l > 0.5 ? theme.base + 0.1 + (1 - l) * 0.4 : 0.72 - l * 0.6;
    return mix(hslToRgb(h, Math.min(s, 0.35), nl), [r, g, b], vividness(r, g, b));
  }

  // A dark border that was a clear outline in the original design.
  function outline(r, g, b) {
    const [h, s, l] = rgbToHsl(r, g, b);
    return hslToRgb(h, Math.min(s, 0.35), 0.72 - Math.min(l, 0.5) * 0.6);
  }

  const ROLES = { bg: surface, fg: text, icon: text, border };

  function format(r, g, b, a) {
    if (a == null || a >= 0.999) return `rgb(${r}, ${g}, ${b})`;
    return `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`;
  }

  // rgba in, rgba out (alpha untouched).
  function apply(role, c) {
    // A faint white wash (hairline borders, glass panels, inner highlights)
    // is a lightening overlay: it only ever made sense over something dark,
    // and it still does. Leave it exactly as designed.
    if (c[3] <= 0.3 && role !== 'fg' && role !== 'icon' && vividness(c[0], c[1], c[2]) === 0 && rgbToHsl(c[0], c[1], c[2])[2] > 0.5) {
      return [c[0], c[1], c[2], c[3]];
    }
    const key = role + ':' + c[0] + ',' + c[1] + ',' + c[2];
    let out = cache.get(key);
    if (!out) {
      out = ROLES[role](c[0], c[1], c[2]);
      if (cache.size > 20000) cache.clear();
      cache.set(key, out);
    }
    return [out[0], out[1], out[2], c[3]];
  }

  // Colour string in, transformed colour string out; null when the string is
  // not a colour, is fully transparent, or would not change.
  function convert(str, role) {
    const c = parse(str);
    if (!c || c[3] === 0) return null;
    const o = apply(role, c);
    if (o[0] === c[0] && o[1] === c[1] && o[2] === c[2]) return null;
    return format(o[0], o[1], o[2], o[3]);
  }

  function baseColor() {
    const v = Math.round(theme.base * 255);
    return [v, v, v];
  }

  D.color = {
    setTheme,
    themeName: () => themeName,
    parse,
    apply,
    convert,
    format,
    rgbToHsl,
    hslToRgb,
    luminance,
    contrast,
    composite,
    vividness,
    ensureContrast,
    outline,
    baseColor,
    baseCss: () => format(...baseColor()),
    textCss: () => 'rgb(226, 227, 229)',
  };
})();
