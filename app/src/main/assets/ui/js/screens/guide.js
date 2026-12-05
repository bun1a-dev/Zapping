/**
 * Przewodnik: siatka kanały x czas. Okno ma 4 godziny i przesuwa się o 2 godziny,
 * gdy pilotem dojdziesz do jego brzegu. Obejmuje dziś i jutro.
 */
import { $, h, clear } from '../dom.js';
import * as router from '../router.js';
import * as store from '../store.js';
import * as prefs from '../prefs.js';
import { focusEl, onReveal } from '../focus.js';
import { createNumberEntry, isDigit } from '../numberEntry.js';
import { formatTime, startOfDay, progressPercent } from '../format.js';
import { toast } from '../toast.js';

const MIN = 60 * 1000;
const WINDOW = 240 * MIN;
const STEP = 120 * MIN;
const SLOT = 30 * MIN;
const GRID_WIDTH = 1458;                 // zgodne z .g-grid w guide.css
const PX_PER_MS = GRID_WIDTH / WINDOW;

const rowsEl = $('#g-rows');
const rulerEl = $('#g-ruler');
const nowEl = $('#g-now');
const infoEl = $('#g-info');
const statusEl = $('#g-status');
const entry = createNumberEntry({ onCommit: jumpToChannel });

let windowStart = 0;
let loaded = false;

onReveal(element => {
  if (element.closest('#g-rows')) element.scrollIntoView({ block: 'nearest' });
});
document.addEventListener('focusin', event => {
  const cell = event.target;
  if (router.current()?.name === 'guide') showInfo(cell);
});

export async function enter() {
  entry.reset();
  windowStart = Math.floor((Date.now() - SLOT) / SLOT) * SLOT;
  loaded = false;
  rowsEl.hidden = rulerEl.hidden = true;
  nowEl.hidden = true;
  showStatus('Ładowanie programu...', true);
  try {
    if (!store.allChannels().length) await store.loadChannels();
    await Promise.all([store.ensureGuide(0), store.ensureGuide(-1)]);
  } catch (error) {
    showStatus(error.message, false);
    return;
  }
  loaded = true;
  statusEl.hidden = true;
  rowsEl.hidden = rulerEl.hidden = false;
  render();
}

export const leave = () => entry.reset();

export const defaultFocus = () => $('.g-cell.now') ?? $('.g-cell') ?? $('.g-ch');

export function resume() {
  if (loaded) render(focusKey());
}

export function onKey(key) {
  if (!loaded) return false;
  if (isDigit(key)) {
    entry.type(key);
    return true;
  }
  if (key === 'Enter' && entry.pending) {
    entry.commit();
    return true;
  }
  const cell = document.activeElement;
  if (!cell?.classList.contains('g-cell')) return false;
  if (key === 'ArrowRight' && !cell.nextElementSibling) return shift(cell, +1);
  if (key === 'ArrowLeft' && !cell.previousElementSibling) return shift(cell, -1);
  return false;
}

// ---------- okno czasu ----------

const minStart = () => startOfDay(0);
const maxStart = () => startOfDay(-2) - WINDOW;   // do końca jutra

/** Przesuwa okno i ustawia fokus na programie tego samego kanału tuż za brzegiem. */
function shift(cell, direction) {
  const next = windowStart + direction * STEP;
  if (next < minStart() || next > maxStart()) return direction < 0 && windowStart <= minStart() ? false : true;
  const channelId = cell.dataset.channel;
  const probe = direction > 0 ? Number(cell.dataset.end) + 1 : Number(cell.dataset.start) - 1;
  windowStart = next;
  render();
  const row = $(`.g-row[data-channel="${CSS.escape(channelId)}"]`);
  const target = [...row.querySelectorAll('.g-cell')]
    .find(el => Number(el.dataset.start) <= probe && probe < Number(el.dataset.end))
    ?? row.querySelector('.g-cell');
  if (target) focusEl(target);
  return true;
}

function render(keepKey = null) {
  const scroll = rowsEl.scrollTop;
  const windowEnd = windowStart + WINDOW;
  renderRuler();

  const fragment = document.createDocumentFragment();
  store.allChannels().forEach(channel => fragment.append(row(channel, windowEnd)));
  clear(rowsEl).append(fragment);
  rowsEl.scrollTop = scroll;

  updateNowLine();
  if (keepKey) {
    const element = $(`[data-key="${CSS.escape(keepKey)}"]`);
    if (element) focusEl(element);
  }
}

