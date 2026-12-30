import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const chat = read('js/modules/chat.js');
const social = read('js/modules/social.js');
const config = read('js/config.js');
const state = read('js/core/state.js');
const app = read('js/app.js');
const html = read('index.html');
const css = read('css/app.css');

test('phone-first chat bubbles keep sender alignment independent from content width', () => {
  assert.match(css, /\.chat-message\s*\{[^}]*width:\s*100%/);
  assert.match(css, /\.chat-message\.is-mine\s*\{[^}]*flex-direction:\s*row-reverse/);
  assert.match(css, /\.chat-message\.is-partner\s*\{[^}]*flex-direction:\s*row/);
  assert.match(css, /\.chat-message-body\s*\{[^}]*width:\s*fit-content/);
  assert.match(css, /\.chat-bubble\s*\{[^}]*width:\s*fit-content/);
  assert.match(chat, /class="chat-message-meta"><span>/);
  assert.match(chat, /activeBadge\}\$\{questionnaireHTML/);
});

test('active message badge is rendered inside the bubble and can be customized', () => {
  assert.match(chat, /activeMessageBadgeEnabled/);
  assert.match(chat, /activeMessageBadgeIcon/);
  assert.match(chat, /data-setting-text="activeMessageBadge"/);
  assert.match(chat, /data-setting-select="activeMessageBadgeIcon"/);
});

test('appearance chat background, avatar and bubble settings share one tab', () => {
  assert.match(html, /data-pref-tab="chat-interface">聊天界面/);
  assert.equal((html.match(/data-pref-pane="chat-interface"/g) || []).length, 1);
  assert.match(app, /color-preview-chip/);
  assert.match(app, /data-color-preview/);
  assert.match(css, /#theme-fields \.color-field\s*\{\s*display:grid;\s*grid-template-columns:minmax\(0,1fr\) 34px minmax\(112px,132px\)/);
});

test('Milk-style library has atmosphere categories, dual poke owners, edit and duplicate-safe import/export', () => {
  for (const token of ['data-library-main-tab="replies"','data-library-main-tab="vibe"','data-library-main-tab="notice"','data-vibe-tab="pokes"','data-vibe-tab="statuses"','data-vibe-tab="mottos"','data-vibe-tab="openingLines"','data-poke-owner="me"','data-poke-owner="partner"','data-edit-entry','data-export-library','data-import-library-trigger']) assert.ok(chat.includes(token), token);
  assert.match(config, /myPokes:\s*\[\]/);
  assert.match(config, /myPokes:\s*\{\}/);
  assert.match(chat, /libraries\.myPokes/);
  assert.match(chat, /normalizedDuplicateKey\(entry\.text\)/);
});

test('partner replies independently to comments on partner-authored moments', () => {
  assert.match(social, /schedulePartnerPostCommentReply\(postId, createdCommentId\)/);
  assert.match(social, /post\.author === 'partner'/);
  assert.match(social, /partnerPostCommentReplyProbability/);
  assert.match(chat, /partnerPostCommentReplyDelayMin/);
  assert.match(chat, /partnerPostCommentReplyDelayMax/);
});

test('outgoing call is partner-decided, incoming call remains user-decided, and mini call is draggable', () => {
  assert.match(chat, /outgoingCallAnswerProbability/);
  assert.match(chat, /voiceCallDecisionTimer/);
  assert.match(chat, /正在呼叫齐司礼/);
  assert.match(chat, /data-call-hangup>取消呼叫/);
  assert.doesNotMatch(chat, /data-call-partner-answer|data-call-partner-reject/);
  assert.match(chat, /data-call-answer/);
  assert.match(chat, /data-call-reject/);
  assert.match(chat, /bindCallPillDrag/);
  assert.match(css, /voice-call-pill\s*\{[^}]*touch-action:\s*none/);
  assert.match(css, /voice-call-overlay\.is-minimized \.voice-call-window/);
});

test('bilateral poke text pools are independent and partner auto-poke is opt-in', () => {
  assert.match(config, /partnerPokeEnabled:\s*false/);
  assert.match(chat, /data-chat-setting="partnerPokeEnabled"/);
  assert.match(chat, /data-send-my-poke/);
  assert.match(chat, /addMessage\('me', card\.text, '', \{ isPoke: true \}\)/);
  assert.match(chat, /addMessage\('partner', card\.text, '', \{ isPoke: true \}\)/);
  assert.match(state, /normalized\.settings\.partnerPokeIntervalMinutes/);
});

test('Moments now has separate interaction delays, like-back, multi-card and post scheduling controls', () => {
  for (const token of ['partnerMomentLikeDelayMin','partnerMomentLikeDelayMax','partnerMomentCommentDelayMin','partnerMomentCommentDelayMax','partnerMomentLikeBackProbability','partnerMomentCommentMultiCardProbability','partnerMomentCommentMaxCards','partnerMomentImageProbability','partnerPostCommentReplyDelayMin','partnerPostCommentReplyDelayMax']) assert.ok(chat.includes(token) || social.includes(token), token);
  for (const token of ['postProbability','dailyMax','cooldownMinutes','intervalMinMinutes','intervalMaxMinutes','useKaomoji','useEmoji','useStickers','useImages']) assert.ok(config.includes(token), token);
  assert.match(chat, /activityDailyCounts\.moments/);
  assert.match(chat, /momentActivityProbability\('postProbability'/);
  assert.match(social, /likedByPartner/);
  assert.match(social, /partnerMomentCommentMultiCardProbability/);
  assert.match(social, /data-reply-author-type/);
  assert.match(social, /replyTarget\.replyAuthorType === 'partner'/);
});

test('message retract settings appear once and no color picker remains in appearance controls', () => {
  assert.equal((chat.match(/<h3>消息撤回<\/h3>/g) || []).length, 1);
  assert.doesNotMatch(html + app, /type="color"/);
  assert.match(html, /data-action="open-my-poke"/);
  assert.match(html, /id="library-dialog"/);
  assert.match(chat, /window.addEventListener\('icemist:open-library'/);
  assert.match(chat, /libraryDialog\.showModal\(\)/);
  assert.match(chat, /data-library-close/);
  assert.equal((html.match(/id="library-content"/g) || []).length, 1, 'library content ID must be unique');
  assert.doesNotMatch(chat, /data-chat-settings-tab="cards"/);
  assert.match(html, /data-settings-open="library"/);
});

test('state normalization keeps legacy message and partner-poke data while adding user poke pool', async () => {
  const { createDefaultState } = await import('../js/config.js');
  const { normalizeState } = await import('../js/core/state.js');
  const previous = createDefaultState();
  previous.data.messages.push({ id: 'legacy-message', sender: 'partner', text: '保留这条记录', createdAt: 123 });
  previous.libraries.pokes.push({ id: 'legacy-partner-poke', text: '轻轻拍了拍你', group: '日常' });
  const normalized = normalizeState(previous);
  assert.equal(normalized.data.messages[0].id, 'legacy-message');
  assert.equal(normalized.libraries.pokes[0].id, 'legacy-partner-poke');
  assert.deepEqual(normalized.libraries.myPokes, []);
  assert.equal(normalized.settings.partnerActivities.moments.postProbability, 40);
});
