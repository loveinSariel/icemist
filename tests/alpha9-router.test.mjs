import assert from 'node:assert/strict';

const screens = [];
const fakeDocument = {
  activeElement: null,
  querySelectorAll(selector) { return selector === '[data-screen]' ? screens : []; },
  querySelector(selector) {
    const match = selector.match(/\[data-screen="([^"]+)"\]/);
    return match ? screens.find(screen => screen.dataset.screen === match[1]) || null : null;
  }
};
globalThis.document = fakeDocument;
globalThis.requestAnimationFrame = callback => { queueMicrotask(callback); return 1; };

function makeScreen(name, active) {
  const screen = {
    dataset: { screen: name },
    attributes: {},
    inert: false,
    focused: false,
    _active: active,
    classList: {
      contains(token) { return token === 'is-active' && screen._active; },
      toggle(token, value) { if (token === 'is-active') screen._active = Boolean(value); }
    },
    contains(node) { return node === screen || node?.parentElement === screen; },
    setAttribute(name, value) { screen.attributes[name] = value; },
    focus() { screen.focused = true; fakeDocument.activeElement = screen; },
    querySelector() { return null; }
  };
  return screen;
}
const home = makeScreen('home', true);
const chat = makeScreen('chat', false);
screens.push(home, chat);
const button = { parentElement: home, blurred: false, blur() { this.blurred = true; fakeDocument.activeElement = null; } };
fakeDocument.activeElement = button;

const { router } = await import('../js/core/router.js');
assert.equal(home.inert, false, 'active home screen should not be inert');
assert.equal(chat.inert, true, 'inactive chat screen should be inert on first load');
assert.equal(router.go('chat'), true);
assert.equal(button.blurred, true, 'focus must leave the old active screen before it is hidden');
assert.equal(home.attributes['aria-hidden'], 'true');
assert.equal(chat.attributes['aria-hidden'], 'false');
assert.equal(fakeDocument.activeElement, chat, 'focus should move to the newly active screen');
await new Promise(resolve => queueMicrotask(resolve));
assert.equal(home.inert, true, 'the outgoing screen becomes inert after the click event');
assert.equal(chat.inert, false, 'the active screen remains interactive');
console.log('Router regression passed: inactive screens are inert and focused controls are blurred before aria-hidden is applied.');
