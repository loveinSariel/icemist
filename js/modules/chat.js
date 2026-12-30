import { state } from '../core/state.js';
import { router } from '../core/router.js';
import {
  publishPartnerMoment,
  addPartnerDiaryEntry,
  receivePartnerLetter
} from './social.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const makeId = prefix => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const LIBRARY_LABELS = {
  replies: '主字卡（普通回复、主动消息、朋友圈、日记、来信共用）',
  pokes: '拍一拍字卡',
  statuses: '对方状态字卡',
  emoji: 'Emoji 素材',
  stickers: '图片表情包'
};
const LIBRARY_ALIASES = { moments: 'replies', diary: 'replies', letters: 'replies' };
const canonicalLibraryType = type => LIBRARY_ALIASES[type] || type;
const ACTIVITY_LABELS = { moments: '朋友圈', diary: '日记', letters: '来信' };
const STOP_WORDS = new Set(['然后', '就是', '因为', '所以', '但是', '如果', '这个', '那个', '我们', '你们', '他们', '自己', '没有', '不是', '一个', '可以', '什么', '怎么', '今天', '明天', '昨天', '真的', '觉得', '还是', '已经', '一下', '一些', '时候', '现在', '喜欢', '不是', '不会']);

let automationTimer = null;
let activeToolSearchResults = [];
let composerWasFocused = false;
let activeLibraryMainTab = 'replies';
let activeLibraryVibeTab = 'pokes';
let activePokeOwner = 'partner';
let activeLibrarySearch = '';
let activeLibraryGroup = 'all';
let pendingQuote = null;

function toast(message) {
  const region = $('#toast-region');
  if (!region) return;
  const item = document.createElement('div');
  item.className = 'toast';
  item.textContent = message;
  region.replaceChildren(item);
  window.setTimeout(() => { if (item.isConnected) item.remove(); }, 2600);
}

function formatMessageTime(stamp) {
  const date = new Date(stamp);
  if (Number.isNaN(date.getTime())) return '';
  const format = state.get('settings.timeFormat') || 'HH:mm';
  if (format === 'hh:mm A') {
    return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: true }).format(date);
  }
  if (format === 'MM/DD HH:mm') {
    return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  }
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

function avatarHTML(source, fallback) {
  return source
    ? `<img src="${escapeHTML(source)}" alt="">`
    : `<span>${escapeHTML(String(fallback || '齐').slice(0, 1))}</span>`;
}

function favoriteMessageIds() {
  const values = state.get('data.favorites') || [];
  return new Set(values.map(item => typeof item === 'string' ? item : item?.messageId).filter(Boolean));
}

export function questionnaireMarkup(questionnaire) {
  if (!questionnaire || !Array.isArray(questionnaire.questions)) return '';
  const questions = questionnaire.questions;
  const answered = questions.filter(question => question.answered).length;
  const completed = questionnaire.status === 'done' || (questions.length > 0 && answered === questions.length);
  const questionMarkup = questions.map((question, index) => {
    const title = `<p class="questionnaire-question-title">${escapeHTML(question.question || '')}</p>`;
    if (question.type === 'text') {
      const answer = String(question.answerText ?? question.answer ?? '');
      const answerMarkup = answer.trim()
        ? `<div class="questionnaire-text-answer">${escapeHTML(answer).replace(/\n/g, '<br>')}</div>`
        : `<div class="questionnaire-text-answer is-empty">${question.answered ? '没有可用字卡' : '等待作答'}</div>`;
      return `<section class="questionnaire-question is-text-question"><span class="questionnaire-question-index">问题 ${index + 1}</span>${title}${answerMarkup}</section>`;
    }
    const picked = new Set(question.pickedOptionIds || []);
    const options = (question.options || []).map((option, optionIndex) => {
      const optionId = option.id || `${question.id || index}-option-${optionIndex}`;
      const selected = picked.has(optionId) || (!picked.size && (question.pickedLabels || []).includes(option.label));
      return `<div class="questionnaire-option ${selected ? 'is-selected' : ''}"><span class="questionnaire-option-indicator" aria-hidden="true">${selected ? '●' : '○'}</span><span>${escapeHTML(option.label)}</span></div>`;
    }).join('');
    return `<section class="questionnaire-question"><span class="questionnaire-question-index">问题 ${index + 1}</span>${title}<div class="questionnaire-options">${options}</div></section>`;
  }).join('');
  return `<div class="chat-questionnaire" aria-label="问卷"><div class="chat-questionnaire-heading"><strong>问卷</strong><span>${completed ? '已完成' : `已回答 ${answered}/${questions.length}`}</span></div>${questionMarkup}</div>`;
}

function messageQuoteType(message) {
  if (message?.callRecord) return '通话记录';
  if (message?.questionnaire) return '问卷';
  if (message?.image) return message.isSticker ? '表情包' : '图片';
  if (message?.text) return '文字';
  return '消息';
}

function messageQuotePreview(message) {
  if (!message) return '原消息不可用';
  if (message.retracted) return String(message.originalText || message.text || '已撤回的消息').slice(0, 120);
  if (message.callRecord) return `${message.callRecord.direction === 'incoming' ? '齐司礼来电' : '语音通话'} · ${message.callRecord.note || '通话记录'}`;
  if (message.questionnaire) return '问卷';
  if (message.image) return message.isSticker ? '[表情包]' : '[图片]';
  return String(message.text || '[消息]').replace(/\s+/g, ' ').slice(0, 120);
}

function createQuoteSnapshot(message) {
  if (!message?.id) return null;
  const profile = state.get('profile') || {};
  return {
    messageId: String(message.id),
    sender: message.sender || 'system',
    senderName: message.sender === 'me' ? (profile.myName || '我') : message.sender === 'partner' ? (profile.partnerName || '齐司礼') : '系统',
    type: messageQuoteType(message),
    preview: messageQuotePreview(message)
  };
}

function renderComposerQuote() {
  const host = $('#chat-compose-quote');
  if (!host) return;
  if (!pendingQuote) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  host.hidden = false;
  host.innerHTML = `<div class="chat-compose-quote-copy"><strong>引用${escapeHTML(pendingQuote.senderName)}</strong><span>${escapeHTML(pendingQuote.preview)}</span></div><button type="button" class="chat-compose-quote-cancel" data-cancel-quote aria-label="取消引用">×</button>`;
}

function quoteMarkup(quote) {
  if (!quote) return '';
  return `<button type="button" class="chat-quote-card" data-quote-target="${escapeHTML(quote.messageId)}"><span class="chat-quote-sender">${escapeHTML(quote.senderName || (quote.sender === 'me' ? '我' : '齐司礼'))}</span><span class="chat-quote-preview">${escapeHTML(quote.preview || '消息')}</span></button>`;
}

