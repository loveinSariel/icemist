import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Moments comments are always rendered inline and clicking comment text selects reply target', () => {
  const source = read('../js/modules/social.js');
  assert.match(source, /const commentHTML = `<div class="moment-comments">/);
  assert.match(source, /data-moment-comment-target=/);
  assert.match(source, /activeReplyTarget = \{ postId, commentId, author:/);
  assert.doesNotMatch(source, /data-moment-comment-reply-form/);
  assert.doesNotMatch(source, /data-moment-reply=/);
});

test('Messages, Moments, diaries, and letters expose deletion paths', () => {
  const chat = read('../js/modules/chat.js');
  const social = read('../js/modules/social.js');
  assert.match(chat, /data-delete-message=/);
  assert.match(chat, /draft\.data\.messages = \(draft\.data\.messages \|\| \[\]\)\.filter/);
  assert.match(social, /data-moment-delete=/);
  assert.match(social, /data-diary-delete=/);
  assert.match(social, /data-envelope-delete=/);
  assert.match(social, /data-letter-detail-delete=/);
  assert.match(social, /删除这封齐司礼寄来的信件吗/);
});

test('Default UI and adjustable font range are enlarged while legacy 16px defaults migrate once', () => {
  const config = read('../js/config.js');
  const html = read('../index.html');
  const state = read('../js/core/state.js');
  const css = read('../css/app.css');
  assert.match(config, /fontSize: 18/);
  assert.match(html, /id="setting-font-size"[^>]*min="14" max="24"/);
  assert.match(state, /uiFontSize18/);
  assert.match(css, /\.chat-bubble \{ font-size: 16px/);
});
