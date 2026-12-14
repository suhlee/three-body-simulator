/*
 * 삼체 궤도 시뮬레이터 — 테스트용 최소 DOM
 *
 * 브라우저 없이 app.js / renderer.js 를 실행하기 위한 스텁.
 * canvas 2D 컨텍스트는 호출을 모두 삼키는 Proxy 로 대신한다.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function makeClassList() {
  const set = new Set();
  return {
    add() { for (const n of arguments) set.add(n); },
    remove() { for (const n of arguments) set.delete(n); },
    contains(n) { return set.has(n); },
    toggle(n, force) {
      const want = force === undefined ? !set.has(n) : !!force;
      if (want) set.add(n); else set.delete(n);
      return want;
    },
    get length() { return set.size; }
  };
}

let recorder = null;

function makeContext(canvas) {
  const target = { canvas: canvas };
  return new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createLinearGradient' || k === 'createRadialGradient') {
        return function () { return { addColorStop: function () {} }; };
      }
      if (k === 'measureText') return function () { return { width: 10 }; };
      if (k === 'createPattern') return function () { return {}; };
      if (typeof k === 'string') {
        return function () {
          if (recorder) recorder.push({ op: k, args: Array.prototype.slice.call(arguments) });
          return undefined;
        };
      }
      return undefined;
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

function makeElement(tag) {
  const listeners = Object.create(null);
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    nodeType: 1,
    id: '',
    className: '',
    hidden: false,
    value: '',
    textContent: '',
    width: 300,
    height: 150,
    clientWidth: 1280,
    clientHeight: 800,
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    _listeners: listeners,
    _attributes: Object.create(null),
    classList: makeClassList(),
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      const a = listeners[type];
      if (!a) return;
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    dispatch(type, ev) {
      (listeners[type] || []).forEach(function (fn) { fn(ev || {}); });
    },
    appendChild(c) {
      el.children.push(c);
      c.parentNode = el;
      return c;
    },
    removeChild(c) {
      const i = el.children.indexOf(c);
      if (i >= 0) el.children.splice(i, 1);
      return c;
    },
    setAttribute(k, v) { el._attributes[k] = String(v); },
    getAttribute(k) { return k in el._attributes ? el._attributes[k] : null; },
    removeAttribute(k) { delete el._attributes[k]; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 1280, height: 800, right: 1280, bottom: 800 };
    },
    getContext(kind) { return makeContext(el); },
    focus() {},
    blur() {},
    click() { el.dispatch('click', { type: 'click' }); },
    setPointerCapture() {},
    releasePointerCapture() {},
    scrollIntoView() {}
  };

  let html = '';
  Object.defineProperty(el, 'innerHTML', {
    get() { return html; },
    set(v) {
      html = String(v);
      if (html === '') el.children.length = 0;
    }
  });

  return el;
}

function createDom() {
  const byId = new Map();
  const docListeners = Object.create(null);
  const winListeners = Object.create(null);

  const document = {
    readyState: 'complete',
    documentElement: makeElement('html'),
    body: makeElement('body'),
    getElementById(id) {
      if (!byId.has(id)) {
        const e = makeElement('div');
        e.id = id;
        byId.set(id, e);
      }
      return byId.get(id);
    },
    createElement(tag) { return makeElement(tag); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener(type, fn) {
      (docListeners[type] = docListeners[type] || []).push(fn);
    },
    dispatch(type, ev) {
      (docListeners[type] || []).forEach(function (fn) { fn(ev || {}); });
    }
  };

  let rafCb = null;
  let rafId = 0;
  let timerId = 0;

  const sandbox = {
    document: document,
    devicePixelRatio: 2,
    innerWidth: 1280,
    innerHeight: 800,
    performance: { now: function () { return Date.now(); } },
    requestAnimationFrame(cb) { rafCb = cb; return ++rafId; },
    cancelAnimationFrame() {},
    setTimeout() { return ++timerId; },
    clearTimeout() {},
    setInterval() { return ++timerId; },
    clearInterval() {},
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    addEventListener(type, fn) {
      (winListeners[type] = winListeners[type] || []).push(fn);
    },
    removeEventListener() {},
    console: console
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  const context = vm.createContext(sandbox);
  ['js/physics.js', 'js/presets.js', 'js/renderer.js', 'js/app.js'].forEach(function (f) {
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
    vm.runInContext(code, context, { filename: f });
  });

  let ts = 0;

  return {
    document: document,
    sandbox: sandbox,
    TB: sandbox.TB,
    App: sandbox.TBApp,
    get(id) { return document.getElementById(id); },
    /** 다음 프레임 실행 */
    tick(step) {
      step = step === undefined ? 16.7 : step;
      ts += step;
      const cb = rafCb;
      rafCb = null;
      if (cb) cb(ts);
    },
    runFrames(n, step) {
      for (let i = 0; i < n; i++) this.tick(step);
    },
    pendingFrame() { return !!rafCb; },
    key(key, extra) {
      const ev = Object.assign({ key: key, target: { tagName: 'BODY' }, preventDefault() {} }, extra || {});
      document.dispatch('keydown', ev);
      return ev;
    },
    resize() {
      (winListeners.resize || []).forEach(function (fn) { fn({}); });
    }
  };
}

module.exports = {
  createDom: createDom,
  makeElement: makeElement,
  /** 캔버스 2D 호출을 기록할 배열을 지정(테스트용). null 이면 기록하지 않는다. */
  setRecorder(arr) { recorder = arr; }
};