export function renderChat() {
  const root = $('#chat-message-list');
  if (!root) return;
  const messages = state.get('data.messages') || [];
  const profile = state.get('profile') || {};
  const favorites = favoriteMessageIds();
  const appearance = state.get('appearance') || {};
  const myFrame = ['mint', 'gold', 'flower'].includes(appearance.myAvatarFrame) ? `avatar-frame-${appearance.myAvatarFrame}` : '';
  const partnerFrame = ['mint', 'gold', 'flower'].includes(appearance.partnerAvatarFrame) ? `avatar-frame-${appearance.partnerAvatarFrame}` : '';
  const avatarsEnabled = appearance.chatAvatarEnabled !== false;
  const avatarsAlwaysVisible = appearance.chatAvatarAlwaysVisible !== false;
  let previousRenderedSender = null;

  if (!messages.length) {
    root.innerHTML = `<div class="chat-empty"><span>♡</span><strong>留一条消息给${escapeHTML(profile.partnerName || '齐司礼')}</strong><p>从一句简单的问候开始吧。</p></div>`;
    return;
  }

  const wasAtBottom = root.dataset.initialized !== 'true' || root.scrollHeight - root.scrollTop - root.clientHeight < 100;
  const previousScrollTop = root.scrollTop;
  let previousDay = '';
  const markup = [];
  for (const message of messages) {
    const date = new Date(message.createdAt || Date.now());
    const dayKey = Number.isNaN(date.getTime()) ? '' : `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
    if (dayKey && dayKey !== previousDay) {
      previousDay = dayKey;
      const today = new Date();
      const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
      const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
      const label = sameDay(date, today) ? '今天' : sameDay(date, yesterday) ? '昨天' : new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(date);
      markup.push(`<div class="chat-day-divider"><span>${label}</span></div>`);
    }
    if (message.callRecord) {
      const record = message.callRecord;
      const statusLabel = ({ connected: '已接听', partner_rejected: '对方已拒绝', cancelled: '已取消呼叫', no_answer: '未接听', user_rejected: '已拒绝来电', timeout: '超时结束' })[record.status] || '通话结束';
      const duration = record.durationSeconds ? ` · ${String(Math.floor(record.durationSeconds / 60)).padStart(2, '0')}:${String(record.durationSeconds % 60).padStart(2, '0')}` : '';
      const callQuote = quoteMarkup(message.replyTo);
      markup.push(`<div class="chat-call-record-shell" data-call-message="${escapeHTML(message.id)}" data-message-id="${escapeHTML(message.id)}"><div class="message-action-menu" hidden><button type="button" class="message-reply" data-reply-message="${escapeHTML(message.id)}">引用回复</button><button type="button" class="message-delete" data-delete-message="${escapeHTML(message.id)}">删除</button></div>${callQuote}<div class="chat-call-record" tabindex="0" role="button" aria-label="通话记录，点击显示操作"><span class="chat-call-record-icon">${record.status === 'connected' ? '☎' : '⌁'}</span><span><strong>${escapeHTML(record.direction === 'incoming' ? '齐司礼来电' : '语音通话')} · ${statusLabel}</strong><small>${escapeHTML(record.note || '语音通话')}${duration}</small></span><time>${formatMessageTime(message.createdAt)}</time></div></div>`);
      continue;
    }
    const mine = message.sender === 'me';
    const firstFromSender = previousRenderedSender !== message.sender;
    previousRenderedSender = message.sender;
    const avatarHidden = !avatarsEnabled || (!avatarsAlwaysVisible && !firstFromSender);
    const face = mine ? profile.myAvatar : profile.partnerAvatar;
    const name = mine ? profile.myName : profile.partnerName;
    const isFavorite = favorites.has(message.id);
    const questionnaireHTML = mine && message.questionnaire ? questionnaireMarkup(message.questionnaire) : '';
    const textHTML = message.text ? `<p>${escapeHTML(message.text).replace(/\n/g, '<br>')}</p>` : '';
    const imageHTML = message.image ? `<img class="chat-inline-image ${message.isSticker ? 'chat-sticker-image' : ''}" src="${escapeHTML(message.image)}" alt="${message.isSticker ? '表情包' : '聊天图片'}" loading="lazy">` : '';
    const activeBadge = !mine && message.isActiveMessage && state.get('settings.activeMessageBadgeEnabled') !== false ? `<span class="active-message-badge"><span class="active-message-badge-icon">${escapeHTML(state.get('settings.activeMessageBadgeIcon') || '♥')}</span>${escapeHTML(state.get('settings.activeMessageBadge') || '主动消息')}</span>` : '';
    const readText = mine ? ` · ${message.read ? '已读' : '已发送'}` : '';
    const quoteHTML = quoteMarkup(message.replyTo);
    const bubbleContent = `${quoteHTML}${message.retracted
      ? `<button type="button" class="retracted-message-label" data-retraction-toggle="${escapeHTML(message.id)}">齐司礼撤回了一条消息</button><p class="retracted-message-original" data-retraction-original="${escapeHTML(message.id)}" hidden>${escapeHTML(message.originalText || '')}</p>`
      : `${activeBadge}${questionnaireHTML}${imageHTML}${textHTML}`}`;
    const actionButtons = `<div class="message-action-menu" hidden><button type="button" class="message-reply" data-reply-message="${escapeHTML(message.id)}">引用回复</button>${!mine && !message.retracted ? `<button type="button" class="message-favorite ${isFavorite ? 'is-active' : ''}" data-favorite-message="${escapeHTML(message.id)}">${isFavorite ? '取消收藏' : '收藏'}</button>` : mine ? `<button type="button" class="message-edit" data-edit-message="${escapeHTML(message.id)}">编辑</button>` : ''}<button type="button" class="message-delete" data-delete-message="${escapeHTML(message.id)}">删除</button></div>`;
    markup.push(`<article class="chat-message ${mine ? 'is-mine' : 'is-partner'} ${avatarHidden ? 'is-avatar-hidden' : ''} ${message.isPoke ? 'is-poke-message' : ''} ${message.retracted ? 'is-retracted' : ''}" data-message-id="${escapeHTML(message.id)}">
      <div class="chat-avatar ${mine ? myFrame : partnerFrame}">${avatarHTML(face, name || (mine ? '我' : '齐'))}</div>
      <div class="chat-message-body">
        ${actionButtons}
        <div class="chat-bubble" tabindex="0" aria-label="消息内容，点击显示操作">${bubbleContent}</div>
        <div class="chat-message-meta"><span>${formatMessageTime(message.createdAt)}${readText}</span></div>
      </div>
    </article>`);
  }
  root.innerHTML = markup.join('');
  root.dataset.initialized = 'true';
  root.scrollTop = wasAtBottom ? root.scrollHeight : previousScrollTop;
}

async function addMessage(sender, text, image = '', metadata = {}) {
  const content = String(text || '').trim();
  if (!content && !image && !metadata.questionnaire) return null;
  const messageId = metadata.id || makeId('msg');
  await state.update(draft => {
    draft.data.messages ??= [];
    const replyTo = metadata.replyTo ? structuredClone(metadata.replyTo) : sender === 'me' && pendingQuote ? structuredClone(pendingQuote) : null;
    draft.data.messages.push({ id: messageId, sender, text: content, image, questionnaire: metadata.questionnaire ? structuredClone(metadata.questionnaire) : null, isSticker: Boolean(metadata.isSticker), isPoke: Boolean(metadata.isPoke), isActiveMessage: Boolean(metadata.isActiveMessage), ...(replyTo ? { replyTo } : {}), createdAt: Date.now(), read: sender === 'partner' });
    if (sender === 'partner' && draft.settings.readReceiptsEnabled !== false) {
      draft.data.messages.forEach(message => { if (message.sender === 'me' && !message.read) message.read = true; });
    }
    if (draft.data.messages.length > 5000) draft.data.messages.splice(0, draft.data.messages.length - 5000);
  });
  if (sender === 'me' && pendingQuote) { pendingQuote = null; renderComposerQuote(); }
  return { id: messageId };
}

function showTyping(show) {
  const indicator = $('#chat-typing-indicator');
  if (!indicator) return;
  indicator.hidden = !show;
  if (show) $('#chat-message-list')?.scrollTo({ top: $('#chat-message-list').scrollHeight, behavior: 'smooth' });
}

function groupNames(items) {
  return [...new Set((items || []).map(item => String(item.group || '').trim() || '__ungrouped'))];
}

function weightFor(type, group) {
  const all = state.get(`weights.${type}`) || {};
  const raw = all[group] ?? all[group === '__ungrouped' ? 'ungrouped' : group];
  if (typeof raw === 'number') return { weight: Math.max(0, raw), disabled: false };
  return { weight: Math.max(0, Number(raw?.weight) || 0), disabled: Boolean(raw?.disabled) };
}

export function drawWeightedItem(type, random = Math.random) {
  type = canonicalLibraryType(type);
  const items = (state.get(`libraries.${type}`) || []).filter(item => item.enabled !== false && !item.blocked && String(item.text || '').trim());
  const groups = groupNames(items).filter(group => !weightFor(type, group).disabled);
  if (!items.length || !groups.length) return null;
  let weights = groups.map(group => weightFor(type, group).weight);
  if (weights.every(weight => weight <= 0)) weights = groups.map(() => 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let pick = random() * total;
  let chosenGroup = groups[groups.length - 1];
  for (let index = 0; index < groups.length; index += 1) {
    pick -= weights[index];
    if (pick < 0) { chosenGroup = groups[index]; break; }
  }
  const candidates = items.filter(item => (String(item.group || '').trim() || '__ungrouped') === chosenGroup);
  if (!candidates.length) return null;
  return candidates[Math.floor(random() * candidates.length)];
}

function drawWeightedItems(type, count) {
  type = canonicalLibraryType(type);
  const pool = (state.get(`libraries.${type}`) || []).filter(item => item.enabled !== false && !item.blocked && String(item.text || '').trim()).slice();
  const chosen = [];
  const wanted = Math.min(Math.max(1, Number(count) || 1), pool.length);
  while (chosen.length < wanted) {
    const groups = groupNames(pool).filter(group => !weightFor(type, group).disabled);
    if (!groups.length) break;
    let weights = groups.map(group => weightFor(type, group).weight);
    if (weights.every(weight => weight <= 0)) weights = groups.map(() => 1);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let pick = Math.random() * total;
    let group = groups[groups.length - 1];
    for (let index = 0; index < groups.length; index += 1) {
      pick -= weights[index];
      if (pick < 0) { group = groups[index]; break; }
    }
    const candidates = pool.filter(item => (String(item.group || '').trim() || '__ungrouped') === group);
    if (!candidates.length) break;
    const item = candidates[Math.floor(Math.random() * candidates.length)];
    chosen.push(item);
    const pickedIndex = pool.indexOf(item);
    if (pickedIndex >= 0) pool.splice(pickedIndex, 1);
  }
  return chosen;
}

export function composeLibraryText(type, count = 1) {
  type = canonicalLibraryType(type);
  return drawWeightedItems(type, count).map(item => String(item.text || '').trim()).filter(Boolean).join('\n');
}

async function chooseAvailable(type) {
  const items = (state.get(`libraries.${type}`) || []).filter(item => !item.blocked && item.enabled !== false && (item.text || item.image));
  return items.length ? items[Math.floor(Math.random() * items.length)] : null;
}

function schedulePartnerRetraction(messageId, active = false) {
  const settings = state.get('settings') || {};
  if (settings.retractEnabled === false) return;
  const probability = Math.max(0, Math.min(100, Number(settings.retractProbability ?? 25)));
  if (Math.random() * 100 >= probability) return;
  const delay = 1000 + Math.floor(Math.random() * 2001);
  window.setTimeout(async () => {
    const messages = state.get('data.messages') || [];
    const latest = messages[messages.length - 1];
    const target = messages.find(item => item.id === messageId);
    if (!target || target.sender !== 'partner' || target.retracted || latest?.id !== messageId) return;
    const originalText = String(target.text || '');
    if (!originalText) return;
    await state.update(draft => {
      const item = (draft.data.messages || []).find(entry => entry.id === messageId);
      if (item && item.sender === 'partner' && !item.retracted) {
        item.retracted = true;
        item.originalText = originalText;
        item.retractedAt = Date.now();
      }
    });
    const resendSettings = state.get('settings') || {};
    if (resendSettings.retractResendEnabled !== false && Math.random() * 100 < Math.max(0, Math.min(100, Number(resendSettings.retractResendProbability ?? 35)))) {
      const replacement = composeLibraryText('replies', 1);
      if (replacement) await addMessage('partner', replacement, '', { isActiveMessage: active });
    }
  }, delay);
}

async function addPartnerGeneratedMessage(text, { active = false, replyTo = null } = {}) {
  let content = String(text || '').trim();
  if (!content) return;
  const emojiChance = Math.max(0, Math.min(100, Number(state.get('settings.emojiProbability')) || 0));
  if (Math.random() * 100 < emojiChance) {
    const emoji = await chooseAvailable('emoji');
    if (emoji?.text) content = `${content} ${emoji.text}`;
  }
  const created = await addMessage('partner', content, '', { isActiveMessage: active, ...(replyTo ? { replyTo } : {}) });
  if (created?.id) schedulePartnerRetraction(created.id, active);
  const stickerChance = Math.max(0, Math.min(100, Number(state.get('settings.stickerProbability')) || 0));
  if (Math.random() * 100 < stickerChance) {
    const sticker = await chooseAvailable('stickers');
    if (sticker?.image) await addMessage('partner', '', sticker.image, { isSticker: true, isActiveMessage: active });
  }
}

function composePassiveReply() {
  const settings = state.get('settings') || {};
  const useMulti = settings.multiCardReplyEnabled && Math.random() * 100 < Math.max(0, Math.min(100, Number(settings.multiCardReplyProbability) || 0));
  if (!useMulti) return composeLibraryText('replies', 1);
  const min = Math.max(2, Math.min(10, Number(settings.multiCardReplyMin) || 2));
  const max = Math.max(min, Math.min(10, Number(settings.multiCardReplyMax) || 3));
  const count = min + Math.floor(Math.random() * (max - min + 1));
  const parts = drawWeightedItems('replies', count).map(item => String(item.text || '').trim()).filter(Boolean);
  const joiner = settings.multiCardReplyJoiner || 'newline';
  if (joiner === 'space') return parts.join(' ');
  if (joiner === 'punctuation') {
    const punctuation = ['，', '。', '！', '？', '……', '——'];
    return parts.reduce((result, part, index) => result + (index ? punctuation[Math.floor(Math.random() * punctuation.length)] : '') + part, '');
  }
  return parts.join('\n');
}

function maybeAutoReply() {
  const settings = state.get('settings') || {};
  if (settings.autoReplyEnabled === false || !state.get('profile.partnerOnline')) return;
  if (!drawWeightedItem('replies')) return;
  const min = Math.max(0, Math.min(120, Number(settings.replyDelayMin ?? 0.05))) * 60000;
  const max = Math.max(min, Math.min(120, Number(settings.replyDelayMax ?? 0.12)) * 60000);
  const delay = min + Math.floor(Math.random() * (max - min + 1));
  if (settings.typingIndicatorEnabled !== false) showTyping(true);
  window.setTimeout(async () => {
    if (settings.typingIndicatorEnabled !== false) showTyping(false);
    const minCount = Math.max(1, Math.min(10, Number(settings.passiveReplyCountMin ?? 1) || 1));
    const maxCount = Math.max(minCount, Math.min(10, Number(settings.passiveReplyCountMax ?? 2) || 2));
    const count = minCount + Math.floor(Math.random() * (maxCount - minCount + 1));
    const latestUserMessage = [...(state.get('data.messages') || [])].reverse().find(message => message.sender === 'me');
    const replyTarget = latestUserMessage ? createQuoteSnapshot(latestUserMessage) : null;
    for (let index = 0; index < count; index += 1) {
      const answer = composePassiveReply();
      if (answer) await addPartnerGeneratedMessage(answer, { replyTo: index === 0 ? replyTarget : null });
      if (index < count - 1) await new Promise(resolve => window.setTimeout(resolve, 180));
    }
  }, delay);
}

export function parseBatchQuestions(raw, globalMaxPick = 3) {
  const questions = [];
  let current = null;
  for (const rawLine of String(raw || '').replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = line.match(/^【(.+)】$/);
    if (heading) {
      let title = heading[1].trim();
      let type = 'single';
      let maxPick = globalMaxPick;
      const multi = title.match(/[（(]多选(?:[·.\-\s]*最多?(\d+))?[）)]/);
      if (multi) {
        type = 'multiple';
        if (multi[1]) maxPick = Math.max(2, Math.min(6, Number(multi[1])));
        title = title.replace(/[（(]多选(?:[·.\-\s]*最多?\d+)?[）)]/g, '').trim();
      }
      current = { id: makeId('question'), question: title, type, maxPick, options: [], answer: '', answerText: '', pickedOptionIds: [], pickedLabels: [], answered: false };
      questions.push(current);
    } else if (current) {
      if (['-', '—', '--', '－'].includes(line)) {
        current.type = 'text';
        current.options = [];
      } else if (current.type !== 'text') {
        // Choice answers must be the option itself; legacy "label~reply" suffixes are ignored.
        const label = line.split('~', 1)[0].trim();
        if (label) current.options.push({ id: makeId('option'), label });
      }
    }
  }
  return questions.filter(question => question.question).map(question => ({
    ...question,
    invalid: question.type !== 'text' && question.options.length < 2
  }));
}

function randomSubset(items, count) {
  const pool = items.slice();
  const output = [];
  while (pool.length && output.length < count) output.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return output;
}

/** Draw uniformly from every available Main Card, without consulting group weights. */
export function drawUniformMainCard(random = Math.random) {
  const available = (state.get('libraries.replies') || []).filter(item =>
    item && item.enabled !== false && !item.blocked && String(item.text || '').trim()
  );
  if (!available.length) return null;
  const index = Math.min(available.length - 1, Math.max(0, Math.floor(random() * available.length)));
  return available[index];
}

export function createAnswer(question, globalMax = 3) {
  if (question.type === 'text') {
    const card = drawUniformMainCard();
    return { answerText: card ? String(card.text) : '', pickedOptionIds: [], pickedLabels: [] };
  }
  if (question.type === 'single') {
    const chosen = question.options[Math.floor(Math.random() * question.options.length)];
    return { answerText: '', pickedOptionIds: [chosen.id], pickedLabels: [chosen.label] };
  }
  const max = Math.max(1, Math.min(question.maxPick || globalMax, question.options.length));
  const chosen = randomSubset(question.options, 1 + Math.floor(Math.random() * max));
  return { answerText: '', pickedOptionIds: chosen.map(item => item.id), pickedLabels: chosen.map(item => item.label) };
}

function questionnaireSnapshot(record) {
  return {
    id: record.id,
    status: record.status,
    questions: record.questions.map(question => ({
      id: question.id,
      question: question.question,
      type: question.type,
      options: (question.options || []).map(option => ({ id: option.id, label: option.label })),
      answerText: question.answerText || '',
      pickedOptionIds: question.pickedOptionIds || [],
      pickedLabels: question.pickedLabels || [],
      answered: Boolean(question.answered)
    }))
  };
}

async function persistQuestionnaire(record) {
  await state.update(draft => {
    draft.data.qnaHistory ??= [];
    const historyItem = draft.data.qnaHistory.find(item => item.id === record.id);
    if (historyItem) Object.assign(historyItem, structuredClone(record));
    const message = draft.data.messages.find(item => item.id === record.messageId);
    if (message) message.questionnaire = questionnaireSnapshot(record);
  });
}

async function answerOneQuestion(record, question) {
  if (question.answered) return;
  const result = createAnswer(question, record.settings?.maxPick || 3);
  question.answerText = result.answerText;
  question.pickedOptionIds = result.pickedOptionIds;
  question.pickedLabels = result.pickedLabels;
  // Keep a simple legacy-compatible value for the history list; the visible UI uses the structured fields.
  question.answer = question.type === 'text' ? result.answerText : result.pickedLabels.join('、');
  question.answered = true;
  question.answeredAt = Date.now();
  await persistQuestionnaire(record);
}

function runBatch(record) {
  const start = Date.now();
  const settings = record.settings || {};
  const deadline = settings.submitAfterMinutes > 0 ? start + settings.submitAfterMinutes * 60000 : null;
  const pending = record.questions.filter(question => !question.answered);
  const perStep = Math.max(900, Math.min(2600, Math.floor(16000 / Math.max(1, pending.length))));
  let finished = false;
  let earlyTimer = null;
  let hardTimer = null;
  let stepTimer = null;

  const finish = async early => {
    if (finished) return;
    finished = true;
    if (earlyTimer) window.clearInterval(earlyTimer);
    if (hardTimer) window.clearTimeout(hardTimer);
    if (stepTimer) window.clearTimeout(stepTimer);
    for (const question of record.questions) {
      if (!question.answered) await answerOneQuestion(record, question);
    }
    record.status = 'done';
    record.finishedAt = Date.now();
    record.earlySubmitted = Boolean(early);
    await persistQuestionnaire(record);
  };

  let index = 0;
  const tick = async () => {
    if (finished) return;
    if (deadline && Date.now() >= deadline) { await finish(false); return; }
    if (index >= pending.length) { await finish(false); return; }
    await answerOneQuestion(record, pending[index++]);
    if (index < pending.length) {
      stepTimer = window.setTimeout(tick, perStep + Math.floor(Math.random() * 500));
    } else await finish(false);
  };

  if (deadline && deadline <= Date.now()) { void finish(false); return; }
  earlyTimer = window.setInterval(async () => {
    if (finished) return;
    if (deadline && Date.now() >= deadline) { window.clearInterval(earlyTimer); await finish(false); return; }
    if (Math.random() * 100 < Math.max(0, Math.min(100, settings.earlyChance ?? 10))) {
      window.clearInterval(earlyTimer);
      await finish(true);
    }
  }, 30000);
  hardTimer = window.setTimeout(() => {
    if (!finished) { window.clearInterval(earlyTimer); void finish(false); }
  }, deadline ? Math.max(0, deadline - Date.now()) : Math.max(30000, pending.length * 3200));
  void tick();
}

function showQna() {
  const dialog = $('#qna-dialog');
  $('#qna-content').innerHTML = `<div class="qna-mode-switch"><button type="button" class="soft-button is-selected" data-qna-mode="single">单条提问</button><button type="button" class="soft-button" data-qna-mode="batch">批量问卷</button></div>
    <div id="qna-single-fields"><label class="field-label" for="qna-question">想问他什么？</label><textarea id="qna-question" name="question" class="text-input" rows="3" maxlength="300" placeholder="写下你想问的问题…"></textarea><label class="field-label" for="qna-kind">回答形式</label><select id="qna-kind" name="answerType" class="text-input"><option value="text">文字回复</option><option value="single">单选题</option><option value="multiple">多选题</option></select><div id="qna-options-wrap" hidden><label class="field-label" for="qna-options">选项（每行一项）</label><textarea id="qna-options" name="options" class="text-input" rows="4" placeholder="在\n不在\n想你\n没想"></textarea><label class="field-label" for="qna-max">多选最多选择数</label><input id="qna-max" name="maxPick" class="text-input" type="number" min="1" max="10" value="3"></div><label class="field-label" for="qna-delay">思考时间（分钟）</label><input id="qna-delay" name="delayMinutes" class="text-input" type="number" min="0.01" max="10" step="0.01" value="${Number(state.get('settings.qnaDelayMinutes') ?? 0.05)}"></div>
    <div id="qna-batch-fields" hidden><label class="field-label" for="qna-batch">问卷内容</label><textarea id="qna-batch" name="batchQuestions" class="text-input" rows="8" placeholder="【今晚想吃什么？】\n火锅\n烧烤\n寿司\n\n【周末安排（多选·最多2）】\n看电影\n散步\n\n【还有什么想说的吗？】\n-"></textarea><p class="muted-note">每道题以【题目】开头，下面逐行填写选项。文字回答题在题目下单独写一行「-」。支持单选、多选和字卡文字回答。</p><label class="field-label" for="qna-submit-minutes">交卷时间（分钟，0 表示不设限）</label><input id="qna-submit-minutes" name="submitMinutes" class="text-input" type="number" min="0" max="720" value="0"><label class="field-label" for="qna-early-rate">每 30 秒提前交卷概率（%）</label><input id="qna-early-rate" name="earlySubmitChance" class="text-input" type="number" min="0" max="100" step="5" value="10"><label class="field-label" for="qna-global-max">多选题默认最多选几个</label><input id="qna-global-max" name="defaultMaxPick" class="text-input" type="number" min="2" max="6" value="3"></div>
    <button type="button" class="soft-button" id="qna-history-button">查看问卷历史</button>`;

  const kind = $('#qna-kind');
  kind.addEventListener('change', () => { $('#qna-options-wrap').hidden = kind.value === 'text'; });
  $('#qna-content').querySelectorAll('[data-qna-mode]').forEach(button => button.addEventListener('click', () => {
    const batch = button.dataset.qnaMode === 'batch';
    $('#qna-content').querySelectorAll('[data-qna-mode]').forEach(item => item.classList.toggle('is-selected', item === button));
    $('#qna-single-fields').hidden = batch;
    $('#qna-batch-fields').hidden = !batch;
    $('#qna-submit').textContent = batch ? '发出问卷给齐司礼' : '发送问题';
  }));
  $('#qna-history-button').onclick = () => {
    const history = state.get('data.qnaHistory') || [];
    window.alert(history.length ? history.slice().reverse().map(item => `${new Date(item.createdAt).toLocaleString('zh-CN')} · ${item.type === 'batch' ? '批量问卷' : '单条提问'} · ${item.questions?.length || 1}题 · ${item.status === 'done' ? '已完成' : '已发送'}`).join('\n') : '还没有问卷记录。');
  };

  $('#qna-submit').onclick = async event => {
    event.preventDefault();
    const batch = !$('#qna-batch-fields').hidden;
    if (batch) {
      const questions = parseBatchQuestions($('#qna-batch').value, Number($('#qna-global-max').value) || 3);
      if (!questions.length) { window.alert('请先填写至少一道题目。'); return; }
      const invalid = questions.filter(question => question.invalid);
      if (invalid.length) { window.alert(`有 ${invalid.length} 道选择题的选项不足两个，请检查。`); return; }
      const record = {
        id: makeId('qna'), messageId: makeId('msg'), createdAt: Date.now(), type: 'batch', questions,
        settings: {
          maxPick: Math.max(2, Math.min(6, Number($('#qna-global-max').value) || 3)),
          earlyChance: Math.max(0, Math.min(100, Number($('#qna-early-rate').value) || 0)),
          submitAfterMinutes: Math.max(0, Math.min(720, Number($('#qna-submit-minutes').value) || 0))
        },
        status: 'pending'
      };
      await state.update(draft => { draft.data.qnaHistory.push(record); });
      await addMessage('me', '', '', { id: record.messageId, questionnaire: questionnaireSnapshot(record) });
      dialog.close();
      runBatch(record);
      return;
    }

    const questionText = $('#qna-question').value.trim();
    const type = kind.value;
    if (!questionText) { window.alert('先写下问题内容。'); return; }
    if (type === 'text') {
      const record = { id: makeId('qna'), createdAt: Date.now(), type: 'single', question: questionText, answerType: 'text', answer: '', delayMinutes: Math.max(0.01, Math.min(10, Number($('#qna-delay').value) || Number(state.get('settings.qnaDelayMinutes')) || 0.05)), status: 'pending' };
      await state.update(draft => { draft.data.qnaHistory.push(record); draft.settings.qnaDelayMinutes = record.delayMinutes; });
      await addMessage('me', questionText);
      dialog.close();
      if (state.get('settings.typingIndicatorEnabled') !== false) showTyping(true);
      window.setTimeout(async () => {
        showTyping(false);
        const card = drawUniformMainCard();
        if (card) {
          record.answer = String(card.text);
          record.status = 'done';
          record.finishedAt = Date.now();
          await state.update(draft => { const target = draft.data.qnaHistory.find(item => item.id === record.id); if (target) Object.assign(target, record); });
          const answerMessage = await addMessage('partner', record.answer);
          if (answerMessage?.id) schedulePartnerRetraction(answerMessage.id);
        } else {
          record.status = 'done'; record.answer = ''; record.finishedAt = Date.now();
          await state.update(draft => { const target = draft.data.qnaHistory.find(item => item.id === record.id); if (target) Object.assign(target, record); });
          toast('主字卡库暂时没有可用内容，添加字卡后即可使用文字回答。');
        }
      }, record.delayMinutes * 60000);
      return;
    }

    const options = $('#qna-options').value.split(/\n+/).map(item => item.trim()).filter(Boolean).map(label => ({ id: makeId('option'), label }));
    if (options.length < 2) { window.alert('选择题至少需要两个选项。'); return; }
    const question = {
      id: makeId('question'), question: questionText, type, maxPick: Math.max(1, Math.min(10, Number($('#qna-max').value) || 3)),
      options, answer: '', answerText: '', pickedOptionIds: [], pickedLabels: [], answered: false
    };
    const record = {
      id: makeId('qna'), messageId: makeId('msg'), createdAt: Date.now(), type: 'single', question: questionText,
      answerType: type, questions: [question], delayMinutes: Math.max(0.01, Math.min(10, Number($('#qna-delay').value) || Number(state.get('settings.qnaDelayMinutes')) || 0.05)), status: 'pending'
    };
    await state.update(draft => { draft.data.qnaHistory.push(record); draft.settings.qnaDelayMinutes = record.delayMinutes; });
    await addMessage('me', '', '', { id: record.messageId, questionnaire: questionnaireSnapshot(record) });
    dialog.close();
    if (state.get('settings.typingIndicatorEnabled') !== false) showTyping(true);
    window.setTimeout(async () => {
      showTyping(false);
      await answerOneQuestion(record, question);
      record.status = 'done';
      record.finishedAt = Date.now();
      await persistQuestionnaire(record);
    }, record.delayMinutes * 60000);
  };
  dialog.showModal();
}

function normalizedDuplicateKey(text) {
  return String(text || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function formatMinuteValue(value) {
  const minutes = Math.max(0, Number(value) || 0);
  const text = Number.isInteger(minutes) ? String(minutes) : String(Number(minutes.toFixed(2)));
  const secondsHint = minutes > 0 && minutes < 1 ? `（约 ${Math.round(minutes * 60)} 秒）` : '';
  return `${text} 分钟${secondsHint}`;
}

// A cubic curve gives short waits more physical slider travel on touch screens,
// while retaining the original minute values and their full supported range.
function minuteSliderPosition(value, max) {
  const upper = Math.max(0.01, Number(max) || 1);
  const ratio = Math.max(0, Math.min(1, (Number(value) || 0) / upper));
  return Math.round(Math.cbrt(ratio) * 1000);
}

function minuteSliderValue(input) {
  const min = Number(input.dataset.minuteMin ?? 0);
  const max = Number(input.dataset.minuteMax ?? 120);
  const step = Math.max(0.01, Number(input.dataset.minuteStep ?? 0.01));
  const ratio = Math.max(0, Math.min(1, Number(input.value) / 1000));
  const raw = max * ratio * ratio * ratio;
  const snapped = Math.round(raw / step) * step;
  return Number(Math.max(min, Math.min(max, snapped)).toFixed(2));
}

function selectChatSettingsTab(tab) {
  const content = $('#chat-settings-content');
  if (!content) return;
  const exists = content.querySelector(`[data-chat-settings-tab="${tab}"]`);
  if (!exists) return;
  content.querySelectorAll('[data-chat-settings-tab]').forEach(button => {
    const selected = button.dataset.chatSettingsTab === tab;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', String(selected));
  });
  content.querySelectorAll('[data-chat-settings-pane]').forEach(panel => {
    panel.hidden = panel.dataset.chatSettingsPane !== tab;
  });
}

function renderChatSettings() {
  const settings = state.get('settings') || {};
  const activitySettings = settings.partnerActivities || {};
  const minuteSlider = (key, label, min, max, step, fallback, helper) => {
    const raw = Number(settings[key] ?? fallback);
    const value = Math.max(min, Math.min(max, Number.isFinite(raw) ? raw : fallback));
    const minPosition = minuteSliderPosition(min, max);
    const position = Math.max(minPosition, minuteSliderPosition(value, max));
    return `<div class="minute-setting-row">
      <div class="minute-setting-head"><label for="${key}-slider">${label}</label><output id="${key}-output">${formatMinuteValue(value)}</output></div>
      <input id="${key}-slider" class="minute-setting-range" type="range" min="${minPosition}" max="1000" step="1" value="${position}" data-minute-range="${key}" data-minute-min="${min}" data-minute-max="${max}" data-minute-step="${step}">
      <div class="minute-setting-scale"><span>${formatMinuteValue(min)}</span><span>${formatMinuteValue(max)}</span></div>
      <p class="minute-setting-help">${helper}</p>
    </div>`;
  };
  const momentActivityProbability = (key, label, value) => `<div class="probability-setting"><label>${label}</label><output>${Number(value) || 0}%</output><input type="range" min="0" max="100" step="5" value="${Number(value) || 0}" data-moment-activity-probability="${key}"></div>`;
  const activityCard = type => {
    const config = activitySettings[type] || {};
    const defaults = { moments: 360, diary: 1440, letters: 2880 };
    const label = type === 'moments' ? '发表朋友圈' : type === 'diary' ? '写日记' : '发送来信';
    const legacyCount = Math.max(1, Math.min(30, Number(config.cardCount) || 1));
    const defaultRanges = { moments: [4, 15], diary: [3, 8], letters: [2, 6] };
    const [defaultMin, defaultMax] = defaultRanges[type];
    const countMin = Math.max(1, Math.min(30, Number(config.cardCountMin ?? (type === 'diary' ? defaultMin : legacyCount)) || defaultMin));
    const countMax = Math.max(countMin, Math.min(30, Number(config.cardCountMax ?? (type === 'diary' ? defaultMax : Math.max(defaultMax, legacyCount))) || defaultMax));
    return `<section class="activity-setting-card"><div class="activity-setting-head"><strong>齐司礼自动${label}</strong><label class="switch-line"><input type="checkbox" data-activity-enabled="${type}" ${config.enabled ? 'checked' : ''}> 启用</label></div><div class="activity-setting-fields activity-setting-fields-stacked">${type === 'moments' ? `<div class="activity-card-count-range"><strong>自动发布节奏</strong><div class="activity-setting-fields"><label>最短间隔（分钟）<input class="text-input" type="number" min="1" max="720" data-moment-activity-number="intervalMinMinutes" value="${Number(config.intervalMinMinutes) || 1}"></label><label>最长间隔（分钟）<input class="text-input" type="number" min="1" max="1440" data-moment-activity-number="intervalMaxMinutes" value="${Number(config.intervalMaxMinutes) || 720}"></label><label>每天最多（条）<input class="text-input" type="number" min="1" max="20" data-moment-activity-number="dailyMax" value="${Number(config.dailyMax) || 5}"></label><label>发布后冷却（分钟）<input class="text-input" type="number" min="1" max="240" data-moment-activity-number="cooldownMinutes" value="${Number(config.cooldownMinutes) || 30}"></label></div>${momentActivityProbability('postProbability','自动发布概率',config.postProbability ?? 40)}</div>` : `<label class="activity-interval-control"><span>自动${label}间隔</span><strong><output data-activity-interval-output="${type}">${Number(config.intervalMinutes) || defaults[type]}</output> 分钟</strong><input type="range" min="1" max="10080" step="1" value="${Number(config.intervalMinutes) || defaults[type]}" data-activity-interval-range="${type}"><span class="activity-interval-scale"><small>1 分钟</small><small>7 天</small></span><input class="text-input" type="number" min="1" max="10080" step="1" aria-label="自动${label}间隔（分钟）" value="${Number(config.intervalMinutes) || defaults[type]}" data-activity-interval="${type}"></label>`}<div class="activity-card-count-range"><strong>每次抽取主字卡数</strong><p class="muted-note">每次生成时，会在设定区间内随机抽取；同一次不会重复抽到同一张字卡，实际数量不会超过可用字卡数。</p><div class="activity-setting-fields"><label>最少<input class="text-input" type="number" min="1" max="30" step="1" value="${countMin}" data-activity-count-min="${type}"></label><label>最多<input class="text-input" type="number" min="1" max="30" step="1" value="${countMax}" data-activity-count-max="${type}"></label></div><small class="activity-interval-scale">可设置 1–30 张</small></div>${type === 'moments' ? `<div class="activity-card-count-range"><strong>发布内容类型</strong><label class="settings-check"><input type="checkbox" data-moment-activity-toggle="useKaomoji" ${config.useKaomoji !== false ? 'checked' : ''}> 使用颜文字</label>${momentActivityProbability('kaomojiProbability','颜文字概率',config.kaomojiProbability ?? 10)}<label class="settings-check"><input type="checkbox" data-moment-activity-toggle="useEmoji" ${config.useEmoji !== false ? 'checked' : ''}> 使用 Emoji</label>${momentActivityProbability('emojiProbability','Emoji 概率',config.emojiProbability ?? 10)}<label class="settings-check"><input type="checkbox" data-moment-activity-toggle="useStickers" ${config.useStickers !== false ? 'checked' : ''}> 使用表情包</label>${momentActivityProbability('stickerProbability','表情包概率',config.stickerProbability ?? 30)}<label class="settings-check"><input type="checkbox" data-moment-activity-toggle="useImages" ${config.useImages !== false ? 'checked' : ''}> 使用图片</label>${momentActivityProbability('imageProbability','图片概率',config.imageProbability ?? 30)}</div>` : ''}</div><button class="soft-button small-button" type="button" data-run-activity="${type}">立即生成一次</button>${type === 'diary' ? '<p class="muted-note">只有本机时间到 22:00 后才会写入齐司礼日记。</p>' : ''}</section>`;
  };
  const probability = (key, label, fallback) => {
    const value = Math.max(0, Math.min(100, Number(settings[key] ?? fallback)));
    return `<div class="probability-setting"><label for="${key}-range">${label}</label><output id="${key}-value">${value}%</output><input id="${key}-range" type="range" min="0" max="100" step="5" value="${value}" data-probability="${key}"><input class="weight-number" type="number" min="0" max="100" step="1" value="${value}" data-probability-number="${key}"></div>`;
  };
  $('#chat-settings-content').innerHTML = `
    <nav class="settings-tabs chat-settings-tabs" role="tablist" aria-label="自定义回复设置分类">
      <button type="button" role="tab" aria-selected="true" class="is-selected" data-chat-settings-tab="passive">被动回复</button>
      <button type="button" role="tab" aria-selected="false" data-chat-settings-tab="active">主动发送</button>
      <button type="button" role="tab" aria-selected="false" data-chat-settings-tab="writing">拼字造句</button>
      <button type="button" role="tab" aria-selected="false" data-chat-settings-tab="rhythm">回复节奏</button>
      <button type="button" role="tab" aria-selected="false" data-chat-settings-tab="moments">朋友圈</button>
      <button type="button" role="tab" aria-selected="false" data-chat-settings-tab="diary">日记</button>
      <button type="button" role="tab" aria-selected="false" data-chat-settings-tab="letters">来信</button>
      <button type="button" role="tab" aria-selected="false" data-chat-settings-tab="basic">通话与其他</button>
    </nav>
    <section class="chat-settings-pane" data-chat-settings-pane="passive">
      <section class="settings-group"><h3>被动回复</h3><p class="muted-note">你发送消息后，齐司礼如何回应。这里的设置只影响收到你消息后的自动回复。</p><label class="settings-check"><input type="checkbox" data-chat-setting="autoReplyEnabled" ${settings.autoReplyEnabled !== false ? 'checked' : ''}> 启用普通消息自动回复</label><label class="settings-check"><input type="checkbox" data-chat-setting="typingIndicatorEnabled" ${settings.typingIndicatorEnabled !== false ? 'checked' : ''}> 回复前显示“正在输入…”</label><div class="activity-setting-fields"><label>回复条数最少<input class="text-input" type="number" min="1" max="10" data-setting-number="passiveReplyCountMin" value="${Math.max(1, Number(settings.passiveReplyCountMin ?? 1))}"></label><label>回复条数最多<input class="text-input" type="number" min="1" max="10" data-setting-number="passiveReplyCountMax" value="${Math.max(1, Number(settings.passiveReplyCountMax ?? 2))}"></label></div>${minuteSlider('replyDelayMin', '最短回复等待', 0, 120, 0.01, 0.05, '齐司礼最早开始回复的等待时间。')}${minuteSlider('replyDelayMax', '最长回复等待', 0, 120, 0.01, 0.12, '齐司礼最晚开始回复的等待时间；不会低于最短等待。')}</section>
    </section>
    <section class="chat-settings-pane" data-chat-settings-pane="active" hidden>
      <section class="settings-group"><h3>主动发送</h3><p class="muted-note">由齐司礼主动开启话题，不需要你先发送消息。</p><label class="settings-check"><input type="checkbox" data-chat-setting="autoMessageEnabled" ${settings.autoMessageEnabled ? 'checked' : ''}> 启用齐司礼主动发送消息</label>${minuteSlider('autoMessageIntervalMinutes', '主动消息检查间隔', 1, 10080, 1, 30, '达到间隔后检查主字卡库；有可用内容时发送一条。')}
      <div class="activity-setting-fields"><label>发送条数最少<input class="text-input" type="number" min="1" max="10" data-setting-number="activeMessageCountMin" value="${Math.max(1, Number(settings.activeMessageCountMin ?? 1))}"></label><label>发送条数最多<input class="text-input" type="number" min="1" max="10" data-setting-number="activeMessageCountMax" value="${Math.max(1, Number(settings.activeMessageCountMax ?? 2))}"></label></div><label class="settings-check"><input type="checkbox" data-chat-setting="activeMessageBadgeEnabled" ${settings.activeMessageBadgeEnabled !== false ? 'checked' : ''}> 显示主动消息角标</label><label class="field-label">角标文字<input class="text-input" type="text" maxlength="16" data-setting-text="activeMessageBadge" value="${escapeHTML(settings.activeMessageBadge || '主动消息')}"></label><label class="field-label">角标图案<select class="text-input" data-setting-select="activeMessageBadgeIcon"><option value="♥" ${settings.activeMessageBadgeIcon === '♥' ? 'selected' : ''}>爱心 ♥</option><option value="★" ${settings.activeMessageBadgeIcon === '★' ? 'selected' : ''}>星星 ★</option><option value="☾" ${settings.activeMessageBadgeIcon === '☾' ? 'selected' : ''}>月亮 ☾</option><option value="✦" ${settings.activeMessageBadgeIcon === '✦' ? 'selected' : ''}>闪光 ✦</option><option value="🐾" ${settings.activeMessageBadgeIcon === '🐾' ? 'selected' : ''}>小爪 🐾</option></select></label></section>
    </section>
    <section class="chat-settings-pane" data-chat-settings-pane="writing" hidden>
      <section class="settings-group"><h3>拼字造句 · 多字卡组合</h3><p class="muted-note">开启后，普通被动回复有机会从你自己的主字卡库抽取多张内容，组合成同一条回复。不会联网生成或擅自编写新的齐司礼台词；主字卡不足时按实际可用数量组合。</p>
      <label class="settings-check"><input type="checkbox" data-chat-setting="multiCardReplyEnabled" ${settings.multiCardReplyEnabled ? 'checked' : ''}> 启用多字卡组合回复</label>
      ${probability('multiCardReplyProbability', '触发概率', 25)}
      <div class="activity-setting-fields"><label>最少字卡数<input class="text-input" type="number" min="2" max="10" step="1" data-setting-number="multiCardReplyMin" value="${Math.max(2, Number(settings.multiCardReplyMin) || 2)}"></label><label>最多字卡数<input class="text-input" type="number" min="2" max="10" step="1" data-setting-number="multiCardReplyMax" value="${Math.max(2, Number(settings.multiCardReplyMax) || 3)}"></label></div>
      <label class="field-label">字卡连接方式<select class="text-input" data-setting-select="multiCardReplyJoiner"><option value="newline" ${settings.multiCardReplyJoiner === 'newline' ? 'selected' : ''}>分行组合</option><option value="space" ${settings.multiCardReplyJoiner === 'space' ? 'selected' : ''}>空格连接</option><option value="punctuation" ${settings.multiCardReplyJoiner === 'punctuation' ? 'selected' : ''}>随机标点连接</option></select></label>
      <p class="muted-note">此功能只改变回复内容的抽取与组合方式，不会改动或删除字卡原文。</p></section>
    </section>
    <section class="chat-settings-pane" data-chat-settings-pane="basic" hidden>
      <section class="settings-group"><h3>聊天快捷工具</h3><div class="chat-settings-tool-grid"><button type="button" class="soft-button" data-chat-tool="favorites">消息收藏夹</button><button type="button" class="soft-button" data-chat-tool="stats">聊天统计</button><button type="button" class="soft-button" data-chat-tool="word-cloud">聊天词云</button><button type="button" class="soft-button" data-chat-tool="batch-send">批量发送</button><button type="button" class="soft-button" data-chat-tool="poke">拍一拍</button></div></section>
      <section class="settings-group"><h3>语音通话</h3><label class="settings-check"><input type="checkbox" data-chat-setting="incomingCallEnabled" ${settings.incomingCallEnabled ? 'checked' : ''}> 允许齐司礼主动来电</label><label class="field-label">主动来电间隔（分钟）<input class="text-input" type="number" min="1" max="10080" step="1" data-setting-number="incomingCallIntervalMinutes" value="${Math.max(1, Number(settings.incomingCallIntervalMinutes) || 360)}"></label>${probability('outgoingCallAnswerProbability','我拨打时齐司礼自动接听概率',70)}<label class="field-label">呼叫等待上限（秒）<input class="text-input" type="number" min="10" max="180" step="1" data-setting-number="outgoingCallRingTimeoutSeconds" value="${Math.max(10, Number(settings.outgoingCallRingTimeoutSeconds) || 30)}"></label><p class="muted-note">你主动拨出后，齐司礼会自动决定是否接听；来电时仍由你决定接听或拒绝。</p></section>
      <section class="settings-group"><h3>双向拍一拍</h3><label class="settings-check"><input type="checkbox" data-chat-setting="partnerPokeEnabled" ${settings.partnerPokeEnabled ? 'checked' : ''}> 允许齐司礼主动拍一拍</label>${probability('partnerPokeProbability','齐司礼主动拍一拍概率',5)}<label class="field-label">主动拍一拍检查间隔（分钟）<input class="text-input" type="number" min="1" max="10080" data-setting-number="partnerPokeIntervalMinutes" value="${Math.max(1, Number(settings.partnerPokeIntervalMinutes) || 30)}"></label><button type="button" class="soft-button" data-chat-tool="poke">选择我的拍一拍文案</button></section>

      <section class="settings-group"><h3>消息显示与互动</h3><label class="settings-check"><input type="checkbox" data-chat-setting="readReceiptsEnabled" ${settings.readReceiptsEnabled !== false ? 'checked' : ''}> 启用已读回执</label><label class="settings-check"><input type="checkbox" data-chat-setting="immersiveChat" ${settings.immersiveChat ? 'checked' : ''}> 启用沉浸模式</label><label class="settings-check"><input type="checkbox" data-chat-setting="composerFolded" ${settings.composerFolded ? 'checked' : ''}> 默认收起输入框</label><label class="settings-check"><input type="checkbox" data-chat-setting="soundEnabled" ${settings.soundEnabled !== false ? 'checked' : ''}> 启用发送 / 收到消息音效</label><label class="field-label">聊天时间显示<select class="text-input" data-setting-select="timeFormat"><option value="HH:mm" ${settings.timeFormat === 'HH:mm' ? 'selected' : ''}>24 小时制</option><option value="hh:mm A" ${settings.timeFormat === 'hh:mm A' ? 'selected' : ''}>12 小时制</option><option value="MM/DD HH:mm" ${settings.timeFormat === 'MM/DD HH:mm' ? 'selected' : ''}>月/日 + 时间</option></select></label></section>
    </section>
    <section class="chat-settings-pane" data-chat-settings-pane="rhythm" hidden>
      <section class="settings-group"><h3>消息撤回</h3><p class="muted-note">齐司礼刚发送的最新一条文字消息有机会在约 1–3 秒后撤回；撤回后可按设置概率补发一条新消息。</p><label class="settings-check"><input type="checkbox" data-chat-setting="retractEnabled" ${settings.retractEnabled !== false ? 'checked' : ''}> 启用自动撤回</label>${probability('retractProbability','撤回概率',25)}<label class="settings-check"><input type="checkbox" data-chat-setting="retractResendEnabled" ${settings.retractResendEnabled !== false ? 'checked' : ''}> 撤回后允许补发新消息</label>${probability('retractResendProbability','补发概率',35)}</section>
      <section class="settings-group minute-settings-group"><h3>回复节奏与问卷</h3>
        ${minuteSlider('qnaDelayMinutes', '问卷回答思考时间', 0.01, 10, 0.01, 0.05, '问狐狐问卷提交后，齐司礼等待这段时间再作答。')}
        <p class="muted-note">时间单位统一为分钟。小于 1 分钟时，会同时显示约合多少秒；滑动时数值实时更新，松开后自动保存。</p>
      </section>
    </section>
    <section class="chat-settings-pane" data-chat-settings-pane="moments" hidden>
      <section class="settings-group"><h3>齐司礼的朋友圈</h3><p class="muted-note">自动动态内容从主字卡库抽取；未添加可用字卡时不会生成虚构内容。</p>${activityCard('moments')}</section>
      <section class="settings-group"><h3>我发布动态后</h3>
        <label class="settings-check"><input type="checkbox" data-chat-setting="partnerMomentLikeEnabled" ${settings.partnerMomentLikeEnabled !== false ? 'checked' : ''}> 齐司礼给我的动态点赞</label>${probability('partnerMomentLikeProbability','点赞概率',60)}<div class="activity-setting-fields"><label>最快点赞（秒）<input class="text-input" type="number" min="1" max="3600" data-setting-number="partnerMomentLikeDelayMin" value="${Number(settings.partnerMomentLikeDelayMin) || 1}"></label><label>最慢点赞（秒）<input class="text-input" type="number" min="1" max="3600" data-setting-number="partnerMomentLikeDelayMax" value="${Number(settings.partnerMomentLikeDelayMax) || 60}"></label></div><label class="field-label">我给自己的动态点赞后，齐司礼回赞概率</label>${probability('partnerMomentLikeBackProbability','回赞概率',50)}
        <label class="settings-check"><input type="checkbox" data-chat-setting="partnerMomentCommentEnabled" ${settings.partnerMomentCommentEnabled !== false ? 'checked' : ''}> 齐司礼评论我的动态</label>${probability('partnerMomentCommentProbability','评论概率',70)}<div class="activity-setting-fields"><label>最快评论（秒）<input class="text-input" type="number" min="1" max="3600" data-setting-number="partnerMomentCommentDelayMin" value="${Number(settings.partnerMomentCommentDelayMin) || 1}"></label><label>最慢评论（秒）<input class="text-input" type="number" min="1" max="3600" data-setting-number="partnerMomentCommentDelayMax" value="${Number(settings.partnerMomentCommentDelayMax) || 60}"></label></div>
      </section>
      <section class="settings-group"><h3>齐司礼发布动态后</h3>
        <label class="settings-check"><input type="checkbox" data-chat-setting="partnerPostCommentReplyEnabled" ${settings.partnerPostCommentReplyEnabled !== false ? 'checked' : ''}> 我评论他的动态后，齐司礼回复我</label>${probability('partnerPostCommentReplyProbability','回复概率',70)}
        <div class="activity-setting-fields"><label>最快回复（秒）<input class="text-input" type="number" min="1" max="3600" data-setting-number="partnerPostCommentReplyDelayMin" value="${Number(settings.partnerPostCommentReplyDelayMin) || 1}"></label><label>最慢回复（秒）<input class="text-input" type="number" min="1" max="3600" data-setting-number="partnerPostCommentReplyDelayMax" value="${Number(settings.partnerPostCommentReplyDelayMax) || 60}"></label></div>
      </section>
      <section class="settings-group"><h3>评论区继续互动</h3>
        <label class="settings-check"><input type="checkbox" data-chat-setting="partnerMomentReplyEnabled" ${settings.partnerMomentReplyEnabled !== false ? 'checked' : ''}> 我回复齐司礼的评论后，他继续回复</label>${probability('partnerMomentReplyProbability','继续回复概率',60)}
        <div class="activity-setting-fields"><label>最快回复（秒）<input class="text-input" type="number" min="1" max="3600" data-setting-number="partnerMomentThreadReplyDelayMin" value="${Number(settings.partnerMomentThreadReplyDelayMin) || 1}"></label><label>最慢回复（秒）<input class="text-input" type="number" min="1" max="3600" data-setting-number="partnerMomentThreadReplyDelayMax" value="${Number(settings.partnerMomentThreadReplyDelayMax) || 60}"></label></div>
        <label class="field-label">一条评论使用多个字卡概率</label>${probability('partnerMomentCommentMultiCardProbability','多字卡概率',80)}<label class="field-label">最多字卡数<input class="text-input" type="number" min="1" max="10" data-setting-number="partnerMomentCommentMaxCards" value="${Number(settings.partnerMomentCommentMaxCards) || 5}"></label><label class="field-label">评论使用表情包概率</label>${probability('partnerMomentImageProbability','表情包概率',50)}<label class="settings-check"><input type="checkbox" data-chat-setting="partnerMomentEmojiEnabled" ${settings.partnerMomentEmojiEnabled !== false ? 'checked' : ''}> 允许评论使用 Emoji</label>${probability('partnerMomentCommentEmojiProbability','Emoji 概率',10)}<p class="muted-note">三种互动分别控制，互不影响。评论内容统一从主字卡库抽取；图片和 Emoji 从各自素材库抽取。</p>
      </section>
    </section>
    <section class="chat-settings-pane" data-chat-settings-pane="diary" hidden><section class="settings-group"><h3>齐司礼的日记</h3><p class="muted-note">自动日记使用普通聊天主字卡库组合内容，并保留 22:00 后写入的规则。</p>${activityCard('diary')}</section></section>
    <section class="chat-settings-pane" data-chat-settings-pane="letters" hidden><section class="settings-group"><h3>齐司礼的来信</h3><p class="muted-note">自动来信使用普通聊天主字卡库组合内容。</p>${activityCard('letters')}</section></section>`;
}

function renderLibraryDialog() {
  const settings = state.get('settings') || {};
  // Only the three supported vibe categories are exposed in the library UI.
  // Legacy openingLines data remains untouched for backup/import compatibility.
  if (!['pokes', 'statuses', 'mottos'].includes(activeLibraryVibeTab)) activeLibraryVibeTab = 'pokes';
  const weightPanel = type => {
    const items = (state.get(`libraries.${type}`) || []).filter(item => !item.isGroupSeed);
    const groups = groupNames([...(state.get(`libraries.${type}`) || [])]);
    if (!groups.includes('__ungrouped')) groups.push('__ungrouped');
    const enabledGroups = groups.filter(group => !weightFor(type, group).disabled && items.some(item => (String(item.group || '').trim() || '__ungrouped') === group && item.enabled !== false && !item.blocked));
    let weights = enabledGroups.map(group => weightFor(type, group).weight);
    if (weights.every(value => value <= 0)) weights = enabledGroups.map(() => 1);
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    const rows = groups.map(group => {
      const setting = weightFor(type, group);
      const eligibleIndex = enabledGroups.indexOf(group);
      const actual = eligibleIndex < 0 ? 0 : weights[eligibleIndex] / total * 100;
      return `<div class="weight-row" data-weight-row="${type}" data-weight-group="${escapeHTML(group)}"><div class="weight-row-head"><strong>${escapeHTML(group === '__ungrouped' ? '未分组' : group)}</strong><label><input type="checkbox" data-disable-group="${type}" data-group="${escapeHTML(group)}" ${setting.disabled ? 'checked' : ''}> 禁用</label><span><output data-weight-value>${setting.weight}</output> · ${actual.toFixed(1)}%</span></div><input type="range" min="0" max="100" step="5" value="${setting.weight}" data-group-weight="${type}" data-group="${escapeHTML(group)}" ${setting.disabled ? 'disabled' : ''}><input class="weight-number" type="number" min="0" max="100" step="5" value="${setting.weight}" data-group-number="${type}" data-group="${escapeHTML(group)}" ${setting.disabled ? 'disabled' : ''}></div>`;
    }).join('');
    return `<div class="weight-panel"><div class="weight-panel-title"><strong>${type === 'replies' ? '主字卡出现频率' : type.toLowerCase().includes('poke') ? '拍一拍出现频率' : '分组出现频率'}</strong><span>按分组权重抽取</span></div>${rows}<p class="muted-note">权重只影响抽取比例；被屏蔽或禁用的分组不会参与。</p><button type="button" class="soft-button small-button" data-reset-weights="${type}">重置为平均权重</button></div>`;
  };
  const librarySection = (type, title, description) => {
    const allItems = state.get(`libraries.${type}`) || [];
    const items = allItems.filter(item => !item.isGroupSeed);
    const groups = groupNames(allItems);
    const visibleItems = items.filter(item => {
      const group = String(item.group || '').trim() || '__ungrouped';
      const matchesSearch = !activeLibrarySearch || String(item.text || '').toLocaleLowerCase().includes(activeLibrarySearch.toLocaleLowerCase());
      const matchesGroup = activeLibraryGroup === 'all' || activeLibraryGroup === group;
      return matchesSearch && matchesGroup;
    });
    const groupOptions = groups.map(group => `<option value="${escapeHTML(group)}" ${activeLibraryGroup === group ? 'selected' : ''}>${escapeHTML(group === '__ungrouped' ? '未分组' : group)}</option>`).join('');
    const groupRows = groups.map(group => `<div class="library-group-row"><span>${escapeHTML(group === '__ungrouped' ? '未分组' : group)}</span><input class="text-input" data-rename-group-input="${type}" data-old-group="${escapeHTML(group)}" value="${escapeHTML(group === '__ungrouped' ? '' : group)}" placeholder="新分组名称"><button type="button" class="text-button" data-rename-group="${type}" data-old-group="${escapeHTML(group)}">改名</button><button type="button" class="text-button danger-text" data-delete-group="${type}" data-group="${escapeHTML(group)}">删除</button></div>`).join('');
    const itemRows = visibleItems.map(item => `<div class="library-entry" data-library-entry-row="${type}" data-library-group="${escapeHTML(String(item.group || '').trim() || '__ungrouped')}"><span>${escapeHTML(item.text || '')}</span><small>${escapeHTML(item.group || '未分组')}</small><label><input type="checkbox" data-block-entry="${type}" data-id="${escapeHTML(item.id)}" ${item.blocked ? 'checked' : ''}> 屏蔽</label><button type="button" data-edit-entry="${type}" data-id="${escapeHTML(item.id)}">编辑</button><button type="button" class="danger-text" data-remove-entry="${type}" data-id="${escapeHTML(item.id)}">删除</button></div>`).join('') || '<p class="muted-note">列表空空如也。</p>';
    return `<div class="library-intro">${description}</div><div class="library-toolbar"><input class="text-input" type="search" data-library-search placeholder="搜索内容" value="${escapeHTML(activeLibrarySearch)}" aria-label="搜索字卡"><button type="button" data-toggle-groups title="分组管理" aria-label="分组管理">▱</button><button type="button" data-export-library="${type}" title="导出" aria-label="导出">↓</button><button type="button" data-import-library-trigger="${type}" title="导入" aria-label="导入">↑</button><input type="file" accept=".json,application/json" data-import-library="${type}" hidden></div><div class="library-filter-row"><select class="text-input" data-library-group-filter aria-label="按分组筛选"><option value="all">全部分组</option>${groupOptions}</select><span>${visibleItems.length} / ${items.length} 条</span></div><details class="library-group-manager"><summary>分组管理 · ${groups.length} 组</summary>${groupRows || '<p class="muted-note">添加内容并填写分组名称即可建立分组。</p>'}<label class="library-new-group-label">新增分组<input class="text-input" data-new-group-name="${type}" placeholder="输入新分组名称"></label><button type="button" class="soft-button small-button" data-create-group="${type}">创建分组</button></details><div class="library-add-row"><input class="text-input" data-new-text="${type}" placeholder="新增${title}文案"><input class="text-input" data-new-group="${type}" placeholder="所属分组（可留空）"><button type="button" class="primary-button small-button" data-add-entry="${type}">＋ 新增</button></div><details class="library-import"><summary>批量导入 TXT</summary><input class="text-input data-file-input" type="file" accept=".txt,text/plain" data-bulk-file="${type}"><textarea class="text-input" rows="4" data-bulk-text="${type}" placeholder="每行一条内容，可用【分组名称】建立分组"></textarea><div class="library-import-actions"><button type="button" class="soft-button small-button" data-check-entry="${type}">查重预览</button><button type="button" class="primary-button small-button" data-import-entry="${type}">导入不重复内容</button></div><p class="muted-note" data-duplicate-preview="${type}">重复内容会自动跳过，不覆盖原有文案。</p></details><div class="library-entries">${itemRows}</div>`;
  };
  const emojiItems = state.get('libraries.emoji') || [];
  const stickerItems = state.get('libraries.stickers') || [];
  const emojiRows = emojiItems.map(item => `<div class="library-entry"><span>${escapeHTML(item.text || '')}</span><small>Emoji</small><label><input type="checkbox" data-block-entry="emoji" data-id="${escapeHTML(item.id)}" ${item.blocked ? 'checked' : ''}> 屏蔽</label><button type="button" class="danger-text" data-remove-entry="emoji" data-id="${escapeHTML(item.id)}">删除</button></div>`).join('') || '<p class="muted-note">还没有 Emoji。</p>';
  const stickerRows = stickerItems.map(item => `<div class="library-entry sticker-library-entry"><img src="${escapeHTML(item.image || '')}" alt="表情包"><span>${escapeHTML(item.name || '自定义表情包')}</span><label><input type="checkbox" data-block-entry="stickers" data-id="${escapeHTML(item.id)}" ${item.blocked ? 'checked' : ''}> 屏蔽</label><button type="button" class="danger-text" data-remove-entry="stickers" data-id="${escapeHTML(item.id)}">删除</button></div>`).join('') || '<p class="muted-note">还没有图片表情包。</p>';
  const pokeType = activePokeOwner === 'me' ? 'myPokes' : 'pokes';
  const vibeContent = activeLibraryVibeTab === 'pokes'
    ? `<div class="library-owner-tabs"><button type="button" data-poke-owner="me" class="${activePokeOwner === 'me' ? 'is-selected' : ''}">我的拍一拍</button><button type="button" data-poke-owner="partner" class="${activePokeOwner === 'partner' ? 'is-selected' : ''}">齐司礼的拍一拍</button></div>${librarySection(pokeType, '拍一拍', activePokeOwner === 'me' ? '只用于我主动拍齐司礼时选择的自定义文案。' : '只用于齐司礼主动拍我时抽取的文案。')}`
    : activeLibraryVibeTab === 'statuses' ? librarySection('statuses', '对方状态', '齐司礼的状态展示内容，使用独立分组和权重。')
    : librarySection('mottos', '顶部格言', '用于桌面或页面顶部的格言文案。');
  $('#library-content').innerHTML = `
    <nav class="settings-tabs chat-settings-tabs" role="tablist" aria-label="素材库分类">
      <button type="button" role="tab" aria-selected="${activeLibraryMainTab === 'replies'}" class="${activeLibraryMainTab === 'replies' ? 'is-selected' : ''}" data-library-main-tab="replies">回复库</button>
      <button type="button" role="tab" aria-selected="${activeLibraryMainTab === 'vibe'}" class="${activeLibraryMainTab === 'vibe' ? 'is-selected' : ''}" data-library-main-tab="vibe">氛围感</button>
      <button type="button" role="tab" aria-selected="${activeLibraryMainTab === 'notice'}" class="${activeLibraryMainTab === 'notice' ? 'is-selected' : ''}" data-library-main-tab="notice">公告</button>
    </nav>
    <section class="chat-settings-pane" data-library-main-pane="replies" ${activeLibraryMainTab !== 'replies' ? 'hidden' : ''}>${librarySection('replies', '主字卡', '普通回复、主动消息、朋友圈、日记、来信与问卷文字题共用主字卡库。')}<section class="library-section"><div class="library-section-heading"><h3>Emoji 素材</h3><span>${emojiItems.length} 条</span></div><div class="library-add-row"><input class="text-input" data-new-text="emoji" placeholder="添加 Emoji 或颜文字"><button type="button" class="primary-button small-button" data-add-entry="emoji">＋ 新增</button></div><div class="library-entries">${emojiRows}</div></section><section class="library-section"><div class="library-section-heading"><h3>图片表情包</h3><span>${stickerItems.length} 张</span></div><label class="soft-button upload-inline" for="sticker-upload-input">选择图片</label><input id="sticker-upload-input" type="file" accept="image/*" multiple hidden><div class="library-entries">${stickerRows}</div></section><section class="library-section"><h3>字卡权重</h3>${weightPanel('replies')}</section></section>
    <section class="chat-settings-pane" data-library-main-pane="vibe" ${activeLibraryMainTab !== 'vibe' ? 'hidden' : ''}><div class="library-section-heading"><h3>氛围感配置</h3></div><nav class="library-subtabs" aria-label="氛围感分类"><button type="button" data-vibe-tab="pokes" class="${activeLibraryVibeTab === 'pokes' ? 'is-selected' : ''}">拍一拍</button><button type="button" data-vibe-tab="statuses" class="${activeLibraryVibeTab === 'statuses' ? 'is-selected' : ''}">对方状态</button><button type="button" data-vibe-tab="mottos" class="${activeLibraryVibeTab === 'mottos' ? 'is-selected' : ''}">顶部格言</button></nav>${vibeContent}${activeLibraryVibeTab === 'pokes' ? (activePokeOwner === 'partner' ? weightPanel('pokes') : '') : activeLibraryVibeTab === 'statuses' ? weightPanel('statuses') : ''}</section>
    <section class="chat-settings-pane" data-library-main-pane="notice" ${activeLibraryMainTab !== 'notice' ? 'hidden' : ''}><section class="settings-group"><h3>公告与每日状态</h3><p class="muted-note">公告文案与每日状态在资料与扩展功能中管理，保留原有独立数据池。</p><button type="button" class="primary-button" data-open-announcement-settings>管理公告与状态</button></section></section>`;
}

function bindLibrarySettings() {
  const content = $('#library-content');
  if (!content) return;
  const rerender = () => { renderLibraryDialog(); bindLibrarySettings(); };
  content.onclick = async event => {
    if (event.target.closest('[data-library-bottom-add]')) { content.querySelector('[data-new-text]')?.focus({ preventScroll: true }); return; }
    const exportType = event.target.closest('[data-export-library]')?.dataset.exportLibrary;
    if (exportType) { const items = (state.get(`libraries.${exportType}`) || []).filter(item => !item.isGroupSeed); const payload = { type: exportType, items, exportedAt: new Date().toISOString() }; const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })); const link = document.createElement('a'); link.href = url; link.download = `Icemist-${exportType}-cards.json`; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1200); toast('文案库已导出。'); return; }
    const importTrigger = event.target.closest('[data-import-library-trigger]'); if (importTrigger) { content.querySelector(`[data-import-library="${importTrigger.dataset.importLibraryTrigger}"]`)?.click(); return; }
    const mainTab = event.target.closest('[data-library-main-tab]')?.dataset.libraryMainTab;
    if (mainTab) { activeLibraryMainTab = mainTab; activeLibrarySearch = ''; activeLibraryGroup = 'all'; rerender(); return; }
    const vibeTab = event.target.closest('[data-vibe-tab]')?.dataset.vibeTab;
    if (vibeTab) { activeLibraryVibeTab = vibeTab; activeLibrarySearch = ''; activeLibraryGroup = 'all'; rerender(); return; }
    const pokeOwner = event.target.closest('[data-poke-owner]')?.dataset.pokeOwner;
    if (pokeOwner) { activePokeOwner = pokeOwner; activeLibrarySearch = ''; activeLibraryGroup = 'all'; rerender(); return; }
    if (event.target.closest('[data-open-announcement-settings]')) { $('#library-dialog')?.close(); window.dispatchEvent(new CustomEvent('icemist:open-settings', { detail: { panel: 'advanced', tab: 'announcement' } })); return; }
    if (event.target.closest('[data-toggle-groups]')) { const details = content.querySelector('.library-group-manager'); if (details) details.open = !details.open; return; }
    const resetWeights = event.target.closest('[data-reset-weights]');
    if (resetWeights) {
      const type = resetWeights.dataset.resetWeights;
      const groups = groupNames(state.get(`libraries.${type}`) || []);
      if (!groups.includes('__ungrouped')) groups.push('__ungrouped');
      await state.update(draft => { draft.weights[type] ??= {}; for (const group of groups) draft.weights[type][group] = { weight: 100, disabled: false }; });
      rerender(); toast('已将当前分组权重重置为平均。'); return;
    }
    const tab = event.target.closest('[data-card-library-tab]')?.dataset.cardLibraryTab;
    if (tab) {
      content.querySelectorAll('[data-card-library-tab]').forEach(button => { const selected = button.dataset.cardLibraryTab === tab; button.classList.toggle('is-selected', selected); button.setAttribute('aria-selected', String(selected)); });
      content.querySelectorAll('[data-card-library-pane]').forEach(panel => { panel.hidden = panel.dataset.cardLibraryPane !== tab; });
      return;
    }
    const createGroup = event.target.closest('[data-create-group]');
    if (createGroup) { const type = createGroup.dataset.createGroup; const name = content.querySelector(`[data-new-group-name="${type}"]`)?.value.trim(); if (!name) { toast('请输入分组名称。'); return; } const exists = groupNames(state.get(`libraries.${type}`) || []).includes(name); if (exists) { toast('该分组已经存在。'); return; } await state.update(draft => { draft.libraries[type] ??= []; draft.libraries[type].push({ id: makeId('group-seed'), text: '', group: name, blocked: true, enabled: false, isGroupSeed: true }); }); toast('分组已创建。'); rerender(); return; }
    const edit = event.target.closest('[data-edit-entry]');
    if (edit) { const type = edit.dataset.editEntry, id = edit.dataset.id; const item = (state.get(`libraries.${type}`) || []).find(entry => entry.id === id); if (!item) return; openToolDialog('编辑字卡', 'CARD LIBRARY · EDIT', `<form id="library-entry-edit-form" data-library-type="${escapeHTML(type)}" data-library-id="${escapeHTML(id)}"><label class="field-label">文案内容<textarea class="text-input social-textarea" name="text" rows="4" maxlength="1200" required>${escapeHTML(item.text || '')}</textarea></label><label class="field-label">所属分组<input class="text-input" name="group" maxlength="60" value="${escapeHTML(item.group || '')}"></label><button type="submit" class="primary-button">保存修改</button></form>`); return; }
    const add = event.target.closest('[data-add-entry]');
    if (add) {
      const type = add.dataset.addEntry;
      const field = $(`[data-new-text="${type}"]`, content);
      const text = field?.value.trim() || '';
      const group = $(`[data-new-group="${type}"]`, content)?.value.trim() || '';
      if (!text) { toast('请先填写内容。'); return; }
      const duplicate = (state.get(`libraries.${type}`) || []).some(item => normalizedDuplicateKey(item.text) === normalizedDuplicateKey(text));
      if (duplicate) { toast('这条内容已经存在，已跳过重复项。'); return; }
      await state.update(draft => { draft.libraries[type] ??= []; draft.libraries[type].push({ id: makeId('lib'), text, group, blocked: false, enabled: true }); draft.weights[type] ??= {}; });
      toast('已添加 1 条内容。'); rerender(); return;
    }
    const check = event.target.closest('[data-check-entry]');
    if (check) {
      const type = check.dataset.checkEntry;
      const textarea = $(`[data-bulk-text="${type}"]`, content);
      const lines = String(textarea?.value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      const existing = new Set((state.get(`libraries.${type}`) || []).map(item => normalizedDuplicateKey(item.text || item.name)));
      const seen = new Set(existing); let duplicates = 0, unique = 0;
      for (const line of lines) {
        const key = normalizedDuplicateKey(line.replace(/^【.*】$/, ''));
        if (!key) continue;
        if (seen.has(key)) duplicates++; else { seen.add(key); unique++; }
      }
      const preview = $(`[data-duplicate-preview="${type}"]`, content);
      if (preview) preview.textContent = `检查完成：${lines.length} 行，${unique} 条可导入，${duplicates} 条重复内容会被跳过。`;
      return;
    }
    const bulk = event.target.closest('[data-import-entry]');
    if (bulk) {
      const type = bulk.dataset.importEntry;
      const textarea = $(`[data-bulk-text="${type}"]`, content);
      const fallbackGroup = $(`[data-bulk-group="${type}"]`, content)?.value.trim() || '';
      const rawLines = String(textarea?.value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      if (!rawLines.length) { toast('请先粘贴要导入的内容。'); return; }
      const existing = new Set((state.get(`libraries.${type}`) || []).map(item => normalizedDuplicateKey(item.text || item.name)));
      const entries = []; let currentGroup = fallbackGroup; let duplicates = 0;
      for (const line of rawLines) {
        const heading = line.match(/^【(.+?)】$/);
        if (heading) { currentGroup = heading[1].trim(); continue; }
        const key = normalizedDuplicateKey(line);
        if (!key || existing.has(key)) { duplicates++; continue; }
        existing.add(key);
        entries.push({ id: makeId('lib'), text: line, group: currentGroup, blocked: false, enabled: true });
      }
      if (!entries.length) { toast(`没有新增内容，${duplicates} 条为重复项或分组标题。`); return; }
      await state.update(draft => { draft.libraries[type] ??= []; draft.libraries[type].push(...entries); draft.weights[type] ??= {}; });
      toast(`成功导入 ${entries.length} 条，跳过 ${duplicates} 条重复项 / 标题。`); rerender(); return;
    }
    const remove = event.target.closest('[data-remove-entry]');
    if (remove) {
      const type = remove.dataset.removeEntry, id = remove.dataset.id;
      await state.update(draft => { draft.libraries[type] = (draft.libraries[type] || []).filter(item => item.id !== id); });
      rerender(); return;
    }
    const rename = event.target.closest('[data-rename-group]');
    if (rename) {
      const type = rename.dataset.renameGroup, oldGroup = rename.dataset.oldGroup;
      const input = content.querySelector(`[data-rename-group-input="${type}"][data-old-group="${CSS.escape(oldGroup)}"]`);
      const nextGroup = input?.value.trim() || '';
      if (!nextGroup || nextGroup === oldGroup) { toast('请输入不同的新分组名称。'); return; }
      await state.update(draft => {
        for (const item of draft.libraries[type] || []) if ((String(item.group || '').trim() || '__ungrouped') === oldGroup) item.group = nextGroup;
        const oldWeight = draft.weights[type]?.[oldGroup];
        if (oldWeight !== undefined) { draft.weights[type][nextGroup] = oldWeight; delete draft.weights[type][oldGroup]; }
      });
      toast('分组名称已更新。'); rerender(); return;
    }
    const deleteGroup = event.target.closest('[data-delete-group]');
    if (deleteGroup) {
      const type = deleteGroup.dataset.deleteGroup, group = deleteGroup.dataset.group;
      if (!window.confirm(`确定删除「${group === '__ungrouped' ? '未分组' : group}」分组吗？其中的字卡会保留并移动到未分组。`)) return;
      await state.update(draft => {
        for (const item of draft.libraries[type] || []) if ((String(item.group || '').trim() || '__ungrouped') === group) item.group = '';
        if (group !== '__ungrouped' && draft.weights[type]) delete draft.weights[type][group];
      });
      rerender(); return;
    }
  };
  content.onchange = async event => {
    const groupFilter = event.target.closest('[data-library-group-filter]');
    if (groupFilter) { activeLibraryGroup = groupFilter.value; rerender(); return; }
    const block = event.target.closest('[data-block-entry]');
    if (block) {
      await state.update(draft => { const item = (draft.libraries[block.dataset.blockEntry] || []).find(entry => entry.id === block.dataset.id); if (item) item.blocked = block.checked; });
      if (block.dataset.blockEntry === 'statuses') void refreshPartnerStatus();
      return;
    }
    const disable = event.target.closest('[data-disable-group]');
    if (disable) {
      const { type, group } = disable.dataset;
      await state.update(draft => { draft.weights[type] ??= {}; const old = draft.weights[type][group] || {}; draft.weights[type][group] = { weight: disable.checked ? 0 : (typeof old === 'number' ? old : Number(old.weight) || 0), disabled: disable.checked }; });
      rerender(); return;
    }

    const probability = event.target.closest('[data-probability-number]');
    if (probability) {
      const key = probability.dataset.probabilityNumber, value = Math.max(0, Math.min(100, Number(probability.value) || 0));
      await state.update(draft => { draft.settings[key] = value; });
      const range = content.querySelector(`[data-probability="${key}"]`); const output = content.querySelector(`#${key.replace('Probability','-probability')}-value`);
      if (range) range.value = String(value); if (output) output.textContent = `${value}%`; return;
    }
  };
  content.oninput = async event => {
    if (event.target.matches('[data-library-search]')) { activeLibrarySearch = event.target.value; content.querySelectorAll('[data-library-entry-row]').forEach(row => { const text = row.querySelector('span')?.textContent || ''; const group = row.dataset.libraryGroup || '__ungrouped'; row.hidden = Boolean(activeLibrarySearch && !text.toLocaleLowerCase().includes(activeLibrarySearch.toLocaleLowerCase())) || (activeLibraryGroup !== 'all' && group !== activeLibraryGroup); }); return; }
    const type = event.target.dataset.groupWeight || event.target.dataset.groupNumber;
    if (type) {
      const group = event.target.dataset.group, value = Math.max(0, Math.min(100, Number(event.target.value) || 0));
      await state.update(draft => { draft.weights[type] ??= {}; const old = draft.weights[type][group] || {}; draft.weights[type][group] = { weight: value, disabled: typeof old === 'object' && Boolean(old.disabled) }; });
      const row = event.target.closest('.weight-row');
      if (row) { row.querySelector('[data-weight-value]').textContent = String(value); const range = row.querySelector('[data-group-weight]'); const number = row.querySelector('[data-group-number]'); if (event.target !== range) range.value = value; if (event.target !== number) number.value = value; }
      const rows = [...content.querySelectorAll(`[data-weight-row="${type}"]`)];
      const usable = rows.filter(item => !item.querySelector('[data-disable-group]')?.checked);
      let weights = usable.map(item => Number(item.querySelector('[data-group-weight]')?.value) || 0);
      if (weights.every(v => v <= 0)) weights = weights.map(() => 1);
      const total = weights.reduce((a,b)=>a+b,0) || 1;
      rows.forEach(item => { const index = usable.indexOf(item); const output = item.querySelector('[data-weight-actual]'); if (output) output.textContent = index < 0 ? '0.0%' : `${(weights[index] / total * 100).toFixed(1)}%`; });
      return;
    }
    const probability = event.target.dataset.probability || event.target.dataset.probabilityNumber;
    if (probability) {
      const value = Math.max(0, Math.min(100, Number(event.target.value) || 0));
      await state.update(draft => { draft.settings[probability] = value; });
      const output = content.querySelector(`#${probability}-value`);
      const number = content.querySelector(`[data-probability-number="${probability}"]`);
      const range = content.querySelector(`[data-probability="${probability}"]`);
      if (output) output.textContent = `${value}%`; if (number) number.value = String(value); if (range) range.value = String(value);
    }
  };
  content.querySelectorAll('[data-probability]').forEach(input => { const value = Number(input.value); const output = content.querySelector(`#${input.dataset.probability}-value`); if(output) output.textContent = `${value}%`; });
  content.querySelectorAll('[data-bulk-file]').forEach(input => {
    input.addEventListener('change', async event => {
      const file = event.target.files?.[0]; if (!file) return;
      try {
        const text = await file.text();
        const type = input.dataset.bulkFile;
        const area = content.querySelector(`[data-bulk-text="${type}"]`);
        if (area) area.value = text;
        toast(`已读取 ${file.name}，检查内容后点击查重预览和导入。`);
      } catch (error) { toast('TXT 文件读取失败，请改用复制粘贴。'); }
      finally { event.target.value = ''; }
    });
  });
  content.querySelectorAll('[data-import-library]').forEach(input => { input.onchange = async event => { const file = event.target.files?.[0]; if (!file) return; try { const parsed = JSON.parse(await file.text()); const raw = Array.isArray(parsed) ? parsed : parsed.items; if (!Array.isArray(raw)) throw new Error('文件格式不正确。'); const type = input.dataset.importLibrary; const existing = new Set((state.get(`libraries.${type}`) || []).map(item => normalizedDuplicateKey(item.text))); const additions = []; let duplicates = 0; for (const entry of raw) { const text = String(entry?.text || '').trim(); const key = normalizedDuplicateKey(text); if (!key || existing.has(key)) { duplicates++; continue; } existing.add(key); additions.push({ id: makeId('lib'), text, group: String(entry.group || '').trim(), blocked: Boolean(entry.blocked), enabled: entry.enabled !== false }); } if (additions.length) await state.update(draft => { draft.libraries[type] ??= []; draft.libraries[type].push(...additions); }); toast(`导入 ${additions.length} 条，跳过 ${duplicates} 条重复或空内容。`); rerender(); } catch (error) { toast(error.message || '无法读取文案库文件。'); } finally { input.value = ''; } }; });
  const stickerInput = $('#sticker-upload-input');
  if (stickerInput) stickerInput.onchange = async event => {
    const files = [...(event.target.files || [])];
    const existing = new Set((state.get('libraries.stickers') || []).map(item => item.name));
    const additions = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const image = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('图片读取失败')); reader.readAsDataURL(file); });
        if (existing.has(file.name)) continue;
        existing.add(file.name); additions.push({ id: makeId('sticker'), name: file.name, image, text: '', group: '', blocked: false, enabled: true });
      } catch (error) { toast(error.message); }
    }
    if (additions.length) await state.update(draft => { draft.libraries.stickers.push(...additions); });
    toast(`已添加 ${additions.length} 张图片表情包。`); rerender();
    event.target.value = '';
  };
}

