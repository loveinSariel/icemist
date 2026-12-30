import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('chat avatar and bubble rows are explicitly top aligned and bubble width is capped near 65vw', () => {
  const css = read('css/app.css');
  assert.match(css, /\.chat-message\s*\{\s*align-items:var\(--chat-avatar-align,flex-start\) !important;/);
  assert.match(css, /\.chat-message \.chat-avatar\s*\{\s*align-self:var\(--chat-avatar-align,flex-start\)/);
  assert.match(css, /--chat-avatar-size/);
  assert.match(css, /\.chat-message-body\s*\{\s*max-width:min\(65vw, calc\(100% - 48px\)\)/);
});

test('appearance theme groups and every color control occupy a single vertical row', () => {
  const css = read('css/app.css');
  const html = read('index.html');
  assert.match(css, /#theme-fields\.theme-fields\s*\{\s*display:flex;\s*flex-direction:column/);
  assert.match(css, /#theme-fields \.color-group-fields\s*\{\s*display:flex;\s*flex-direction:column/);
  assert.match(css, /#theme-fields \.color-field\s*\{\s*display:grid;\s*grid-template-columns:minmax\(0,1fr\) 34px minmax\(112px,132px\)/);
  assert.match(html, /id="theme-fields" class="theme-fields"/);
});

test('chat background, bubble and avatar settings are grouped in one Chat Interface pane', () => {
  const html = read('index.html');
  const panes = [...html.matchAll(/data-pref-pane-group="appearance" data-pref-pane="chat-interface"/g)];
  assert.equal(panes.length, 1);
  const paneEnd = html.indexOf('\n        </section>', panes[0].index);
  const pane = html.slice(panes[0].index, paneEnd);
  assert.match(pane, /聊天背景/);
  assert.match(pane, /聊天气泡样式/);
  assert.match(pane, /聊天头像/);
});

test('all Moments replies identify their target using the same bidirectional reply format', () => {
  const js = read('js/modules/social.js');
  const css = read('css/app.css');
  assert.match(js, /const replyPrefix = `\$\{replyAuthor\} 回复 \$\{replyTargetAuthor\}：`/);
  assert.match(js, /replyToAuthor:/);
  assert.match(js, /data-reply-target-author=/);
  assert.match(js, /class="moment-reply-content"/);
  assert.match(css, /\.moment-comment-list \.moment-comment-text,[\s\S]*?font-size: 13px !important/);
});

test('message operation menu closes on outside pointer interaction', () => {
  const js = read('js/modules/chat.js');
  assert.match(js, /document\.addEventListener\('pointerdown',[\s\S]*?closest\('#chat-message-list \.chat-message'\)[\s\S]*?menu\.hidden = true/);
});

test('card library remains a standalone settings entry with duplicate-safe add and import', () => {
  const html = read('index.html');
  const js = read('js/modules/chat.js');
  assert.match(html, /data-settings-open="library"/);
  assert.match(html, /<dialog id="library-dialog"/);
  assert.match(js, /normalizedDuplicateKey\(item\.text\) === normalizedDuplicateKey\(text\)/);
  assert.match(js, /重复内容会被跳过/);
});

test('Milk-referenced avatar controls are integrated with persisted appearance settings and top alignment default', () => {
  const html = read('index.html');
  const config = read('js/config.js');
  const app = read('js/app.js');
  const theme = read('js/core/theme.js');
  const chat = read('js/modules/chat.js');
  assert.match(html, /setting-chat-avatar-enabled/);
  assert.match(html, /setting-chat-avatar-always/);
  assert.match(html, /setting-chat-avatar-size/);
  assert.match(html, /data-avatar-align="top"/);
  assert.match(html, /data-avatar-shape="circle"/);
  assert.match(config, /chatAvatarAlign: 'top'/);
  assert.match(app, /bindAvatarAppearance\('setting-chat-avatar-size', 'chatAvatarSize'/);
  assert.match(theme, /--chat-avatar-align/);
  assert.match(chat, /is-avatar-hidden/);
  assert.doesNotMatch(chat, /<div class="chat-sender">/);
});
