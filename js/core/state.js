import { createDefaultState } from '../config.js';
import { storage } from './storage.js';

const clone = value => structuredClone(value);
let currentState = createDefaultState();
let saveQueue = Promise.resolve();
const listeners = new Set();
const normalizeCardText = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();

function deepMerge(defaultValue, savedValue) {
  if (Array.isArray(savedValue)) return clone(savedValue);
  if (!savedValue || typeof savedValue !== 'object') return savedValue === undefined ? clone(defaultValue) : savedValue;
  if (!defaultValue || typeof defaultValue !== 'object' || Array.isArray(defaultValue)) return clone(savedValue);
  const result = clone(defaultValue);
  for (const [key, value] of Object.entries(savedValue)) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') continue;
    result[key] = key in result ? deepMerge(result[key], value) : clone(value);
  }
  return result;
}

export function normalizeState(saved) {
  const defaults = createDefaultState();
  const normalized = deepMerge(defaults, saved || {});
  normalized.schemaVersion = defaults.schemaVersion;
  normalized.profile ??= defaults.profile;
  normalized.appearance ??= defaults.appearance;
  normalized.settings ??= defaults.settings;
  normalized.libraries ??= defaults.libraries;
  normalized.weights ??= defaults.weights;
  normalized.data ??= defaults.data;
  normalized.meta ??= defaults.meta;
  for (const key of Object.keys(defaults.libraries)) if (!Array.isArray(normalized.libraries[key])) normalized.libraries[key] = [];
  // Alpha 8: unify legacy per-channel partner text pools into one shared main-card library.
  // Preserve the original arrays in legacyArchive before clearing their active aliases.
  if (!normalized.meta.libraryMergeAlpha8) {
    const legacyBuckets = ['moments', 'diary', 'letters'];
    const archived = {};
    const archivedWeights = {};
    const merged = [...(normalized.libraries.replies || [])];
    const seenText = new Set(merged.map(item => normalizeCardText(item?.text)).filter(Boolean));
    const seenIds = new Set(merged.map(item => item?.id).filter(Boolean));
    normalized.weights.replies ??= {};
    for (const bucket of legacyBuckets) {
      const items = Array.isArray(normalized.libraries[bucket]) ? normalized.libraries[bucket] : [];
      archived[bucket] = clone(items);
      archivedWeights[bucket] = clone(normalized.weights[bucket] || {});
      for (const item of items) {
        const text = String(item?.text || '').trim();
        const normalizedText = normalizeCardText(text);
        if (!normalizedText || seenText.has(normalizedText)) continue;
        let id = item?.id || `main-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        if (seenIds.has(id)) id = `${bucket}-${id}`;
        seenIds.add(id); seenText.add(normalizedText);
        merged.push({ ...clone(item), id, text, group: String(item?.group || '').trim(), blocked: Boolean(item?.blocked), enabled: item?.enabled !== false, legacySource: bucket });
      }
      // Keep existing main-card group weights first; copy old channel weights only for missing groups.
      for (const [group, weight] of Object.entries(normalized.weights[bucket] || {})) {
        if (!(group in normalized.weights.replies)) normalized.weights.replies[group] = clone(weight);
      }
      normalized.libraries[bucket] = [];
    }
    normalized.libraries.replies = merged;
    if (Object.values(archived).some(items => items.length) || Object.values(archivedWeights).some(weights => Object.keys(weights).length)) {
      normalized.data.legacyArchive ??= {};
      normalized.data.legacyArchive.alpha7ChannelLibraries = archived;
      normalized.data.legacyArchive.alpha7ChannelWeights = archivedWeights;
    }
    normalized.meta.libraryMergeAlpha8 = true;
  }
  for (const key of ['messages','favorites','anniversaries','divinationHistory','qnaHistory']) if (!Array.isArray(normalized.data[key])) normalized.data[key] = [];
  normalized.data.games = { ...defaults.data.games, ...(normalized.data.games || {}) };
  normalized.settings.partnerActivities = deepMerge(defaults.settings.partnerActivities, normalized.settings.partnerActivities || {});
  normalized.appearance.colors = deepMerge(defaults.appearance.colors, normalized.appearance.colors || {});
  // One-time readability adjustment: lift the previous untouched 16px default to 18px.
  if (!normalized.meta.uiFontSize18) {
    if (Number(normalized.appearance.fontSize) === 16) normalized.appearance.fontSize = 18;
    normalized.meta.uiFontSize18 = true;
  }

  // Alpha 11: separate the home couple card identity from chat / Moments identity.
  // Copy the currently displayed values once, then keep the two identity sets independent.
  normalized.meta.alpha11CoupleCardSeparated ??= false;
  if (!normalized.meta.alpha11CoupleCardSeparated) {
    const appearance = normalized.appearance;
    const profile = normalized.profile || {};
    if (saved?.appearance?.coupleCardContentCustomized !== true) {
      appearance.coupleCardPartnerName = profile.partnerName || '齐司礼';
      appearance.coupleCardMyName = profile.myName || '我';
      appearance.coupleCardContentCustomized = true;
    }
    if (!appearance.coupleCardPartnerAvatar) appearance.coupleCardPartnerAvatar = profile.partnerAvatar || '';
    if (!appearance.coupleCardMyAvatar) appearance.coupleCardMyAvatar = profile.myAvatar || '';
    appearance.coupleCardContentCustomized = true;
    appearance.coupleCardStartDate = '2021-06-28';
    normalized.meta.alpha11CoupleCardSeparated = true;
  }

  // Alpha 10 stored ordinary reply delays in milliseconds. Alpha 11 exposes and
  // stores them as minutes, preserving the user's actual wait duration.
  normalized.meta.alpha11ReplyDelayMinutes ??= false;
  if (!normalized.meta.alpha11ReplyDelayMinutes) {
    for (const key of ['replyDelayMin', 'replyDelayMax']) {
      const value = Number(normalized.settings[key]);
      if (Number.isFinite(value) && value > 120) normalized.settings[key] = value / 60000;
    }
    normalized.meta.alpha11ReplyDelayMinutes = true;
  }
  const replyMin = Number(normalized.settings.replyDelayMin);
  const replyMax = Number(normalized.settings.replyDelayMax);
  normalized.settings.replyDelayMin = Number.isFinite(replyMin) ? Math.max(0, Math.min(120, replyMin)) : 0.05;
  normalized.settings.replyDelayMax = Number.isFinite(replyMax) ? Math.max(normalized.settings.replyDelayMin, Math.min(120, replyMax)) : Math.max(normalized.settings.replyDelayMin, 0.12);
  normalized.settings.qnaDelayMinutes = Math.max(0.01, Math.min(10, Number(normalized.settings.qnaDelayMinutes) || 0.05));
  normalized.settings.multiCardReplyProbability = Math.max(0, Math.min(100, Number(normalized.settings.multiCardReplyProbability ?? 25)));
  normalized.settings.multiCardReplyMin = Math.max(2, Math.min(10, Number(normalized.settings.multiCardReplyMin) || 2));
  normalized.settings.multiCardReplyMax = Math.max(normalized.settings.multiCardReplyMin, Math.min(10, Number(normalized.settings.multiCardReplyMax) || 3));
  if (!['space', 'newline', 'punctuation'].includes(normalized.settings.multiCardReplyJoiner)) normalized.settings.multiCardReplyJoiner = 'newline';
  for (const [key, fallback] of [['partnerMomentLikeProbability', 60], ['partnerMomentCommentProbability', 70], ['partnerMomentReplyProbability', 60], ['partnerMomentCommentMultiCardProbability', 80], ['partnerMomentImageProbability', 50], ['partnerMomentCommentEmojiProbability', 10], ['partnerMomentLikeBackProbability', 50], ['partnerPostCommentReplyProbability', 70], ['partnerPokeProbability', 5], ['outgoingCallAnswerProbability', 70]]) {
    const value = Number(normalized.settings[key]); normalized.settings[key] = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : fallback;
  }
  normalized.profile.startDate = '2021-06-28';
  normalized.data.games = deepMerge(defaults.data.games, normalized.data.games || {});
  for (const key of ['emojiProbability', 'stickerProbability']) { const value = Number(normalized.settings[key]); normalized.settings[key] = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0; }
  normalized.settings.activeMessageBadge = String(normalized.settings.activeMessageBadge || '主动消息').slice(0, 16);
  normalized.settings.activeMessageBadgeIcon = String(normalized.settings.activeMessageBadgeIcon || '♥').slice(0, 4);
  normalized.settings.partnerPostCommentReplyDelayMin = Math.max(1, Math.min(3600, Number(normalized.settings.partnerPostCommentReplyDelayMin) || 1));
  normalized.settings.partnerPostCommentReplyDelayMax = Math.max(normalized.settings.partnerPostCommentReplyDelayMin, Math.min(3600, Number(normalized.settings.partnerPostCommentReplyDelayMax) || 60));
  normalized.settings.partnerMomentThreadReplyDelayMin = Math.max(1, Math.min(3600, Number(normalized.settings.partnerMomentThreadReplyDelayMin) || 1));
  normalized.settings.partnerMomentThreadReplyDelayMax = Math.max(normalized.settings.partnerMomentThreadReplyDelayMin, Math.min(3600, Number(normalized.settings.partnerMomentThreadReplyDelayMax) || 60));
  normalized.settings.outgoingCallRingTimeoutSeconds = Math.max(10, Math.min(180, Number(normalized.settings.outgoingCallRingTimeoutSeconds) || 30));
  normalized.settings.partnerPokeIntervalMinutes = Math.max(1, Math.min(10080, Number(normalized.settings.partnerPokeIntervalMinutes) || 30));
  normalized.settings.partnerMomentCommentMaxCards = Math.max(1, Math.min(10, Number(normalized.settings.partnerMomentCommentMaxCards) || 5));
  for (const [minKey,maxKey] of [['partnerMomentLikeDelayMin','partnerMomentLikeDelayMax'],['partnerMomentCommentDelayMin','partnerMomentCommentDelayMax']]) { normalized.settings[minKey] = Math.max(1, Math.min(3600, Number(normalized.settings[minKey]) || 1)); normalized.settings[maxKey] = Math.max(normalized.settings[minKey], Math.min(3600, Number(normalized.settings[maxKey]) || 60)); }
  for (const type of ['moments']) { const config = normalized.settings.partnerActivities[type]; config.postProbability = Math.max(0, Math.min(100, Number(config.postProbability ?? 40))); config.dailyMax = Math.max(1, Math.min(20, Number(config.dailyMax) || 5)); config.cooldownMinutes = Math.max(1, Math.min(240, Number(config.cooldownMinutes) || 30)); config.intervalMinMinutes = Math.max(1, Math.min(720, Number(config.intervalMinMinutes) || 1)); config.intervalMaxMinutes = Math.max(config.intervalMinMinutes, Math.min(1440, Number(config.intervalMaxMinutes) || 720)); config.cardCountMin = Math.max(1, Math.min(30, Number(config.cardCountMin) || 4)); config.cardCountMax = Math.max(config.cardCountMin, Math.min(30, Number(config.cardCountMax) || 15)); }
  return normalized;
}

function notify() { listeners.forEach(listener => listener(currentState)); }

export const state = {
  get value() { return currentState; },
  get(path) { return path.split('.').reduce((value, key) => value?.[key], currentState); },
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  update(mutator, { persist = true } = {}) {
    const draft = clone(currentState);
    mutator(draft);
    draft.meta.updatedAt = Date.now();
    currentState = draft;
    notify();
    if (persist) {
      saveQueue = saveQueue.catch(() => {}).then(() => storage.set('root-state', currentState));
      return saveQueue;
    }
    return Promise.resolve();
  },
  async load() {
    const saved = await storage.get('root-state', null);
    currentState = normalizeState(saved);
    // Persist one-time normalizations and migrations immediately so a page close
    // right after startup cannot cause the migration to be lost or repeated.
    if (!saved || JSON.stringify(currentState) !== JSON.stringify(saved)) {
      await storage.set('root-state', currentState);
    }
    notify();
    return currentState;
  },
  async replaceSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw new Error('备份内容不是有效的数据对象。');
    const previous = currentState;
    const next = normalizeState(snapshot);
    next.meta.updatedAt = Date.now();
    currentState = next;
    notify();
    try {
      saveQueue = saveQueue.catch(() => {}).then(() => storage.set('root-state', currentState));
      await saveQueue;
      return currentState;
    } catch (error) {
      currentState = previous;
      notify();
      throw error;
    }
  },
  async flush() { await saveQueue; },
  exportSnapshot() { return clone(currentState); }
};