function bindChatSettings() {
  const content = $('#chat-settings-content');
  if (!content) return;
  content.onclick = async event => {
    const tab = event.target.closest('[data-chat-settings-tab]')?.dataset.chatSettingsTab;
    if (tab) {
      selectChatSettingsTab(tab);
      return;
    }
    const tool = event.target.closest('[data-chat-tool]')?.dataset.chatTool;
    if (tool === 'favorites') { openFavorites(); return; }
    if (tool === 'stats') { openChatStats(); return; }
    if (tool === 'word-cloud') { openWordCloud(); return; }
    if (tool === 'batch-send') { openBatchComposer(); return; }
    if (tool === 'poke') { openMyPokePicker(); return; }
    if (event.target.closest('[data-open-library]')) { openLibrary(); return; }
    const run = event.target.closest('[data-run-activity]');
    if (run) { try { await runPartnerActivity(run.dataset.runActivity, true); } catch (error) { toast(error.message); } }
  };
  content.onchange = async event => {
    const momentToggle = event.target.closest('[data-moment-activity-toggle]');
    if (momentToggle) { const key = momentToggle.dataset.momentActivityToggle; await state.update(draft => { draft.settings.partnerActivities.moments[key] = momentToggle.checked; }); return; }
    const momentNumber = event.target.closest('[data-moment-activity-number]');
    if (momentNumber) { const key = momentNumber.dataset.momentActivityNumber; const min = Number(momentNumber.min || 1), max = Number(momentNumber.max || 1440); const value = Math.max(min, Math.min(max, Number(momentNumber.value) || min)); await state.update(draft => { const cfg = draft.settings.partnerActivities.moments; cfg[key] = value; if (key === 'intervalMinMinutes' && cfg.intervalMaxMinutes < value) cfg.intervalMaxMinutes = value; if (key === 'intervalMaxMinutes' && cfg.intervalMinMinutes > value) cfg.intervalMinMinutes = value; }); momentNumber.value = String(value); content.querySelectorAll('[data-moment-activity-number]').forEach(input => { input.value = String(state.get(`settings.partnerActivities.moments.${input.dataset.momentActivityNumber}`)); }); return; }
    const enabled = event.target.closest('[data-activity-enabled]');
    if (enabled) {
      const type = enabled.dataset.activityEnabled;
      await state.update(draft => { draft.settings.partnerActivities[type] ??= {}; draft.settings.partnerActivities[type].enabled = enabled.checked; if (enabled.checked) { draft.data.activityLastRun[type] = Date.now(); if (type === 'moments') draft.data.activityNextIntervals.moments = Math.max(1, Number(draft.settings.partnerActivities.moments.intervalMinMinutes) || 1); } }); return;
    }
    const interval = event.target.closest('[data-activity-interval]');
    const intervalRange = event.target.closest('[data-activity-interval-range]');
    if (interval || intervalRange) { const type = (interval || intervalRange).dataset.activityInterval || (intervalRange && intervalRange.dataset.activityIntervalRange); const value = Math.max(1, Math.min(10080, Number((interval || intervalRange).value) || 1)); await state.update(draft => { draft.settings.partnerActivities[type].intervalMinutes = value; }); const number = content.querySelector(`[data-activity-interval="${type}"]`); const range = content.querySelector(`[data-activity-interval-range="${type}"]`); const output = content.querySelector(`[data-activity-interval-output="${type}"]`); if (number) number.value = String(value); if (range) range.value = String(value); if (output) output.textContent = String(value); return; }
    const countBound = event.target.closest('[data-activity-count-min], [data-activity-count-max]');
    if (countBound) {
      const type = countBound.dataset.activityCountMin || countBound.dataset.activityCountMax;
      const isMin = countBound.hasAttribute('data-activity-count-min');
      const key = isMin ? 'cardCountMin' : 'cardCountMax';
      const otherKey = isMin ? 'cardCountMax' : 'cardCountMin';
      const value = Math.max(1, Math.min(30, Number(countBound.value) || 1));
      await state.update(draft => {
        const config = draft.settings.partnerActivities[type] ??= {};
        config[key] = value;
        const other = Number(config[otherKey] ?? (type === 'diary' ? (isMin ? 8 : 3) : value));
        if (isMin && other < value) config[otherKey] = value;
        if (!isMin && other > value) config[otherKey] = value;
        config.cardCount = config.cardCountMax;
      });
      const minInput = content.querySelector(`[data-activity-count-min="${type}"]`);
      const maxInput = content.querySelector(`[data-activity-count-max="${type}"]`);
      if (minInput) minInput.value = String(state.get(`settings.partnerActivities.${type}.cardCountMin`));
      if (maxInput) maxInput.value = String(state.get(`settings.partnerActivities.${type}.cardCountMax`));
      return;
    }
    const toggle = event.target.closest('[data-chat-setting]');
    if (toggle) {
      const key = toggle.dataset.chatSetting;
      await state.update(draft => { draft.settings[key] = toggle.checked; if (key === 'autoMessageEnabled' && toggle.checked) draft.data.activityLastRun.autoMessage = Date.now(); if (key === 'incomingCallEnabled' && toggle.checked) { draft.data.activityLastRun ??= {}; draft.data.activityLastRun.incomingCall = Date.now(); } if (key === 'partnerPokeEnabled' && toggle.checked) { draft.data.activityLastRun ??= {}; draft.data.activityLastRun.partnerPoke = Date.now(); } });
      applyChatLayoutSettings(); return;
    }
    const select = event.target.closest('[data-setting-select]');
    if (select) { await state.update(draft => { draft.settings[select.dataset.settingSelect] = select.value; }); renderChat(); return; }
    const minute = event.target.closest('[data-minute-range]');
    if (minute) {
      const key = minute.dataset.minuteRange;
      const value = minuteSliderValue(minute);
      await state.update(draft => {
        draft.settings[key] = value;
        if (key === 'replyDelayMin' && Number(draft.settings.replyDelayMax) < value) draft.settings.replyDelayMax = value;
        if (key === 'replyDelayMax' && Number(draft.settings.replyDelayMin) > value) draft.settings.replyDelayMin = value;
      });
      for (const relatedKey of ['replyDelayMin', 'replyDelayMax']) {
        const relatedValue = Number(state.get(`settings.${relatedKey}`));
        const slider = content.querySelector(`[data-minute-range="${relatedKey}"]`);
        const output = content.querySelector(`#${relatedKey}-output`);
        if (slider) slider.value = String(minuteSliderPosition(relatedValue, Number(slider.dataset.minuteMax)));
        if (output) output.textContent = formatMinuteValue(relatedValue);
      }
      const output = content.querySelector(`#${key}-output`);
      if (output) output.textContent = formatMinuteValue(value);
      minute.value = String(minuteSliderPosition(value, Number(minute.dataset.minuteMax)));
      return;
    }
    const number = event.target.closest('[data-setting-number]');
    if (number) {
      const key = number.dataset.settingNumber;
      const min = Number(number.min || 0), max = Number(number.max || 120);
      const value = Math.max(min, Math.min(max, Number(number.value) || 0));
      await state.update(draft => {
        draft.settings[key] = value;
        if (key === 'multiCardReplyMin' && Number(draft.settings.multiCardReplyMax) < value) draft.settings.multiCardReplyMax = value;
        if (key === 'multiCardReplyMax' && Number(draft.settings.multiCardReplyMin) > value) draft.settings.multiCardReplyMin = value;
        if (key === 'passiveReplyCountMin' && Number(draft.settings.passiveReplyCountMax ?? 2) < value) draft.settings.passiveReplyCountMax = value;
        if (key === 'passiveReplyCountMax' && Number(draft.settings.passiveReplyCountMin ?? 1) > value) draft.settings.passiveReplyCountMin = value;
        if (key === 'activeMessageCountMin' && Number(draft.settings.activeMessageCountMax ?? 2) < value) draft.settings.activeMessageCountMax = value;
        if (key === 'activeMessageCountMax' && Number(draft.settings.activeMessageCountMin ?? 1) > value) draft.settings.activeMessageCountMin = value;
        if (key === 'partnerPostCommentReplyDelayMin' && Number(draft.settings.partnerPostCommentReplyDelayMax ?? 60) < value) draft.settings.partnerPostCommentReplyDelayMax = value;
        if (key === 'partnerPostCommentReplyDelayMax' && Number(draft.settings.partnerPostCommentReplyDelayMin ?? 1) > value) draft.settings.partnerPostCommentReplyDelayMin = value;
        if (key === 'partnerMomentThreadReplyDelayMin' && Number(draft.settings.partnerMomentThreadReplyDelayMax ?? 60) < value) draft.settings.partnerMomentThreadReplyDelayMax = value;
        if (key === 'partnerMomentThreadReplyDelayMax' && Number(draft.settings.partnerMomentThreadReplyDelayMin ?? 1) > value) draft.settings.partnerMomentThreadReplyDelayMin = value;
        for (const [minKey,maxKey] of [['partnerMomentLikeDelayMin','partnerMomentLikeDelayMax'],['partnerMomentCommentDelayMin','partnerMomentCommentDelayMax']]) { if (key === minKey && Number(draft.settings[maxKey] ?? 60) < value) draft.settings[maxKey] = value; if (key === maxKey && Number(draft.settings[minKey] ?? 1) > value) draft.settings[minKey] = value; }
      });
      if (['multiCardReplyMin','multiCardReplyMax','passiveReplyCountMin','passiveReplyCountMax','activeMessageCountMin','activeMessageCountMax'].includes(key)) {
        const pair = key.startsWith('passiveReply') ? ['passiveReplyCountMin','passiveReplyCountMax'] : key.startsWith('activeMessage') ? ['activeMessageCountMin','activeMessageCountMax'] : ['multiCardReplyMin','multiCardReplyMax'];
        const minInput = content.querySelector(`[data-setting-number="${pair[0]}"]`);
        const maxInput = content.querySelector(`[data-setting-number="${pair[1]}"]`);
        if (minInput) minInput.value = String(state.get(`settings.${pair[0]}`)); if (maxInput) maxInput.value = String(state.get(`settings.${pair[1]}`));
      } else { number.value = String(value); if (key.startsWith('partnerPostCommentReplyDelay')) { const min = content.querySelector('[data-setting-number="partnerPostCommentReplyDelayMin"]'); const max = content.querySelector('[data-setting-number="partnerPostCommentReplyDelayMax"]'); if (min) min.value = String(state.get('settings.partnerPostCommentReplyDelayMin')); if (max) max.value = String(state.get('settings.partnerPostCommentReplyDelayMax')); } if (key.startsWith('partnerMomentLikeDelay') || key.startsWith('partnerMomentCommentDelay')) { const prefix = key.startsWith('partnerMomentLikeDelay') ? 'partnerMomentLikeDelay' : 'partnerMomentCommentDelay'; const min = content.querySelector(`[data-setting-number="${prefix}Min"]`); const max = content.querySelector(`[data-setting-number="${prefix}Max"]`); if (min) min.value = String(state.get(`settings.${prefix}Min`)); if (max) max.value = String(state.get(`settings.${prefix}Max`)); } if (key.startsWith('partnerMomentThreadReplyDelay')) { const min = content.querySelector('[data-setting-number="partnerMomentThreadReplyDelayMin"]'); const max = content.querySelector('[data-setting-number="partnerMomentThreadReplyDelayMax"]'); if (min) min.value = String(state.get('settings.partnerMomentThreadReplyDelayMin')); if (max) max.value = String(state.get('settings.partnerMomentThreadReplyDelayMax')); } }
      return;
    }
  };
  content.oninput = async event => {
    const momentProbability = event.target.closest('[data-moment-activity-probability]');
    if (momentProbability) { const key = momentProbability.dataset.momentActivityProbability; const value = Math.max(0, Math.min(100, Number(momentProbability.value) || 0)); await state.update(draft => { draft.settings.partnerActivities.moments[key] = value; }); const output = momentProbability.parentElement.querySelector('output'); if (output) output.textContent = `${value}%`; return; }
    const activityRange = event.target.closest('[data-activity-interval-range]');
    if (activityRange) { const type = activityRange.dataset.activityIntervalRange; const output = content.querySelector(`[data-activity-interval-output="${type}"]`); const number = content.querySelector(`[data-activity-interval="${type}"]`); if (output) output.textContent = activityRange.value; if (number) number.value = activityRange.value; return; }
    const minute = event.target.closest('[data-minute-range]');
    if (minute) {
      const output = content.querySelector(`#${minute.dataset.minuteRange}-output`);
      if (output) output.textContent = formatMinuteValue(minuteSliderValue(minute));
      return;
    }
    const probability = event.target.dataset.probability || event.target.dataset.probabilityNumber;
    if (probability) {
      const value = Math.max(0, Math.min(100, Number(event.target.value) || 0));
      await state.update(draft => { draft.settings[probability] = value; });
      const range = content.querySelector(`[data-probability="${probability}"]`);
      const number = content.querySelector(`[data-probability-number="${probability}"]`);
      const output = content.querySelector(`#${probability}-value`);
      if (range) range.value = String(value); if (number) number.value = String(value); if (output) output.textContent = `${value}%`;
      return;
    }
    const badge = event.target.dataset.settingText;
    if (badge === 'activeMessageBadge' && event.type === 'input') {
      const value = String(event.target.value || '').slice(0, 16);
      await state.update(draft => { draft.settings.activeMessageBadge = value; });
    }
  };
  content.querySelectorAll('[data-probability]').forEach(input => {
    const output = content.querySelector(`#${input.dataset.probability}-value`);
    if (output) output.textContent = `${Number(input.value) || 0}%`;
  });
}

