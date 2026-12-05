/**
 * Logowanie własną klawiaturą ekranową (systemowa na TV jest uciążliwa).
 * Login: litery, cyfry i znaki . - _ @. PIN: sam blok cyfr.
 * Cyfry z pilota i klawisze zwykłej klawiatury też działają.
 */
import { $, h, clear } from '../dom.js';
import { call } from '../native.js';
import * as router from '../router.js';
import { focusEl } from '../focus.js';
import { isDigit } from '../numberEntry.js';
import { toast } from '../toast.js';

const LIMITS = { login: 40, pin: 8 };
const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'delete', '0', 'next'];
const KEYBOARD = [
  '1234567890'.split(''),
  'qwertyuiop'.split(''),
  'asdfghjkl.'.split(''),
  'zxcvbnm-_@'.split(''),
  ['shift', 'delete', 'next'],
];
const KEY_LABELS = { delete: 'Usuń', next: 'Dalej', shift: 'Aa' };
const WIDE = { shift: 2, delete: 3, next: 5 };
const LOGIN_CHARS = /^[A-Za-z0-9.\-_@]$/;

const state = { login: '', pin: '', active: 'login', busy: false, upper: false };

const fieldEls = { login: $('#field-login'), pin: $('#field-pin') };
const errorEl = $('#login-error');
const busyEl = $('#login-busy');
let nextKey = null;

buildKeypad();
fieldEls.login.addEventListener('click', () => setActive('login'));
fieldEls.pin.addEventListener('click', () => setActive('pin'));

export function enter() {
  Object.assign(state, { login: '', pin: '', active: 'login', busy: false, upper: false });
  buildKeypad();
  busyEl.hidden = true;
  showError('');
  render();
}

export const defaultFocus = () => $('[data-key="key:q"]') ?? $('[data-key="key:5"]');

export function onKey(key) {
  if (state.busy) return false;
  const allowed = state.active === 'login' ? LOGIN_CHARS.test(key) : isDigit(key);
  if (!allowed) return false;
  type(key);
  return true;
}

function buildKeypad() {
  const box = clear($('#keypad'));
  const full = state.active === 'login';
  box.classList.toggle('full', full);
  if (full) {
    KEYBOARD.forEach(row => {
      const line = h('div', { class: 'key-row' });
      row.forEach(value => line.append(makeKey(value)));
      box.append(line);
    });
  } else {
    KEYPAD.forEach(value => box.append(makeKey(value)));
  }
  box.classList.toggle('upper', state.upper);
}

function makeKey(value) {
  const isAction = value in KEY_LABELS;
  const label = KEY_LABELS[value] ?? (state.upper ? value.toUpperCase() : value);
  const button = h('button', {
    class: `f key${isAction ? ' action' : ''}`,
    dataset: { key: `key:${value}` },
    onclick: () => press(value),
  }, label);
  if (WIDE[value] && state.active === 'login') button.style.gridColumn = `span ${WIDE[value]}`;
  if (value === 'next') nextKey = button;
  return button;
}

function press(value) {
  if (state.busy) return;
  if (value === 'delete') erase();
  else if (value === 'next') advance();
  else if (value === 'shift') toggleShift();
  else type(value);
}

function type(char) {
  const field = state.active;
  const letter = field === 'login' && state.upper && char >= 'a' && char <= 'z';
  state[field] = (state[field] + (letter ? char.toUpperCase() : char)).slice(0, LIMITS[field]);
  if (letter) state.upper = false;
  showError('');
  render();
  if (letter) rebuildKeyboard(`key:${char}`);
}

/** Wielka litera działa na jedną literę, jak na telefonie. */
function toggleShift() {
  state.upper = !state.upper;
  rebuildKeyboard('key:shift');
}

/** Klawisze budujemy od nowa, więc po zmianie trzeba oddać fokus temu samemu klawiszowi. */
function rebuildKeyboard(focusKey) {
  const hadFocus = document.activeElement?.closest?.('#keypad') !== null;
  buildKeypad();
  render();
  if (hadFocus) focusEl($(`[data-key="${focusKey}"]`));
}

function erase() {
  state[state.active] = state[state.active].slice(0, -1);
  render();
}

function setActive(field) {
  const changed = state.active !== field;
  state.active = field;
  if (changed) buildKeypad();
  render();
}

/** "Dalej" przechodzi z loginu do PIN-u, a przy PIN-ie zatwierdza. */
function advance() {
  if (state.active === 'login') {
    if (!state.login) return showError('Wpisz login.');
    setActive('pin');
    focusEl($('[data-key="key:5"]'));
  } else {
    submit();
  }
}

async function submit() {
  if (state.busy) return;
  if (!state.login || !state.pin) return showError('Wpisz login i PIN.');

  state.busy = true;
  busyEl.hidden = false;
  showError('');
  try {
    await call('session.login', { login: state.login, pin: state.pin });
    state.pin = '';
    render();
    await router.go('home', { reset: true });
    toast('Zalogowano');
  } catch (error) {
    state.pin = '';
    showError(error.message);
    setActive('pin');
    focusEl(fieldEls.pin);
  } finally {
    state.busy = false;
    busyEl.hidden = true;
  }
}

function render() {
  $('b', fieldEls.login).textContent = state.login;
  $('b', fieldEls.pin).textContent = '•'.repeat(state.pin.length);
  fieldEls.login.classList.toggle('active', state.active === 'login');
  fieldEls.pin.classList.toggle('active', state.active === 'pin');
  nextKey.textContent = state.active === 'login' ? 'Dalej' : 'Zaloguj';
}

function showError(text) {
  errorEl.textContent = text;
}
