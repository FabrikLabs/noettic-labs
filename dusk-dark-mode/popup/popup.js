'use strict';
const DEFAULTS = { enabled: true, sites: {}, theme: 'dark' };
const $ = (id) => document.getElementById(id);

let settings = { ...DEFAULTS };
let tabId = null;
let page = null; // { host, status, mode } from the page, or null where Dusk cannot run

const STATUS_TEXT = {
  on: 'Dark mode is on for this site.',
  'already-dark': 'Already dark by design. Left untouched.',
  off: 'Off for this site.',
  pending: 'Reading the page…',
};

function select(group, value) {
  for (const b of group.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.value === value));
}

function render() {
  $('enabled').checked = settings.enabled;
  document.body.classList.toggle('off', !settings.enabled);
  document.body.classList.toggle('nopage', !page);
  select($('theme'), settings.theme);
  if (!page) {
    $('host').textContent = 'This page';
    $('status').textContent = 'Dusk cannot run on browser pages.';
    select($('mode'), '');
    return;
  }
  $('host').textContent = page.host;
  const mode = settings.sites[page.host] || 'auto';
  select($('mode'), mode);
  $('status').textContent = settings.enabled ? STATUS_TEXT[page.status] || '' : 'Dusk is switched off.';
}

async function refresh() {
  if (tabId == null) return;
  try {
    page = await chrome.tabs.sendMessage(tabId, { type: 'dusk:status' }, { frameId: 0 });
  } catch {
    page = null;
  }
  render();
}

async function save(patch) {
  Object.assign(settings, patch);
  render();
  await chrome.storage.local.set(patch);
  setTimeout(refresh, 250);
  setTimeout(refresh, 1200);
}

$('enabled').addEventListener('change', (e) => save({ enabled: e.target.checked }));

$('mode').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !page) return;
  const sites = { ...settings.sites };
  if (b.dataset.value === 'auto') delete sites[page.host];
  else sites[page.host] = b.dataset.value;
  save({ sites });
});

$('theme').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) save({ theme: b.dataset.value });
});

(async () => {
  settings = await chrome.storage.local.get(DEFAULTS);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab ? tab.id : null;
  await refresh();
})();