function openLibrary() {
  window.dispatchEvent(new CustomEvent('icemist:open-library'));
  void refreshPartnerStatus();
}

async function runPartnerActivity(type, manual = false) {
  if (!ACTIVITY_LABELS[type]) throw new Error('未知的主动内容类型。');
  const config = state.get(`settings.partnerActivities.${type}`) || {};
  const legacyCount = Math.max(1, Math.min(30, Number(config.cardCount) || 1));
  const defaults = { moments: [1, 3], diary: [3, 8], letters: [2, 6] };
  const [defaultMin, defaultMax] = defaults[type];
  const minCount = Math.max(1, Math.min(30, Number(config.cardCountMin ?? (type === 'diary' ? defaultMin : legacyCount)) || defaultMin));
  const maxCount = Math.max(minCount, Math.min(30, Number(config.cardCountMax ?? (type === 'diary' ? defaultMax : Math.max(defaultMax, legacyCount))) || defaultMax));
  const requestedCount = minCount + Math.floor(Math.random() * (maxCount - minCount + 1));
  const content = composeLibraryText('replies', requestedCount);
  if (!content) throw new Error('主字卡目前为空，先上传一些字卡再试试。');
  const now = Date.now();
  if (type === 'diary' && new Date(now).getHours() < 22) throw new Error('齐司礼的日记只能在本机时间 22:00 后写入。');

  if (type === 'moments') {
    const momentConfig = state.get('settings.partnerActivities.moments') || {};
    const emojiPool = (state.get('libraries.emoji') || []).filter(item => item.enabled !== false && !item.blocked && String(item.text || '').trim());
    const imagePool = (state.get('libraries.stickers') || []).filter(item => item.enabled !== false && !item.blocked && String(item.image || '').startsWith('data:image/'));
    let postContent = content; const images = [];
    if (momentConfig.useKaomoji !== false && emojiPool.length && Math.random() * 100 < Number(momentConfig.kaomojiProbability ?? 10)) postContent += ` ${emojiPool[Math.floor(Math.random() * emojiPool.length)].text}`;
    if (momentConfig.useEmoji !== false && emojiPool.length && Math.random() * 100 < Number(momentConfig.emojiProbability ?? 10)) postContent += ` ${emojiPool[Math.floor(Math.random() * emojiPool.length)].text}`;
    if (imagePool.length && momentConfig.useStickers !== false && Math.random() * 100 < Number(momentConfig.stickerProbability ?? 30)) images.push(imagePool[Math.floor(Math.random() * imagePool.length)].image);
    if (imagePool.length && images.length < 6 && momentConfig.useImages !== false && Math.random() * 100 < Number(momentConfig.imageProbability ?? 30)) images.push(imagePool[Math.floor(Math.random() * imagePool.length)].image);
    await publishPartnerMoment({ content: postContent, images, notify: true });
  } else if (type === 'diary') {
    await addPartnerDiaryEntry({ title: '晚间日记', content, createdAt: now });
  } else if (type === 'letters') {
    await receivePartnerLetter({ title: '一封来信', content, createdAt: now });
  }
  await state.update(draft => { draft.data.activityLastRun[type] = now; });
  if (manual) toast(`已从主字卡库生成${ACTIVITY_LABELS[type]}内容。`);
}

