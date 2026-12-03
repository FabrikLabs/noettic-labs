# Dusk — design-aware dark mode

A Chrome extension that turns light pages dark by reading the page's design instead of inverting it.

## Install

1. Open `chrome://extensions` and switch on **Developer mode**.
2. Click **Load unpacked** and choose this `dusk-dark-mode` folder.
3. Pin Dusk to the toolbar. Reload any tabs that were already open.

## Use

- **Auto** (default): light sites go dark; sites that are already dark are left untouched. If a site switches to its own dark theme while you are on it, Dusk steps back, and returns if the site goes light again.
- **Always / Never**: override per site.
- **Darkness**: Soft, Dark or Black.
- **Alt+Shift+D** toggles the current site.

## How it works

1. **Reads the page.** Profiles what is actually painted from top to bottom (not only `<body>`, which many dark sites leave white under a full-page wrapper) and decides whether the site is already dark.
2. **Re-derives every colour by role.** Each stylesheet rule, inline style, CSS variable and legacy colour attribute is rewritten for what it does:
   - surfaces: light neutrals become dark, pastels become deep tints of the same hue, brand colours stay;
   - text and icons: dark neutrals become light, coloured text keeps its hue and is lifted only as far as legibility needs;
   - borders: light hairlines become dark hairlines; dark borders are left alone unless the original shows they were a clear outline.
   Overrides sit directly after their source, so the site's own cascade, hover states and media queries keep working.
3. **Audits the result against the original.** Every element is compared with how it looked before, and anything that lost its meaning is repaired:
   - a black button on a white page becomes a light button with dark text;
   - a white button on a brand-colour hero stays white;
   - dark text on a yellow button stays dark;
   - text that lost contrast gets it back.

Also handled: cross-origin stylesheets, `@import`, `@layer`, nested CSS, shadow DOM, constructable stylesheets, content added after load, native form controls and scrollbars.

## Known limits

- Images are not altered, so a black logo saved as an image file stays black.
- Closed shadow roots and `<canvas>` drawings cannot be read.
- Text over a photograph is left as designed.

## Test

```bash
node test/run.js
```

Loads the extension in Chromium (Playwright) and checks real computed styles on the pages in `test/fixtures`.