function renderRuler() {
  clear(rulerEl);
  for (let t = windowStart; t < windowStart + WINDOW; t += SLOT) {
    const tick = h('span', { class: 'g-tick' }, formatTime(t));
    tick.style.left = `${(t - windowStart) * PX_PER_MS}px`;
    rulerEl.append(tick);
  }
  const day = new Date(windowStart);
  const today = new Date();
  const label = day.toDateString() === today.toDateString() ? 'Dziś' : 'Jutro';
  $('#g-day').textContent = label;
}

function row(channel, windowEnd) {
  const cells = store.programsBetween(channel.id, windowStart, windowEnd).map(program => cell(channel, program, windowEnd));
  return h('div', { class: 'g-row', dataset: { channel: channel.id } },
    h('button', {
      class: 'f g-ch',
      dataset: { key: `gch:${channel.id}` },
      onclick: () => play(channel),
    }, h('b', {}, String(channel.number)), h('span', {}, channel.name)),
    h('div', { class: 'g-grid' }, cells.length ? cells : h('div', { class: 'g-none' }, 'Brak danych o programie')));
}

function cell(channel, program, windowEnd) {
  const now = Date.now();
  const from = Math.max(program.start, windowStart);
  const to = Math.min(program.end, windowEnd);
  const isNow = program.start <= now && now < program.end;
  const element = h('button', {
    class: `f g-cell${isNow ? ' now' : ''}${program.end <= now ? ' past' : ''}`,
    dataset: {
      key: `gc:${channel.id}:${program.start}`, channel: channel.id,
      start: String(program.start), end: String(program.end),
    },
    onclick: () => open(channel, program),
  }, h('span', { class: 'g-title' }, program.title), h('span', { class: 'g-time' }, formatTime(program.start)));
  element.style.left = `${(from - windowStart) * PX_PER_MS}px`;
  element.style.width = `${Math.max(8, (to - from) * PX_PER_MS - 6)}px`;
  element._program = program;
  return element;
}

function updateNowLine() {
  const x = (Date.now() - windowStart) * PX_PER_MS;
  nowEl.hidden = x < 0 || x > GRID_WIDTH;
  nowEl.style.left = `${398 + x}px`;
}

const focusKey = () => document.activeElement?.dataset?.key ?? null;

// ---------- info i akcje ----------

function showInfo(element) {
  const program = element?._program;
  if (!program) {
    const channel = store.byId(element?.closest?.('.g-row')?.dataset.channel);
    infoEl.textContent = channel ? channel.name : '';
    return;
  }
  const channel = store.byId(element.dataset.channel);
  const state = program.start <= Date.now() && Date.now() < program.end
    ? `, jeszcze ${Math.max(0, Math.round((program.end - Date.now()) / MIN))} min`
    : '';
  infoEl.textContent = `${channel.number} ${channel.name}: ${program.title}, ${formatTime(program.start)} do ${formatTime(program.end)}${state}`;
}

function open(channel, program) {
  const now = Date.now();
  if (program.start <= now && now < program.end) return play(channel);
  if (program.start > now) return toast('Ten program jeszcze się nie zaczął.');
  const oldest = now - channel.catchupDays * 24 * 3600 * 1000;
  if (channel.catchupDays > 0 && program.start >= oldest) {
    router.go('player', { params: { channelId: channel.id, mode: 'archive', program } });
  } else {
    toast('Ten kanał nie ma archiwum dla tego programu.');
  }
}

function play(channel) {
  if (channel.isRegional && !prefs.getRegion(channel.id)) {
    router.go('regions', { params: { channelId: channel.id, thenPlay: true } });
  } else {
    router.go('player', { params: { channelId: channel.id, mode: 'live' } });
  }
}

function jumpToChannel(number) {
  const channel = store.byNumber(number);
  const row = channel && $(`.g-row[data-channel="${CSS.escape(channel.id)}"]`);
  const target = row && (row.querySelector('.g-cell.now') ?? row.querySelector('.g-cell') ?? row.querySelector('.g-ch'));
  if (target) focusEl(target);
  else toast(`Nie ma kanału ${number}`);
}

function showStatus(text, spinner) {
  clear(statusEl).append(h('p', {}, spinner ? h('i', { class: 'spinner' }) : null, text));
  statusEl.hidden = false;
}