async function checkAutomaticContent() {
  const settings = state.get('settings') || {};
  const now = Date.now();
  const lastRuns = state.get('data.activityLastRun') || {};

  if (settings.autoMessageEnabled) {
    const interval = Math.max(1, Number(settings.autoMessageIntervalMinutes) || 30) * 60000;
    if (now - (lastRuns.autoMessage || 0) >= interval) {
      const minCount = Math.max(1, Math.min(10, Number(settings.activeMessageCountMin ?? 1) || 1));
      const maxCount = Math.max(minCount, Math.min(10, Number(settings.activeMessageCountMax ?? 2) || 2));
      const count = minCount + Math.floor(Math.random() * (maxCount - minCount + 1));
      let sent = 0;
      for (let index = 0; index < count; index += 1) {
        const text = composeLibraryText('replies', 1);
        if (!text) break;
        await addPartnerGeneratedMessage(text, { active: true });
        sent += 1;
        if (index < count - 1) await new Promise(resolve => window.setTimeout(resolve, 180));
      }
      if (sent) await state.update(draft => { draft.data.activityLastRun.autoMessage = now; });
    }
  }

  if (settings.partnerPokeEnabled) {
    const interval = Math.max(1, Number(settings.partnerPokeIntervalMinutes) || 30) * 60000;
    if (now - Number(lastRuns.partnerPoke || 0) >= interval) {
      await state.update(draft => { draft.data.activityLastRun.partnerPoke = now; });
      if (Math.random() * 100 < Math.max(0, Math.min(100, Number(settings.partnerPokeProbability ?? 5)))) {
        const card = drawWeightedItem('pokes');
        if (card) await addMessage('partner', card.text, '', { isPoke: true });
      }
    }
  }

  const momentConfig = settings.partnerActivities?.moments || {};
  if (momentConfig.enabled) {
    const minInterval = Math.max(1, Number(momentConfig.intervalMinMinutes) || 1);
    const maxInterval = Math.max(minInterval, Number(momentConfig.intervalMaxMinutes) || 720);
    const nextInterval = Math.max(minInterval, Math.min(maxInterval, Number(state.get('data.activityNextIntervals.moments')) || minInterval));
    if (now - Number(lastRuns.moments || 0) >= nextInterval * 60000) {
      const today = new Date(now); const dayKey = `${today.getFullYear()}-${today.getMonth()+1}-${today.getDate()}`;
      const daily = state.get('data.activityDailyCounts.moments') || { date: '', count: 0 };
      const countToday = daily.date === dayKey ? Number(daily.count) || 0 : 0;
      if (countToday >= Math.max(1, Number(momentConfig.dailyMax) || 5)) {
        await state.update(draft => { draft.data.activityLastRun.moments = now; draft.data.activityNextIntervals.moments = Math.max(1, Number(momentConfig.cooldownMinutes) || 30); draft.data.activityDailyCounts.moments = { date: dayKey, count: countToday }; });
      } else {
        const next = minInterval + Math.random() * Math.max(0, maxInterval - minInterval);
        if (Math.random() * 100 < Math.max(0, Math.min(100, Number(momentConfig.postProbability ?? 40)))) {
          try {
            await runPartnerActivity('moments', false);
            await state.update(draft => { draft.data.activityDailyCounts.moments = { date: dayKey, count: countToday + 1 }; draft.data.activityNextIntervals.moments = next; });
          } catch (error) { console.warn('[Icemist] 自动朋友圈暂未执行：', error.message); await state.update(draft => { draft.data.activityLastRun.moments = now; draft.data.activityNextIntervals.moments = next; }); }
        } else {
          await state.update(draft => { draft.data.activityLastRun.moments = now; draft.data.activityNextIntervals.moments = next; });
        }
      }
    }
  }
  for (const type of ['diary', 'letters']) {
    const config = settings.partnerActivities?.[type] || {};
    if (!config.enabled) continue;
    if (type === 'diary' && new Date(now).getHours() < 22) continue;
    const interval = Math.max(1, Number(config.intervalMinutes) || (type === 'diary' ? 1440 : 2880)) * 60000;
    if (now - (lastRuns[type] || 0) < interval) continue;
    if (!drawWeightedItem('replies')) continue;
    try { await runPartnerActivity(type, false); }
    catch (error) { console.warn(`[Icemist] 自动${ACTIVITY_LABELS[type]}暂未执行：`, error.message); }
  }
}

