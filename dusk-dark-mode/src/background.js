// Dusk service worker: fetches stylesheets the page itself may not read
// (cross-origin CSS without CORS headers) and relays the keyboard shortcut.
'use strict';

const MAX_CSS_BYTES = 4 * 1024 * 1024;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || sender.id !== chrome.runtime.id) return;
  if (msg.type === 'dusk:fetch') {
    fetchCss(msg.url).then(
      (text) => sendResponse({ ok: true, text }),
      () => sendResponse({ ok: false, text: '' })
    );
    return true; // async response
  }
});

async function fetchCss(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error('unsupported url');
  const res = await fetch(url, { credentials: 'omit', cache: 'force-cache' });
  if (!res.ok) throw new Error('http ' + res.status);
  const text = await res.text();
  if (text.length > MAX_CSS_BYTES) throw new Error('too large');
  return text;
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-site') return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab || tab.id == null) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'dusk:toggle' }, { frameId: 0 });
  } catch {
    // No content script on this page (browser pages, the Web Store).
  }
});
