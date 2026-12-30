import assert from 'node:assert/strict';

const frameQueue = [];
globalThis.requestAnimationFrame = callback => { frameQueue.push(callback); return frameQueue.length; };

class FakeClassList {
  constructor(active = false) { this.values = new Set(active ? ['is-active'] : []); }
  contains(value) { return this.values.has(value); }
  toggle(value, force) {
    const next = force === undefined ? !this.values.has(value) : Boolean(force);
    if (next) this.values.add(value); else this.values.delete(value);
    return next;
  }
}

let document;
const clickedHomeButton = { blur() { document.activeElement = null; } };
function makeScreen(name, active = false) {
  return {
    dataset: { screen: name },
    classList: new FakeClassList(active),
    attributes: {},
    inert: !active,
    hidden: !active,
    focused: false,
    scrollNode: { scrollTop: 99 },
    contains(node) { return name === 'home' && node === clickedHomeButton; },
    setAttribute(key, value) { this.attributes[key] = value; },
    focus() { this.focused = true; document.activeElement = this; },
    querySelector(selector) { return selector === '.page-body' ? this.scrollNode : null; }
  };
}

const screens = [
  makeScreen('home', true), makeScreen('chat'), makeScreen('moments'),
  makeScreen('envelope'), makeScreen('diary'), makeScreen('games'),
  makeScreen('anniversary'), makeScreen('divination'), makeScreen('settings')
];
document = {
  activeElement: clickedHomeButton,
  querySelectorAll(selector) { return selector === '[data-screen]' ? screens : []; }
};
globalThis.document = document;

const { router } = await import('../js/core/router.js?alpha11-hotfix-test');
assert.equal(router.current, 'home');
assert.equal(screens[0].hidden, false, 'home should be visible initially');
assert.equal(screens[1].hidden, true, 'inactive pages should use the native hidden state initially');

let secondListenerCalled = false;
router.subscribe(() => { throw new Error('simulated optional callback failure'); });
router.subscribe(name => { secondListenerCalled = name === 'chat'; });
const errors = [];
const originalConsoleError = console.error;
console.error = (...args) => errors.push(args);

assert.equal(router.go('chat'), true, 'chat route should activate');
assert.equal(router.current, 'chat');
assert.equal(screens[0].classList.contains('is-active'), false, 'home should become inactive');
assert.equal(screens[1].classList.contains('is-active'), true, 'chat should become active');
assert.equal(screens[0].hidden, true, 'outgoing home screen should be natively hidden');
assert.equal(screens[1].hidden, false, 'incoming chat screen should be natively visible');
assert.equal(screens[1].attributes['aria-hidden'], 'false');
assert.equal(screens[0].attributes['aria-hidden'], 'true');
assert.equal(screens[0].inert, false, 'the outgoing screen is not made inert during the click handler');
assert.equal(screens[1].scrollNode.scrollTop, 0, 'only the newly opened page body is reset');
assert.equal(secondListenerCalled, true, 'one optional callback must not block later listeners');
assert.equal(errors.length, 1, 'callback failure is isolated and reported');
assert.equal(frameQueue.length, 1, 'inert state is applied after the current input event');
frameQueue.shift()();
assert.equal(screens[0].inert, true);
assert.equal(screens[1].inert, false);
assert.equal(router.go('not-a-screen'), false, 'unknown routes are ignored');

console.error = originalConsoleError;
console.log('Alpha 11.2 router regression passed: native hidden state, click-safe transition, deferred inert state, page-local scroll reset, and isolated refresh callbacks.');