function openToolDialog(title, eyebrow, body) {
  $('#chat-tool-title').textContent = title;
  $('#chat-tool-eyebrow').textContent = eyebrow;
  $('#chat-tool-body').innerHTML = body;
  $('#chat-tool-dialog').showModal();
}

function openChatSearch() {
  openToolDialog('搜索聊天', 'CHAT · SEARCH', '<label class="field-label" for="chat-search-input">搜索消息内容</label><input id="chat-search-input" class="text-input" type="search" placeholder="输入关键词…"><div id="chat-search-results" class="chat-tool-results"><p class="muted-note">输入关键词后显示匹配的聊天记录。</p></div>');
  const input = $('#chat-search-input');
  input.addEventListener('input', () => {
    const query = input.value.trim().toLocaleLowerCase();
    const messages = (state.get('data.messages') || []).filter(message => message.text?.toLocaleLowerCase().includes(query));
    activeToolSearchResults = query ? messages.slice(-100).reverse() : [];
    $('#chat-search-results').innerHTML = query
      ? activeToolSearchResults.length ? activeToolSearchResults.map(message => `<button type="button" class="chat-search-result" data-open-message="${escapeHTML(message.id)}"><strong>${message.sender === 'me' ? escapeHTML(state.get('profile.myName') || '我') : escapeHTML(state.get('profile.partnerName') || '齐司礼')}</strong><span>${escapeHTML(message.text.slice(0, 180))}</span><small>${new Date(message.createdAt).toLocaleString('zh-CN')}</small></button>`).join('') : '<p class="muted-note">没有找到匹配的消息。</p>'
      : '<p class="muted-note">输入关键词后显示匹配的聊天记录。</p>';
  });
  input.focus();
}

