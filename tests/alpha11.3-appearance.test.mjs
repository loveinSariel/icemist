import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Alpha 11.3 exposes editable color tokens across major site surfaces', () => {
  const config = read('js/config.js');
  const theme = read('js/core/theme.js');
  const app = read('js/app.js');
  const css = read('css/app.css');
  const tokens = ['announcementBg','coupleCardBg','tileBg','tileBorder','featureHeaderBg','chatHeaderBg','pageCardBg','inputBg','actionBarBg','momentsCardBg','gameCardBg','settingsCardBg','dialogBg','selectedBg','placeholder','timestamp','linkColor','divider','badgeBg','badgeText'];
  for (const token of tokens) {
    assert.ok(config.includes(`${token}: '#`), `missing default ${token}`);
    assert.ok(theme.includes(`${token}: '--`), `missing CSS mapping ${token}`);
    assert.ok(app.includes(`${token}: '`), `missing user-facing label ${token}`);
  }
  assert.ok(css.includes('.daily-announcement-card { background: var(--announcement-bg)'));
  assert.ok(css.includes('background-color: var(--tile-bg)'));
  assert.ok(css.includes('background: var(--settings-card-bg)'));
});

test('Alpha 11.3 keeps custom desktop image visible over the app shell', () => {
  const theme = read('js/core/theme.js');
  const css = read('css/app.css');
  const app = read('js/app.js');
  assert.ok(app.includes("draft.appearance.backgroundImage = image; draft.appearance.backgroundMode = 'image'"));
  assert.ok(theme.includes('--custom-background-image'));
  assert.ok(css.includes(':root[data-background-mode="image"] .app-shell'));
  assert.ok(css.includes('background-image: var(--custom-background-image)'));
  assert.ok(css.includes('.screen-home { background: transparent !important; }'));
});

test('Alpha 11.3 chat fills the phone viewport and paints its full background', () => {
  const css = read('css/app.css');
  assert.ok(css.includes('#screen-chat {'));
  assert.ok(css.includes('height: 100dvh'));
  assert.ok(css.includes('#screen-chat .chat-workspace'));
  assert.ok(css.includes('background-image: var(--chat-background-image, none)'));
  assert.ok(css.includes('margin: 0 0 var(--safe-bottom)'));
});

test('Alpha 11.3 uses the Milk reference font with iOS Chinese serif fallback', () => {
  const html = read('index.html');
  const theme = read('js/core/theme.js');
  const config = read('js/config.js');
  assert.ok(html.includes('fonts.googleapis.com/css2?family=Noto+Serif+SC'));
  assert.ok(theme.includes('"Noto Serif SC", "Songti SC", STSong'));
  assert.ok(config.includes("fontFamily: 'milk'"));
});
