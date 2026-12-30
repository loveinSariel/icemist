import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('5.0 settings overview groups custom replies and keeps task-based destinations', () => {
  const html = read('index.html');
  for (const label of ['美化设置','自定义回复','字卡与素材库','资料与扩展功能','系统与数据']) assert.ok(html.includes(label), `missing settings destination: ${label}`);
  for (const panel of ['appearance','chat','advanced','data']) assert.ok(html.includes(`data-settings-open="${panel}"`), `missing panel ${panel}`);
});

test('5.0 chat preferences expose independent passive and active message-count ranges', () => {
  const chat = read('js/modules/chat.js');
  for (const tab of ['passive','active','writing','rhythm','moments','diary','letters','basic']) assert.ok(chat.includes(`data-chat-settings-tab="${tab}"`), `missing chat settings tab ${tab}`);
  assert.match(chat, /data-chat-settings-pane="passive"[\s\S]*?autoReplyEnabled/);
  assert.match(chat, /data-chat-settings-pane="active"[\s\S]*?autoMessageEnabled/);
  assert.match(chat, /function composePassiveReply\([\s\S]*?multiCardReplyEnabled/);
  assert.match(chat, /data-chat-settings-pane="writing"[\s\S]*?multiCardReplyProbability/);
  assert.match(chat, /passiveReplyCountMin/);
  assert.match(chat, /passiveReplyCountMax/);
  assert.match(chat, /activeMessageCountMin/);
  assert.match(chat, /activeMessageCountMax/);
  assert.match(chat, /retractProbability/);
  assert.match(chat, /retractResendProbability/);
});

test('4.0 activity frequency can be adjusted by precise minute range and numeric entry', () => {
  const chat = read('js/modules/chat.js');
  assert.ok(chat.includes('data-activity-interval-range'));
  assert.ok(chat.includes('data-activity-interval-output'));
  assert.ok(chat.includes('data-activity-interval="${type}"'));
  assert.ok(chat.includes('10080'));
});

test('5.0 color controls use one HEX field per row and comment fields meet iOS text sizing', () => {
  const css = read('css/app.css');
  assert.match(css, /\.color-group-fields\s*\{\s*display:\s*flex;\s*flex-direction:\s*column/);
  const app = read('js/app.js');
  assert.match(app, /class=\"color-hex-input\" type=\"text\" data-color-text/);
  assert.doesNotMatch(app, /data-color-picker/);
  assert.match(css, /\.moment-comment-form input, \.moment-comment-reply-form input[\s\S]*?font-size:\s*16px/);
  assert.ok(css.includes('.chat-bubble, .is-mine .chat-bubble'));
});

test('4.0 preserves existing local storage identifiers and defaults new sentence composition to off', async () => {
  const config = await import('../js/config.js');
  const defaults = config.createDefaultState();
  assert.equal(config.STORAGE.database, 'Icemist2');
  assert.equal(config.STORAGE.rootKey, 'app-state');
  assert.equal(config.STORAGE.localPrefix, 'icemist2:');
  assert.equal(defaults.settings.multiCardReplyEnabled, false);
  assert.equal(defaults.profile.startDate, '2021-06-28');
});