function openFavorites() {
  const favorites = favoriteMessageIds();
  const messages = (state.get('data.messages') || []).filter(message => favorites.has(message.id)).slice().reverse();
  const body = messages.length ? messages.map(message => `<button type="button" class="chat-search-result" data-open-message="${escapeHTML(message.id)}"><strong>${message.sender === 'me' ? escapeHTML(state.get('profile.myName') || '我') : escapeHTML(state.get('profile.partnerName') || '齐司礼')}</strong><span>${escapeHTML(message.text || '图片消息')}</span><small>${new Date(message.createdAt).toLocaleString('zh-CN')}</small></button>`).join('') : '<div class="empty-state chat-tool-empty"><strong>还没有收藏消息</strong><p>聊天记录旁边的星标可以收藏消息。</p></div>';
  openToolDialog('消息收藏夹', 'CHAT · FAVORITES', `<div class="chat-tool-results">${body}</div>`);
}

function openChatStats() {
  const messages = state.get('data.messages') || [];
  const mine = messages.filter(message => message.sender === 'me').length;
  const partner = messages.length - mine;
  const images = messages.filter(message => message.image).length;
  const favorites = favoriteMessageIds().size;
  const dates = messages.map(message => Number(message.createdAt)).filter(Number.isFinite).sort((a, b) => a - b);
  const range = dates.length ? `${new Date(dates[0]).toLocaleDateString('zh-CN')} 至 ${new Date(dates.at(-1)).toLocaleDateString('zh-CN')}` : '暂无记录';
  const body = `<div class="chat-stats-grid"><div><strong>${messages.length}</strong><span>全部消息</span></div><div><strong>${mine}</strong><span>我发送</span></div><div><strong>${partner}</strong><span>齐司礼发送</span></div><div><strong>${images}</strong><span>图片消息</span></div><div><strong>${favorites}</strong><span>收藏消息</span></div><div><strong>${new Set(dates.map(stamp => new Date(stamp).toDateString())).size}</strong><span>聊天天数</span></div></div><p class="muted-note">记录范围：${range}</p>`;
  openToolDialog('聊天统计', 'CHAT · STATISTICS', body);
}

function buildWordFrequency(text) {
  const counts = new Map();
  const tokens = String(text || '').toLowerCase().match(/[\u4e00-\u9fff]{2,}|[a-z0-9]{2,}/g) || [];
  for (const token of tokens) {
    const parts = /^[\u4e00-\u9fff]+$/.test(token) && token.length > 3
      ? Array.from({ length: token.length - 1 }, (_, index) => token.slice(index, index + 2))
      : [token];
    for (const part of parts) {
      if (STOP_WORDS.has(part) || /^\d+$/.test(part)) continue;
      counts.set(part, (counts.get(part) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 36);
}

function openWordCloud() {
  const text = (state.get('data.messages') || []).map(message => message.text || '').join(' ');
  const words = buildWordFrequency(text);
  const body = words.length
    ? `<div class="chat-word-cloud">${words.map(([word, count], index) => `<span class="word-cloud-item size-${Math.min(4, Math.max(1, 4 - Math.floor(index / 9)))}" title="出现 ${count} 次">${escapeHTML(word)}<small>${count}</small></span>`).join('')}</div><p class="muted-note">根据本机聊天文字进行简单词频统计，图片内容不会参与计算。</p>`
    : '<div class="empty-state chat-tool-empty"><strong>暂时没有足够的文字</strong><p>多聊几句后，这里会逐渐形成词云。</p></div>';
  openToolDialog('聊天词云', 'CHAT · WORD CLOUD', body);
}

function openEmojiPicker() {
  const emojiItems = (state.get('libraries.emoji') || []).filter(item => !item.blocked && item.enabled !== false && item.text);
  const stickerItems = (state.get('libraries.stickers') || []).filter(item => !item.blocked && item.enabled !== false && item.image);
  const emojis = emojiItems.map(item => `<button type="button" class="emoji-choice" data-send-emoji="${escapeHTML(item.text)}">${escapeHTML(item.text)}</button>`).join('');
  const stickers = stickerItems.map(item => `<button type="button" class="sticker-choice" data-send-sticker="${escapeHTML(item.id)}"><img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.name || '表情包')}"></button>`).join('');
  openToolDialog('Emoji 与表情包', 'CHAT · EMOJI', `${emojis ? `<h3 class="tool-section-title">Emoji</h3><div class="emoji-choice-grid">${emojis}</div>` : ''}${stickers ? `<h3 class="tool-section-title">图片表情包</h3><div class="sticker-choice-grid">${stickers}</div>` : ''}${!emojis && !stickers ? '<div class="empty-state chat-tool-empty"><strong>还没有表情素材</strong><p>在设置 → 聊天设置 → 表情素材中上传。</p></div>' : ''}<button class="soft-button" type="button" data-action="open-library-from-tool">管理表情素材</button>`);
}

function openBatchComposer() {
  openToolDialog('批量发送', 'CHAT · MULTI SEND', '<form id="chat-batch-form"><label class="field-label" for="chat-batch-input">每行一条消息</label><textarea id="chat-batch-input" class="text-input" rows="8" maxlength="12000" placeholder="第一条消息\n第二条消息\n第三条消息"></textarea><p class="muted-note">发送时会按顺序逐条放入聊天记录，不会合并成一条长消息。</p><button class="primary-button" type="submit">按顺序发送</button></form>');
}

async function toggleFavorite(messageId) {
  const target = (state.get('data.messages') || []).find(item => item.id === messageId);
  if (!target || target.sender !== 'partner' || target.retracted) return;
  const current = favoriteMessageIds();
  const already = current.has(messageId);
  await state.update(draft => {
    draft.data.favorites ??= [];
    if (already) {
      draft.data.favorites = draft.data.favorites.filter(item => (typeof item === 'string' ? item : item?.messageId) !== messageId);
    } else {
      draft.data.favorites.push({ type: 'message', messageId, createdAt: Date.now() });
    }
  });
  toast(already ? '已取消收藏。' : '已收藏这条消息。');
}

async function refreshPartnerStatus() {
  const element = $('#chat-partner-status');
  if (!element) return;
  const current = state.get('data.activePartnerStatus');
  const libraries = state.get('libraries.statuses') || [];
  const currentItem = current ? libraries.find(item => item.id === current.id && item.enabled !== false && !item.blocked && String(item.text || '').trim() && !weightFor('statuses', String(item.group || '').trim() || '__ungrouped').disabled) : null;
  const picked = currentItem || drawWeightedItem('statuses');
  if (!picked) {
    element.hidden = true;
    element.textContent = '';
    if (current) await state.update(draft => { draft.data.activePartnerStatus = null; });
    return;
  }
  element.textContent = picked.text;
  element.hidden = false;
  if (!currentItem || current?.id !== picked.id) {
    await state.update(draft => { draft.data.activePartnerStatus = { id: picked.id, text: picked.text, updatedAt: Date.now() }; });
  }
}

function applyChatLayoutSettings() {
  const screen = $('#screen-chat');
  const workspace = $('.chat-workspace');
  const settings = state.get('settings') || {};
  screen?.classList.toggle('is-immersive', Boolean(settings.immersiveChat));
  workspace?.classList.toggle('is-composer-folded', Boolean(settings.composerFolded));
  const immersionButton = $('[data-action="toggle-immersive"]');
  if (immersionButton) immersionButton.textContent = settings.immersiveChat ? '退出沉浸' : '沉浸';
  const foldButton = $('[data-action="toggle-composer"]');
  if (foldButton) foldButton.textContent = settings.composerFolded ? '展开输入' : '收起输入';
}

async function toggleSetting(key) {
  await state.update(draft => { draft.settings[key] = !draft.settings[key]; });
  applyChatLayoutSettings();
}

async function sendPoke() {
  const card = drawWeightedItem('pokes');
  if (!card) { toast('拍一拍字卡目前为空，先在内容库添加内容。'); return; }
  await addMessage('partner', card.text, '', { isPoke: true });
  toast('齐司礼拍了拍你。');
}

function openMyPokePicker() {
  const items = (state.get('libraries.myPokes') || []).filter(item => item.enabled !== false && !item.blocked && String(item.text || '').trim());
  const body = items.length ? items.map(item => `<button type="button" class="poke-choice" data-send-my-poke="${escapeHTML(item.id)}">${escapeHTML(item.text)}</button>`).join('') : '<p class="muted-note">我的拍一拍文案库还是空的，可以先去氛围感配置里新增内容。</p>';
  const dialog = $('#chat-tool-dialog');
  $('#chat-tool-title').textContent = '我的拍一拍';
  $('#chat-tool-eyebrow').textContent = 'POKE · MY LIBRARY';
  $('#chat-tool-body').innerHTML = `<div class="poke-picker-list">${body}</div><button type="button" class="soft-button" data-action="open-library-from-tool">管理拍一拍文案</button>`;
  dialog.showModal();
}

function scrollToMessage(messageId) {
  $('#chat-tool-dialog')?.close();
  window.setTimeout(() => {
    const message = [...$('#chat-message-list').querySelectorAll('[data-message-id]')].find(item => item.dataset.messageId === messageId);
    if (!message) return;
    message.scrollIntoView({ behavior: 'smooth', block: 'center' });
    message.classList.add('is-search-highlight');
    window.setTimeout(() => message.classList.remove('is-search-highlight'), 1700);
  }, 80);
}

function bindToolDialog() {
  const dialog = $('#chat-tool-dialog');
  dialog.addEventListener('click', async event => {
    if (event.target.closest('[data-tool-close]')) { dialog.close(); return; }
    const openMessage = event.target.closest('[data-open-message]')?.dataset.openMessage;
    if (openMessage) { scrollToMessage(openMessage); return; }
    const emoji = event.target.closest('[data-send-emoji]')?.dataset.sendEmoji;
    if (emoji) { dialog.close(); await addMessage('me', emoji); await maybeAutoReply(); return; }
    const stickerId = event.target.closest('[data-send-sticker]')?.dataset.sendSticker;
    if (stickerId) { const sticker = (state.get('libraries.stickers') || []).find(item => item.id === stickerId); if (sticker?.image) { dialog.close(); await addMessage('me', '', sticker.image, { isSticker: true }); await maybeAutoReply(); } return; }
    if (event.target.closest('[data-action="open-library-from-tool"]')) { dialog.close(); activeLibraryMainTab = 'vibe'; activeLibraryVibeTab = 'pokes'; activePokeOwner = 'me'; openLibrary(); }
    const myPokeId = event.target.closest('[data-send-my-poke]')?.dataset.sendMyPoke;
    if (myPokeId) { const card = (state.get('libraries.myPokes') || []).find(item => item.id === myPokeId); if (card) { dialog.close(); await addMessage('me', card.text, '', { isPoke: true }); } return; }
  });
  dialog.addEventListener('submit', async event => {
    const creator = event.target.closest('#library-entry-create-form');
    if (creator) { event.preventDefault(); const type = creator.dataset.libraryType; const text = String(creator.elements.text.value || '').trim(); const group = String(creator.elements.group.value || '').trim(); if (!text) { toast('文案不能为空。'); return; } const duplicate = (state.get(`libraries.${type}`) || []).some(entry => normalizedDuplicateKey(entry.text) === normalizedDuplicateKey(text)); if (duplicate) { toast('这条内容已经存在，已跳过重复项。'); return; } await state.update(draft => { draft.libraries[type] ??= []; draft.libraries[type].push({ id: makeId('lib'), text, group, blocked: false, enabled: true }); draft.weights[type] ??= {}; }); dialog.close(); renderLibraryDialog(); bindLibrarySettings(); toast('文案已新增。'); return; }
    const editor = event.target.closest('#library-entry-edit-form');
    if (editor) {
      event.preventDefault();
      const type = editor.dataset.libraryType, id = editor.dataset.libraryId;
      const text = String(editor.elements.text.value || '').trim();
      const group = String(editor.elements.group.value || '').trim();
      if (!text) { toast('文案不能为空。'); return; }
      const duplicate = (state.get(`libraries.${type}`) || []).some(entry => entry.id !== id && normalizedDuplicateKey(entry.text) === normalizedDuplicateKey(text));
      if (duplicate) { toast('修改后的文案与现有内容重复。'); return; }
      await state.update(draft => { const item = (draft.libraries[type] || []).find(entry => entry.id === id); if (item) { item.text = text; item.group = group; } });
      dialog.close(); renderLibraryDialog(); bindLibrarySettings(); toast('文案已保存。'); return;
    }
    const form = event.target.closest('#chat-batch-form');
    if (!form) return;
    event.preventDefault();
    const lines = $('#chat-batch-input').value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!lines.length) { toast('请先填写要发送的消息。'); return; }
    if (lines.length > 50) { toast('一次最多批量发送 50 条消息。'); return; }
    dialog.close();
    for (const line of lines) {
      await addMessage('me', line);
      await new Promise(resolve => window.setTimeout(resolve, 160));
    }
    await maybeAutoReply();
    toast(`已发送 ${lines.length} 条消息。`);
  });
}

let voiceCallStartedAt = 0;
let voiceCallTimer = null;
let voiceCallTimeout = null;
let voiceCallDecisionTimer = null;
let voiceCallMinimized = false;
let activeCall = null;
let incomingCallTimer = null;
const CALL_RING_TIMEOUT_MS = 30_000;

function formatSeconds(total) {
  const seconds = Math.max(0, Math.floor(total));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
function updateCallClock() {
  const time = formatSeconds((Date.now() - voiceCallStartedAt) / 1000);
  const full = $('#voice-call-duration'); const mini = $('#voice-call-mini-duration');
  if (full) full.textContent = time; if (mini) mini.textContent = time;
}
function setCallAvatar() {
  const profile = state.get('profile') || {};
  const avatar = $('#voice-call-avatar'); const miniAvatar = $('#voice-call-mini-avatar');
  const html = profile.partnerAvatar ? `<img src="${escapeHTML(profile.partnerAvatar)}" alt="">` : '<span>齐</span>';
  if (avatar) avatar.innerHTML = html;
  if (miniAvatar) miniAvatar.innerHTML = html;
  $('#voice-call-remark').textContent = profile.chatRemark || profile.partnerName || '齐司礼';
}
function showCallWindow({ direction, pending = false }) {
  const overlay = $('#voice-call-overlay'); if (!overlay) return;
  setCallAvatar();
  overlay.hidden = false; overlay.classList.remove('is-minimized');
  overlay.querySelector('.voice-call-window').hidden = false;
  overlay.querySelector('.voice-call-pill').hidden = true;
  const stateNode = $('#voice-call-state');
  if (stateNode) stateNode.textContent = pending ? (direction === 'outgoing' ? '正在呼叫齐司礼…' : '齐司礼正在呼叫你') : '通话中';
  const clock = $('#voice-call-duration'); if (clock && pending) clock.textContent = '等待接听';
  const actions = $('#voice-call-actions');
  if (actions) actions.innerHTML = pending && direction === 'outgoing'
    ? '<button type="button" class="soft-button" data-call-hangup>取消呼叫</button>'
    : pending ? '<button type="button" class="voice-call-hangup" data-call-reject>拒绝</button><button type="button" class="primary-button" data-call-answer>接听</button>'
    : '<button type="button" class="voice-call-hangup" data-call-hangup>挂断</button>';
  const minimize = overlay.querySelector('[data-call-minimize]'); if (minimize) minimize.hidden = pending;
}
async function appendCallRecord(status, direction, durationSeconds = 0, note = '') {
  const record = { status, direction, durationSeconds: Math.max(0, Math.floor(durationSeconds)), note, createdAt: Date.now() };
  await state.update(draft => {
    draft.data.messages ??= [];
    draft.data.messages.push({ id: makeId('call'), sender: 'system', text: '', image: '', callRecord: record, createdAt: record.createdAt, read: true });
    draft.data.callRecords ??= [];
    draft.data.callRecords.push(record);
    if (draft.data.callRecords.length > 500) draft.data.callRecords.splice(0, draft.data.callRecords.length - 500);
  });
  renderChat();
}
function clearCallTimers() {
  if (voiceCallTimer) clearInterval(voiceCallTimer);
  if (voiceCallTimeout) clearTimeout(voiceCallTimeout);
  if (voiceCallDecisionTimer) clearTimeout(voiceCallDecisionTimer);
  voiceCallTimer = null; voiceCallTimeout = null; voiceCallDecisionTimer = null;
}
function beginConnectedCall() {
  clearCallTimers();
  voiceCallStartedAt = Date.now();
  activeCall.startedAt = voiceCallStartedAt;
  showCallWindow({ direction: activeCall.direction, pending: false });
  updateCallClock();
  voiceCallTimer = setInterval(updateCallClock, 1000);
}
function startOutgoingCall() {
  if (activeCall) { toast('当前已有通话。'); return; }
  const settings = state.get('settings') || {};
  const timeoutMs = Math.max(10, Math.min(180, Number(settings.outgoingCallRingTimeoutSeconds) || 30)) * 1000;
  activeCall = { direction: 'outgoing', status: 'ringing', startedAt: 0 };
  showCallWindow({ direction: 'outgoing', pending: true });
  const decisionDelay = Math.min(timeoutMs - 1000, 3500 + Math.floor(Math.random() * 6500));
  voiceCallDecisionTimer = setTimeout(async () => {
    if (!activeCall || activeCall.status !== 'ringing' || activeCall.direction !== 'outgoing') return;
    const probability = Math.max(0, Math.min(100, Number(settings.outgoingCallAnswerProbability ?? 70)));
    if (Math.random() * 100 < probability) {
      activeCall.status = 'connected';
      beginConnectedCall();
      return;
    }
    const call = activeCall;
    clearCallTimers(); activeCall = null; voiceCallStartedAt = 0; voiceCallMinimized = false;
    const overlay = $('#voice-call-overlay');
    if (overlay) { overlay.hidden = true; overlay.classList.remove('is-minimized'); }
    await appendCallRecord('partner_rejected', call.direction, 0, '齐司礼暂时没有接听');
  }, decisionDelay);
  voiceCallTimeout = setTimeout(async () => {
    if (!activeCall || activeCall.status !== 'ringing' || activeCall.direction !== 'outgoing') return;
    const call = activeCall;
    clearCallTimers(); activeCall = null; voiceCallStartedAt = 0; voiceCallMinimized = false;
    const overlay = $('#voice-call-overlay');
    if (overlay) { overlay.hidden = true; overlay.classList.remove('is-minimized'); }
    await appendCallRecord('no_answer', call.direction, 0, '呼叫超时，未接通');
  }, timeoutMs);
}
function showIncomingCall() {
  if (activeCall || document.hidden || !state.get('settings.incomingCallEnabled')) return;
  activeCall = { direction: 'incoming', status: 'ringing', startedAt: 0 };
  showCallWindow({ direction: 'incoming', pending: true });
  const stateNode = $('#voice-call-state'); if (stateNode) stateNode.textContent = '齐司礼正在呼叫你…';
  voiceCallTimeout = setTimeout(async () => {
    if (!activeCall || activeCall.status !== 'ringing' || activeCall.direction !== 'incoming') return;
    clearCallTimers();
    activeCall = null; voiceCallStartedAt = 0; voiceCallMinimized = false;
    const overlay = $('#voice-call-overlay');
    if (overlay) { overlay.hidden = true; overlay.classList.remove('is-minimized'); }
    await appendCallRecord('no_answer', 'incoming', 0, '未接听，等待超时');
  }, CALL_RING_TIMEOUT_MS);
}
async function answerCall() {
  if (!activeCall || activeCall.status !== 'ringing') return;
  if (voiceCallTimeout) clearTimeout(voiceCallTimeout);
  activeCall.status = 'connected'; beginConnectedCall();
}
async function rejectCall(byPartner = false) {
  if (!activeCall) return;
  clearCallTimers();
  const call = activeCall; activeCall = null; voiceCallStartedAt = 0; voiceCallMinimized = false;
  const overlay = $('#voice-call-overlay');
  if (overlay) { overlay.hidden = true; overlay.classList.remove('is-minimized'); }
  await appendCallRecord(call.direction === 'incoming' ? 'user_rejected' : 'partner_rejected', call.direction, 0, byPartner ? '对方拒绝接听' : '已拒绝');
}
async function endSimulatedVoiceCall() {
  if (!activeCall) return;
  const call = activeCall;
  if (call.status === 'ringing') {
    clearCallTimers(); activeCall = null; voiceCallStartedAt = 0; voiceCallMinimized = false;
    const overlay = $('#voice-call-overlay'); if (overlay) { overlay.hidden = true; overlay.classList.remove('is-minimized'); }
    await appendCallRecord(call.direction === 'outgoing' ? 'cancelled' : 'user_rejected', call.direction, 0, call.direction === 'outgoing' ? '已取消呼叫' : '已拒绝来电');
    return;
  }
  const duration = Math.max(0, Math.floor((Date.now() - call.startedAt) / 1000));
  clearCallTimers(); activeCall = null; voiceCallStartedAt = 0; voiceCallMinimized = false;
  const overlay = $('#voice-call-overlay');
  if (overlay) { overlay.hidden = true; overlay.classList.remove('is-minimized'); }
  await appendCallRecord('connected', call.direction, duration, '通话已结束');
}
function minimizeSimulatedVoiceCall() {
  const overlay = $('#voice-call-overlay'); if (!overlay || !activeCall || activeCall.status !== 'connected') return;
  voiceCallMinimized = true; overlay.classList.add('is-minimized');
  overlay.querySelector('.voice-call-window').hidden = true;
  overlay.querySelector('.voice-call-pill').hidden = false; updateCallClock();
}
function expandSimulatedVoiceCall() {
  const overlay = $('#voice-call-overlay'); if (!overlay) return;
  voiceCallMinimized = false; overlay.classList.remove('is-minimized');
  overlay.querySelector('.voice-call-window').hidden = false;
  overlay.querySelector('.voice-call-pill').hidden = true; updateCallClock();
}
function scheduleIncomingCall() {
  if (incomingCallTimer) clearInterval(incomingCallTimer);
  incomingCallTimer = setInterval(() => {
    const settings = state.get('settings') || {};
    const interval = Math.max(1, Number(settings.incomingCallIntervalMinutes) || 360) * 60000;
    const last = Number(state.get('data.activityLastRun.incomingCall') || 0);
    if (settings.incomingCallEnabled && !activeCall && !document.hidden && Date.now() - last >= interval) {
      void state.update(draft => { draft.data.activityLastRun.incomingCall = Date.now(); });
      showIncomingCall();
    }
  }, 15000);
}

function bindCallPillDrag() {
  const pill = $('.voice-call-pill');
  if (!pill || pill.dataset.dragBound) return;
  pill.dataset.dragBound = 'true';
  let drag = null;
  pill.addEventListener('pointerdown', event => {
    const rect = pill.getBoundingClientRect();
    drag = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
    pill.setPointerCapture?.(event.pointerId);
  });
  pill.addEventListener('pointermove', event => {
    if (!drag) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (!drag.moved) return;
    const left = Math.max(8, Math.min(window.innerWidth - pill.offsetWidth - 8, drag.left + dx));
    const top = Math.max(8, Math.min(window.innerHeight - pill.offsetHeight - 8, drag.top + dy));
    pill.style.left = `${left}px`; pill.style.top = `${top}px`; pill.style.bottom = 'auto'; pill.style.transform = 'none';
  });
  const end = () => { if (drag?.moved) pill.dataset.dragged = 'true'; drag = null; };
  pill.addEventListener('pointerup', end); pill.addEventListener('pointercancel', end);
  pill.addEventListener('click', event => { if (pill.dataset.dragged === 'true') { event.stopImmediatePropagation(); pill.dataset.dragged = 'false'; } }, true);
}

export function initChat() {
  renderChat();
  renderComposerQuote();
  applyChatLayoutSettings();
  router.subscribe(screen => { if (screen === 'chat') { renderChat(); requestAnimationFrame(() => { const list = $('#chat-message-list'); if (list) list.scrollTop = list.scrollHeight; }); } });
  void refreshPartnerStatus();
  bindToolDialog();
  scheduleIncomingCall();
  bindCallPillDrag();

  $('#chat-compose-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const input = $('#chat-compose-input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    input.style.height = '';
    await addMessage('me', text);
    await maybeAutoReply();
  });

  $('#chat-compose-input')?.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      $('#chat-compose-form').requestSubmit();
    }
  });
  $('#chat-compose-input')?.addEventListener('input', event => {
    event.target.style.height = 'auto';
    event.target.style.height = `${Math.min(110, event.target.scrollHeight)}px`;
  });
  $('#chat-message-list')?.addEventListener('keydown', event => { if ((event.key === 'Enter' || event.key === ' ') && (event.target.classList.contains('chat-bubble') || event.target.classList.contains('chat-call-record'))) { event.preventDefault(); (event.target.closest('.chat-message')?.querySelector('.chat-bubble') || event.target.closest('.chat-call-record-shell')?.querySelector('.chat-call-record'))?.click(); } });
  document.addEventListener('pointerdown', event => {
    if (event.target.closest('#chat-message-list .chat-message')) return;
    if (event.target.closest('#chat-message-list .chat-call-record-shell')) return;
    $$('#chat-message-list .chat-message.is-actions-open, #chat-message-list .chat-call-record-shell.is-actions-open').forEach(node => {
      node.classList.remove('is-actions-open');
      const menu = node.querySelector('.message-action-menu');
      if (menu) menu.hidden = true;
    });
  });

  $('#chat-image-input')?.addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      if (!file.type.startsWith('image/')) throw new Error('请选择图片文件。');
      if (file.size > 8 * 1024 * 1024) throw new Error('图片不能超过 8MB。');
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('图片读取失败。'));
        reader.readAsDataURL(file);
      });
      await addMessage('me', '', data);
      await maybeAutoReply();
    } catch (error) { toast(error.message || '图片读取失败。'); }
    finally { event.target.value = ''; }
  });

  document.addEventListener('click', async event => {
    if (event.target.closest('[data-action="edit-chat-remark"]')) {
      const current = state.get('profile.chatRemark') || state.get('profile.partnerName') || '齐司礼';
      const next = window.prompt('修改聊天顶部备注', current);
      if (next !== null && next.trim()) { await state.update(draft => { draft.profile.chatRemark = next.trim().slice(0, 24); }); const label = $('#chat-remark'); if (label) label.textContent = next.trim().slice(0, 24); }
      return;
    }
    if (event.target.closest('[data-action="voice-call"]')) { startOutgoingCall(); return; }
    if (event.target.closest('[data-call-minimize]')) { minimizeSimulatedVoiceCall(); return; }
    if (event.target.closest('[data-call-expand]')) { expandSimulatedVoiceCall(); return; }
    if (event.target.closest('[data-call-hangup]')) { await endSimulatedVoiceCall(); return; }
    if (event.target.closest('[data-call-answer]')) { await answerCall(); return; }
    if (event.target.closest('[data-call-reject]')) { await rejectCall(false); return; }
    if (event.target.closest('[data-action="continue-partner"]')) { const settings = state.get('settings') || {}; const min = Math.max(1, Math.min(10, Number(settings.activeMessageCountMin ?? 1) || 1)); const max = Math.max(min, Math.min(10, Number(settings.activeMessageCountMax ?? 2) || 2)); const count = min + Math.floor(Math.random() * (max - min + 1)); let sent = 0; for (let i = 0; i < count; i += 1) { const text = composeLibraryText('replies', 1); if (!text) break; await addPartnerGeneratedMessage(text, { active: true }); sent += 1; if (i < count - 1) await new Promise(resolve => window.setTimeout(resolve, 180)); } if (!sent) toast('主字卡目前为空，先上传一些内容。'); return; }
    if (event.target.closest('[data-action="open-qna"]')) { showQna(); return; }
    if (event.target.closest('[data-action="open-library"]')) { openLibrary(); return; }
    if (event.target.closest('[data-action="open-search"]')) { openChatSearch(); return; }
    if (event.target.closest('[data-action="open-favorites"]')) { openFavorites(); return; }
    if (event.target.closest('[data-action="open-chat-stats"]')) { openChatStats(); return; }
    if (event.target.closest('[data-action="open-word-cloud"]')) { openWordCloud(); return; }
    if (event.target.closest('[data-action="open-emoji"]')) { openEmojiPicker(); return; }
    if (event.target.closest('[data-action="open-my-poke"]')) { openMyPokePicker(); return; }
    if (event.target.closest('[data-action="batch-send"]')) { openBatchComposer(); return; }
    if (event.target.closest('[data-action="partner-poke"]')) { await sendPoke(); return; }
    if (event.target.closest('[data-action="toggle-immersive"]')) { await toggleSetting('immersiveChat'); return; }
    if (event.target.closest('[data-action="toggle-composer"]')) { composerWasFocused = document.activeElement === $('#chat-compose-input'); await toggleSetting('composerFolded'); if (!state.get('settings.composerFolded') && composerWasFocused) $('#chat-compose-input')?.focus(); return; }
    const retractToggle = event.target.closest('[data-retraction-toggle]');
    if (retractToggle) {
      const original = $('#chat-message-list').querySelector(`[data-retraction-original="${CSS.escape(retractToggle.dataset.retractionToggle)}"]`);
      if (original) original.hidden = !original.hidden;
      return;
    }
    const cancelQuote = event.target.closest('[data-cancel-quote]');
    if (cancelQuote) { pendingQuote = null; renderComposerQuote(); return; }
    const replyMessageId = event.target.closest('[data-reply-message]')?.dataset.replyMessage;
    if (replyMessageId) {
      const target = (state.get('data.messages') || []).find(item => item.id === replyMessageId);
      if (!target) return;
      pendingQuote = createQuoteSnapshot(target);
      renderComposerQuote();
      $('#chat-compose-input')?.focus();
      $('#chat-compose-form')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    const quoteTargetId = event.target.closest('[data-quote-target]')?.dataset.quoteTarget;
    if (quoteTargetId) {
      const target = [...($('#chat-message-list')?.querySelectorAll('[data-message-id]') || [])].find(item => item.dataset.messageId === quoteTargetId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.add('is-quote-target-highlight');
        window.setTimeout(() => target.classList.remove('is-quote-target-highlight'), 1800);
      } else toast('原消息已不在当前聊天记录中，但引用内容仍然保留。');
      return;
    }
    const editMessageId = event.target.closest('[data-edit-message]')?.dataset.editMessage;
    if (editMessageId) {
      const message = (state.get('data.messages') || []).find(item => item.id === editMessageId);
      if (!message || message.sender !== 'me') return;
      const edited = window.prompt('编辑这条消息', message.text || '');
      if (edited !== null && edited.trim()) {
        await state.update(draft => { const item = (draft.data.messages || []).find(entry => entry.id === editMessageId); if (item && item.sender === 'me') { item.text = edited.trim().slice(0, 2000); item.editedAt = Date.now(); } });
      }
      return;
    }
    const deleteMessageId = event.target.closest('[data-delete-message]')?.dataset.deleteMessage;
    if (deleteMessageId) {
      if (!window.confirm('确定删除这条消息吗？删除后无法恢复。')) return;
      await state.update(draft => {
        draft.data.messages = (draft.data.messages || []).filter(item => item.id !== deleteMessageId);
        draft.data.favorites = (draft.data.favorites || []).filter(item => (typeof item === 'string' ? item : item?.messageId) !== deleteMessageId);
        draft.data.qnaHistory = (draft.data.qnaHistory || []).filter(item => item.messageId !== deleteMessageId);
      });
      toast('消息已删除。');
      return;
    }
    const favorite = event.target.closest('[data-favorite-message]')?.dataset.favoriteMessage;
    if (favorite) { const item = (state.get('data.messages') || []).find(message => message.id === favorite); if (item?.sender === 'partner') await toggleFavorite(favorite); return; }
    const clickedArticle = event.target.closest('.chat-message, .chat-call-record-shell');
    const clickedBubble = event.target.closest('.chat-bubble, .chat-call-record');
    $$('#chat-message-list .chat-message.is-actions-open, #chat-message-list .chat-call-record-shell.is-actions-open').forEach(node => { if (node !== clickedArticle || !clickedBubble) { node.classList.remove('is-actions-open'); const menu = node.querySelector('.message-action-menu'); if (menu) menu.hidden = true; } });
    if (clickedArticle && clickedBubble) {
      clickedArticle.classList.toggle('is-actions-open');
      const menu = clickedArticle.querySelector('.message-action-menu');
      if (menu) menu.hidden = !clickedArticle.classList.contains('is-actions-open');
    }
  });

  state.subscribe(() => {
    if (router.current === 'chat') renderChat();
    applyChatLayoutSettings();
  });

  const handleSettingsPanelOpen = event => {
    const panel = event.detail?.panel;
    if (panel === 'chat') {
      renderChatSettings();
      bindChatSettings();
      if (event.detail?.tab) selectChatSettingsTab(event.detail.tab);
    }
  };
  window.addEventListener('icemist:settings-panel-open', handleSettingsPanelOpen);

  // Standalone card/material library dialog. Keep its content, footer and close controls
  // in one working interaction flow; the previous version dispatched an event with no listener.
  window.addEventListener('icemist:open-library', () => {
    renderLibraryDialog();
    bindLibrarySettings();
    const libraryDialog = $('#library-dialog');
    if (libraryDialog && !libraryDialog.open) libraryDialog.showModal();
    void refreshPartnerStatus();
  });
  const libraryDialog = $('#library-dialog');
  if (libraryDialog) {
    libraryDialog.addEventListener('click', event => {
      if (event.target.closest('[data-library-close]')) {
        libraryDialog.close();
        return;
      }
      if (event.target.closest('[data-library-bottom-add]')) {
        const activePane = libraryDialog.querySelector('[data-library-main-pane]:not([hidden])');
        const field = activePane?.querySelector('[data-new-text]');
        field?.focus({ preventScroll: true });
        if (field) field.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });
    libraryDialog.addEventListener('click', event => {
      if (event.target === libraryDialog) libraryDialog.close();
    });
  }

  automationTimer = window.setInterval(() => { void checkAutomaticContent(); }, 30000);
  window.addEventListener('pagehide', () => { if (automationTimer) window.clearInterval(automationTimer); }, { once: true });
}
