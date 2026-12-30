import { APP_META, createDefaultState } from '../config.js';
import { storage } from '../core/storage.js';
import { state } from '../core/state.js';

const $ = (selector, root = document) => root.querySelector(selector);
const MAX_BACKUP_BYTES = 220 * 1024 * 1024;
const OLD_PREFIX = 'CHAT_APP_V3_';
const V1_PREFIX = 'icemist_';
const LEGACY_LOCAL_EXACT = new Set([
  'icemist_chat_remark_v1','icemist_desktop_cfg_v1','icemist_diary_data_v1','icemist_games_best_v1',
  'icemist_moments_auto_v1','icemist_moments_interactions_v1','icemist_moments_profile_v1',
  'icemist_moments_v1','icemist_partner_moment_images_v1','icemist_proactive_badge_v1',
  'icemist_qna_draft_v1','icemist_qna_history_v1','disabledReplyItems','disabledStickerItems',
  'dg_custom_data','dg_status_pool','dg_header_bg','dg_overlay_bg','dg_overlay_bg_tint','immersive_mode',
  '_dgUserSalt','notifEnabled','TI_SHOW_AVATAR','TI_CUSTOM_TEXT'
]);
const LEGACY_DB_NAMES = new Set(['ChatApp_V3','localforage']);
let pendingBackup = null;
let pendingLegacyScan = null;

const clone = value => structuredClone(value);
const parseValue = value => {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
};
const asArray = value => Array.isArray(value) ? value : [];
const toStamp = value => {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value < 100000000000 ? value * 1000 : value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Date.now();
};
const makeId = (prefix, index = 0) => `${prefix}-legacy-${index}-${Math.random().toString(36).slice(2,7)}`;
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function toast(message, error = false) {
  const region = $('#toast-region');
  if (!region) return;
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = message;
  node.dataset.kind = error ? 'error' : 'success';
  region.replaceChildren(node);
  window.setTimeout(() => { if (node.isConnected) node.remove(); }, 3000);
}
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
function downloadJSON(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}
function backupName(prefix = 'icemist4-full-backup') {
  const date = new Date().toISOString().replaceAll(':','-').slice(0,19);
  return `${prefix}-${date}.json`;
}

export function createFullBackup(snapshot, exportedAt = new Date().toISOString()) {
  return {
    type: 'icemist-3-full-backup',
    formatVersion: 1,
    appVersion: APP_META.version,
    schemaVersion: snapshot?.schemaVersion ?? APP_META.schemaVersion,
    exportedAt,
    contents: {
      messages: asArray(snapshot?.data?.messages).length,
      libraries: Object.values(snapshot?.libraries || {}).reduce((sum, list) => sum + asArray(list).length, 0),
      moments: asArray(snapshot?.data?.moments?.posts).length,
      diaryEntries: asArray(snapshot?.data?.diary?.mine).length + asArray(snapshot?.data?.diary?.partner).length,
      letters: asArray(snapshot?.data?.envelopes?.outbox).length + asArray(snapshot?.data?.envelopes?.inbox).length
    },
    snapshot: clone(snapshot)
  };
}

const MEDIA_DATA_URL = /^data:(?:image|audio|video|application\/octet-stream)\//i;
const MEDIA_FIELD_HINT = /(?:^|_)(?:image|images|avatar|cover|sticker|audio|voice|video|media|thumbnail|attachment|blob|base64)(?:$|_)/i;
function stripMediaForTextBackup(value, key = '') {
  if (typeof value === 'string') return MEDIA_DATA_URL.test(value.trim()) ? undefined : value;
  if (Array.isArray(value)) return value.map(item => stripMediaForTextBackup(item)).filter(item => item !== undefined);
  if (!isObject(value)) return value;
  const output = {};
  for (const [childKey, childValue] of Object.entries(value)) {
    if (childValue == null) { output[childKey] = childValue; continue; }
    const mediaNamed = MEDIA_FIELD_HINT.test(childKey);
    if (typeof childValue === 'string' && MEDIA_DATA_URL.test(childValue.trim())) continue;
    if (mediaNamed && (typeof childValue === 'string' || Array.isArray(childValue))) continue;
    const cleaned = stripMediaForTextBackup(childValue, childKey);
    if (cleaned !== undefined) output[childKey] = cleaned;
  }
  return output;
}

export function createTextBackup(snapshot, exportedAt = new Date().toISOString()) {
  const textSnapshot = stripMediaForTextBackup(clone(snapshot));
  return {
    type: 'icemist-4-text-backup',
    formatVersion: 1,
    appVersion: APP_META.version,
    schemaVersion: snapshot?.schemaVersion ?? APP_META.schemaVersion,
    exportedAt,
    backupScope: 'text-only',
    note: '仅包含文字与结构化文本数据，不含图片、语音、视频及其他媒体附件；适合阅读和文字存档，不用于完整恢复。',
    contents: {
      messages: asArray(textSnapshot?.data?.messages).length,
      moments: asArray(textSnapshot?.data?.moments?.posts).length,
      diaryEntries: asArray(textSnapshot?.data?.diary?.mine).length + asArray(textSnapshot?.data?.diary?.partner).length,
      letters: asArray(textSnapshot?.data?.envelopes?.outbox).length + asArray(textSnapshot?.data?.envelopes?.inbox).length
    },
    snapshot: textSnapshot
  };
}

export function validateFullBackup(payload) {
  if (!isObject(payload) || !['icemist-2-full-backup', 'icemist-3-full-backup'].includes(payload.type) || payload.formatVersion !== 1) {
    throw new Error('这不是受支持的 Icemist 完整备份文件（兼容 4.0、3.0、Alpha 8 / 2.0 格式）。旧版 JSON 请使用「扫描旧版本数据」。');
  }
  const snapshot = payload.snapshot;
  if (!isObject(snapshot) || !isObject(snapshot.profile) || !isObject(snapshot.data) || !isObject(snapshot.libraries)) {
    throw new Error('备份文件结构不完整，未导入任何数据。');
  }
  if (!Array.isArray(snapshot.data.messages) || !Array.isArray(snapshot.data.anniversaries)) {
    throw new Error('备份文件缺少必要的数据列表，未导入任何数据。');
  }
  return snapshot;
}

async function readExistingDatabase(name) {
  if (!('indexedDB' in window)) return [];
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onupgradeneeded = event => {
      if (event.oldVersion === 0) request.transaction?.abort();
    };
    request.onerror = () => reject(request.error || new Error(`无法读取旧数据库 ${name}`));
    request.onsuccess = async () => {
      const db = request.result;
      try {
        const entries = [];
        const preferred = name === 'ChatApp_V3' ? ['chat_data'] : ['keyvaluepairs'];
        const stores = preferred.filter(storeName => db.objectStoreNames.contains(storeName));
        for (const storeName of stores) {
          const rows = await new Promise((res, rej) => {
            const tx = db.transaction(storeName, 'readonly');
            const req = tx.objectStore(storeName).getAll();
            req.onsuccess = () => res(req.result || []);
            req.onerror = () => rej(req.error || new Error('读取旧数据库记录失败'));
          });
          rows.forEach(row => {
            if (row && typeof row.key === 'string') entries.push({ key: row.key, value: row.value });
          });
        }
        db.close();
        resolve(entries);
      } catch (error) { db.close(); reject(error); }
    };
  });
}

export async function scanLegacySources() {
  const localStorageEntries = {};
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key || key.startsWith('icemist2:')) continue;
    if (key.startsWith(OLD_PREFIX) || key.startsWith(V1_PREFIX) || key.startsWith('BACKUP_V1_') ||
        key.startsWith('dg_') || key.startsWith('customWeather_') || LEGACY_LOCAL_EXACT.has(key)) {
      localStorageEntries[key] = localStorage.getItem(key);
    }
  }

  const databases = [];
  let databaseScanSupported = false;
  let databaseScanWarning = '';
  if ('indexedDB' in window && typeof indexedDB.databases === 'function') {
    databaseScanSupported = true;
    try {
      const available = await indexedDB.databases();
      for (const item of available) {
        if (!item.name || !LEGACY_DB_NAMES.has(item.name)) continue;
        try { databases.push({ name: item.name, entries: await readExistingDatabase(item.name) }); }
        catch (error) { databases.push({ name: item.name, entries: [], warning: error.message }); }
      }
    } catch (error) { databaseScanWarning = error.message || '浏览器未允许列出旧数据库'; }
  }
  const idbEntryCount = databases.reduce((sum, db) => sum + db.entries.length, 0);
  const localKeys = Object.keys(localStorageEntries);
  const signatureSeed = [...localKeys.map(key => `${key}:${localStorageEntries[key]?.length || 0}`), ...databases.flatMap(db => db.entries.map(entry => `${db.name}:${entry.key}`))].sort().join('|');
  let signature = 2166136261;
  for (let i=0;i<signatureSeed.length;i++) signature = Math.imul(signature ^ signatureSeed.charCodeAt(i),16777619);
  const source = { localStorageEntries, databases, databaseScanSupported, databaseScanWarning, idbEntryCount, signature: (signature>>>0).toString(16) };
  source.preview = summarizeLegacy(source);
  source.label = '本机旧版本存储';
  return source;
}

export function normalizeLegacyBackupPayload(payload, fileName = '旧版备份文件') {
  if (!isObject(payload)) throw new Error('文件内容不是有效的 JSON 对象。');
  const isChatApp = ['chatapp-backup-v4','chatapp-backup-v5'].includes(payload.type) && [4,5].includes(Number(payload.formatVersion));
  const isIceMist = isObject(payload.manifest) && String(payload.manifest.app || '').toLowerCase().includes('icemist');
  const storageSnapshot = payload.localStorage || payload.localstorage || payload.snapshot || (isObject(payload) && Object.keys(payload).some(key => key.startsWith(V1_PREFIX) || key.startsWith(OLD_PREFIX)) ? payload : null);
  const mediaSnapshot = payload.localforage || payload.indexedDB || payload.localforage_media || payload.media || {};
  const mediaStore = payload.mediaStore || {};
  if (!isChatApp && !isIceMist && !storageSnapshot) throw new Error('无法识别该旧版 JSON 备份格式。请使用初版/1.0 或旧版 ChatApp 的 JSON 备份。');
  const expandMediaRefs = value => {
    if (Array.isArray(value)) return value.map(expandMediaRefs);
    if (!isObject(value)) return value;
    if (typeof value.__mRef === 'string' && Object.hasOwn(mediaStore,value.__mRef)) return mediaStore[value.__mRef];
    return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,expandMediaRefs(item)]));
  };
  const localStorageEntries = {};
  for (const [key, value] of Object.entries(storageSnapshot || {})) {
    if (typeof key !== 'string') continue;
    if (typeof value === 'string') {
      const parsed = parseValue(value);
      const expanded = expandMediaRefs(parsed);
      localStorageEntries[key] = expanded === parsed ? value : (typeof parsed === 'string' ? String(expanded) : JSON.stringify(expanded));
    } else localStorageEntries[key] = JSON.stringify(expandMediaRefs(value));
  }
  const mediaEntries = Object.entries(mediaSnapshot || {}).map(([key, value]) => ({ key, value: expandMediaRefs(value) }));
  const mediaStoreEntries = Object.entries(mediaStore).map(([key, value]) => ({ key: `__legacy_media_store__:${key}`, value }));
  const archivedEntries = [...mediaEntries, ...mediaStoreEntries];
  const databases = archivedEntries.length ? [{ name: '导入的旧版备份媒体/LocalForage', entries: archivedEntries }] : [];
  const metadata = {
    fileName,
    type: payload.type || payload.manifest?.app || 'IceMist legacy JSON',
    formatVersion: payload.formatVersion || payload.manifest?.version || null,
    exportedAt: payload.timestamp || payload.exportedAt || payload.manifest?.exportedAt || null,
    mediaIndexCount: Object.keys(payload.mediaIndex || {}).length,
    mediaStoreCount: Object.keys(mediaStore).length,
    note: Object.keys(payload.mediaIndex || {}).length ? '该 JSON 备份包含媒体索引，但媒体文件本体可能位于原 ZIP 包内；缺失的媒体会保留引用信息，建议同时保留原始 ZIP 文件。' : ''
  };
  const seed = [
    ...Object.entries(localStorageEntries).map(([key,value])=>`${key}:${String(value).length}`),
    ...databases.flatMap(db=>db.entries.map(entry=>`${db.name}:${entry.key}:${JSON.stringify(entry.value)?.length||0}`)),
    JSON.stringify(metadata)
  ].sort().join('|');
  let signature = 2166136261;
  for(let i=0;i<seed.length;i++) signature=Math.imul(signature^seed.charCodeAt(i),16777619);
  const source = { localStorageEntries, databases, databaseScanSupported: true, databaseScanWarning: '', idbEntryCount: archivedEntries.length, signature:(signature>>>0).toString(16), label:`旧版备份文件：${fileName}`, backupMetadata:metadata };
  source.preview = summarizeLegacy(source);
  return source;
}

function legacyValueMap(source) {
  const values = {};
  Object.entries(source.localStorageEntries || {}).forEach(([key,raw]) => { values[key] = parseValue(raw); });
  (source.databases || []).forEach(db => db.entries.forEach(entry => { values[entry.key] = entry.value; }));
  return values;
}
function getLegacySessionPrefix(values) {
  const sessionList = values[`${OLD_PREFIX}sessionList`];
  const active = values[`${OLD_PREFIX}lastSessionId`];
  const sessions = asArray(sessionList);
  const fallback = sessions[0]?.id || sessions[0]?.sessionId || '';
  const sessionId = typeof active === 'string' && active ? active : fallback;
  if (sessionId) return `${OLD_PREFIX}${sessionId}_`;
  const messageKey = Object.keys(values).find(key => key.startsWith(OLD_PREFIX) && key.endsWith('_chatMessages'));
  return messageKey ? messageKey.slice(0, -'chatMessages'.length) : `${OLD_PREFIX}default_`;
}
function flattenLibrary(input, category, groupHint = '') {
  const result = [];
  const add = (entry, group = groupHint) => {
    if (entry == null) return;
    const raw = isObject(entry) ? (entry.text ?? entry.content ?? entry.value ?? entry.reply ?? entry.message ?? entry.name ?? '') : entry;
    const text = String(raw ?? '').trim();
    if (!text) return;
    result.push({
      id: isObject(entry) && entry.id ? String(entry.id) : makeId(category,result.length),
      text,
      group: String((isObject(entry) && (entry.group || entry.groupName || entry.category)) || group || '').trim(),
      blocked: !!(isObject(entry) && (entry.blocked || entry.disabled)),
      enabled: !(isObject(entry) && entry.enabled === false),
      ...(isObject(entry) && entry.image ? { image: entry.image } : {})
    });
  };
  if (Array.isArray(input)) { input.forEach(entry => add(entry)); return result; }
  if (!isObject(input)) return result;
  if (Array.isArray(input.items)) input.items.forEach(entry => add(entry,input.name || input.group || groupHint));
  if (Array.isArray(input.default)) input.default.forEach(entry => add(entry,''));
  if (Array.isArray(input.groups)) input.groups.forEach(group => {
    const name=group?.name || group?.title || group?.group || '';
    asArray(group?.items || group?.replies || group?.content).forEach(entry=>add(entry,name));
  });
  for (const [key,value] of Object.entries(input)) {
    if (['items','default','groups','name','group','title'].includes(key)) continue;
    if (Array.isArray(value)) value.forEach(entry => add(entry,key === 'default' ? '' : key));
    else if (isObject(value)) {
      if (Array.isArray(value.items) || Array.isArray(value.default) || Array.isArray(value.groups)) {
        flattenLibrary(value,category,key).forEach(entry=>result.push(entry));
      } else add(value,key);
    }
  }
  return result;
}
function normalizeLegacyMessages(messages) {
  let list = Array.isArray(messages) ? messages : (Array.isArray(messages?.messages) ? messages.messages : []);
  return list.map((message,index) => {
    if (!isObject(message)) return null;
    const rawSender=String(message.sender || message.role || '').toLowerCase();
    const sender=['me','user','我','self'].includes(rawSender) ? 'me' : 'partner';
    const content=String(message.text ?? message.content ?? '');
    const image=String(message.image || (message.type==='image' ? message.content : '') || '');
    if (!content && !image) return null;
    return {
      id: String(message.id ?? makeId('legacy-message',index)),
      sender,
      text: message.text != null ? String(message.text) : (message.type==='image' ? '' : content),
      image,
      createdAt: toStamp(message.createdAt ?? message.timestamp ?? message.time),
      read: !!(message.read || message.status==='read'),
      ...(message.type ? { legacyType: String(message.type) } : {})
    };
  }).filter(Boolean);
}
function mergeUnique(existing,incoming,keyFn=item=>String(item?.id ?? '')) {
  const map=new Map();
  [...asArray(existing),...asArray(incoming)].forEach((item,index)=>{ const key=keyFn(item,index); if(key)map.set(key,item); });
  return [...map.values()];
}
function countContents(values, base) {
  const v1Session=values.icemist_session_id || 'default';
  const messages=normalizeLegacyMessages(values[`${base}chatMessages`] || values[`icemist_messages_${v1Session}`] || values['icemist_messages_default'] || []);
  const anniversaries=asArray(values[`${base}anniversaries`] || values.icemist_anniversaries);
  const replies=flattenLibrary(values[`${base}customReplies`] || values.icemist_custom_replies,'replies');
  const moments=values.icemist_moments_v1 || values.icemist_moments;
  const diary=values.icemist_diary_data_v1;
  return { messages:messages.length, anniversaries:anniversaries.length, replies:replies.length, moments:Array.isArray(moments)?moments.length:asArray(moments?.posts).length, diary:asArray(diary?.my).length+asArray(diary?.partner).length };
}
function summarizeLegacy(source) {
  const values=legacyValueMap(source);
  const base=getLegacySessionPrefix(values);
  const counts=countContents(values,base);
  return { localKeys:Object.keys(source.localStorageEntries||{}).length, databases:(source.databases||[]).map(db=>({name:db.name,count:db.entries.length,warning:db.warning||''})), idbEntries:source.idbEntryCount, counts, total:counts.messages+counts.anniversaries+counts.replies+counts.moments+counts.diary };
}

export function convertLegacySources(source) {
  const values=legacyValueMap(source);
  const defaults=createDefaultState();
  const next=clone(defaults);
  const base=getLegacySessionPrefix(values);
  const pick=(...keys)=>{for(const key of keys){if(values[key]!==undefined&&values[key]!==null)return values[key];}return undefined;};
  const oldSettings=pick(`${base}chatSettings`,'icemist_settings') || {};
  const oldAppearance=pick('icemist_appearance') || {};
  const desktopCard=pick('icemist_desktop_card','icemist_desktop_cfg_v1') || {};
  const profileFields=[], settingFields=[], appearanceFields=[];
  const oldMessages=pick(`${base}chatMessages`, `icemist_messages_${pick('icemist_session_id')||'default'}`, 'icemist_messages_default') || [];
  next.data.messages=normalizeLegacyMessages(oldMessages);
  if(oldSettings.myName||oldSettings.userName||desktopCard.myName){next.profile.myName=oldSettings.myName||oldSettings.userName||desktopCard.myName;profileFields.push('myName');}
  if(oldSettings.partnerName||desktopCard.partnerName){next.profile.partnerName=oldSettings.partnerName||desktopCard.partnerName;profileFields.push('partnerName');}
  const oldRemark=pick('icemist_chat_remark_v1')||oldSettings.remark||oldSettings.chatRemark;
  if(oldRemark){next.profile.chatRemark=oldRemark;profileFields.push('chatRemark');}
  const myAvatar=oldAppearance.myAvatar||pick(`${base}myAvatar`)||desktopCard.myAvatar||'';
  const partnerAvatar=oldAppearance.partnerAvatar||pick(`${base}partnerAvatar`)||desktopCard.partnerAvatar||'';
  if(myAvatar){next.profile.myAvatar=myAvatar;profileFields.push('myAvatar');}
  if(partnerAvatar){next.profile.partnerAvatar=partnerAvatar;profileFields.push('partnerAvatar');}
  if(desktopCard.startDate){next.profile.startDate=desktopCard.startDate;profileFields.push('startDate');}
  const settingMap={soundEnabled:'soundEnabled',readReceipts:'readReceiptsEnabled',typingIndicator:'typingIndicatorEnabled',immersiveMode:'immersiveChat',bottomCollapse:'composerFolded',timeFormat:'timeFormat'};
  for(const [oldKey,newKey] of Object.entries(settingMap))if(oldSettings[oldKey]!==undefined){next.settings[newKey]=oldSettings[oldKey];settingFields.push(newKey);}
  if(oldSettings.replyEnabled!==undefined||oldSettings.autoReplyEnabled!==undefined){next.settings.autoReplyEnabled=oldSettings.replyEnabled??oldSettings.autoReplyEnabled;settingFields.push('autoReplyEnabled');}
  if(Number(oldSettings.replyDelayMin)>0){const raw=Number(oldSettings.replyDelayMin);next.settings.replyDelayMin=raw>120?raw/60000:raw;settingFields.push('replyDelayMin');}
  if(Number(oldSettings.replyDelayMax)>0){const raw=Number(oldSettings.replyDelayMax);next.settings.replyDelayMax=raw>120?raw/60000:raw;settingFields.push('replyDelayMax');}
  if(oldSettings.autoSendEnabled!==undefined){next.settings.autoMessageEnabled=oldSettings.autoSendEnabled;settingFields.push('autoMessageEnabled');}
  if(Number(oldSettings.autoSendIntervalMin)>0){next.settings.autoMessageIntervalMinutes=Number(oldSettings.autoSendIntervalMin);settingFields.push('autoMessageIntervalMinutes');}
  if(Number(oldAppearance.fontSize)>0){next.appearance.fontSize=Number(oldAppearance.fontSize);appearanceFields.push('fontSize');}
  if(oldAppearance.fontFamily){next.appearance.fontFamily=oldAppearance.fontFamily;appearanceFields.push('fontFamily');}
  if(oldAppearance.bubbleStyle){next.appearance.bubbleStyle=oldAppearance.bubbleStyle==='standard'?'glass':oldAppearance.bubbleStyle;appearanceFields.push('bubbleStyle');}
  const backgroundImage=oldAppearance.backgroundImage||oldAppearance.chatBackground||'';
  if(backgroundImage){next.appearance.backgroundImage=backgroundImage;next.appearance.backgroundMode='image';appearanceFields.push('backgroundImage','backgroundMode');}
  const colorMap={
    '--primary-bg':'primaryBg','--secondary-bg':'secondaryBg','--accent-color':'accent','--accent-color-dark':'accentDeep',
    '--text-primary':'textPrimary','--text-secondary':'textSecondary','--message-sent-bg':'sentBubble',
    '--message-sent-text':'sentText','--message-received-bg':'receivedBubble','--message-received-text':'receivedText','--icon-color':'icon'
  };
  for(const [oldKey,newKey] of Object.entries(colorMap)){const value=oldAppearance.colors?.[oldKey]||oldAppearance[oldKey];if(typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)){next.appearance.colors[newKey]=value;appearanceFields.push(`colors.${newKey}`);}}

  const libraryInputs={
    replies:[pick(`${base}customReplies`,'icemist_custom_replies')],
    pokes:[pick(`${base}customPokes`,'icemist_pokes')],
    statuses:[pick(`${base}customStatuses`)],
    moments:[pick(`${base}customMottos`)],
    diary:[pick(`${base}customIntros`)],
    emoji:[pick(`${base}customEmojis`)],
    stickers:[]
  };
  const groups={
    replies:pick(`${base}customReplyGroups`)||[], pokes:pick(`${base}customPokeGroups`)||[], statuses:pick(`${base}customStatusGroups`)||[]
  };
  for(const [category,inputs] of Object.entries(libraryInputs)) {
    next.libraries[category]=inputs.flatMap(input=>flattenLibrary(input,category));
    const groupList=groups[category]||[];
    groupList.forEach(group=>asArray(group?.items).forEach(item=>next.libraries[category].push(...flattenLibrary([item],category,group.name||''))));
  }
  // 旧贴纸可能是图片 dataURL，避免把整段图片地址错误显示成聊天文字；原始贴纸已完整保存在迁移存档中。
  const oldStickerArrays=[pick(`${base}stickerLibrary`),pick(`${base}myStickerLibrary`),pick('icemist_stickers')];
  oldStickerArrays.forEach(value=>{
    const list=Array.isArray(value)?value:(isObject(value)?[...asArray(value.mine),...asArray(value.partner)]:[]);
    list.forEach(item=>{
      if(typeof item==='string' && !/^(data:image\/|https?:\/\/)/i.test(item)) next.libraries.stickers.push({id:makeId('legacy-sticker'),text:item,group:'旧版贴纸',blocked:false,enabled:true});
    });
  });
  const oldPokes=pick(`${base}customPokes`,'icemist_pokes');
  if(Array.isArray(oldPokes)) next.libraries.pokes=flattenLibrary(oldPokes,'pokes');
  const oldStatuses=pick(`${base}customStatuses`);
  if(oldStatuses) next.libraries.statuses=flattenLibrary(oldStatuses,'statuses');
  const oldCustomReplies=pick('icemist_custom_replies');
  if(isObject(oldCustomReplies)) {
    const replySection=oldCustomReplies.reply || oldCustomReplies.replies;
    if(replySection) next.libraries.replies=mergeUnique(next.libraries.replies,flattenLibrary(replySection,'replies'),item=>item.text+'|'+item.group);
    const atmosphere=oldCustomReplies.atmosphere;
    if(atmosphere) next.libraries.mottos=flattenLibrary(atmosphere,'mottos');
    const announcements=oldCustomReplies.announcement;
    if(announcements) next.libraries.openingLines=flattenLibrary(announcements,'openingLines');
  }
  next.libraries.mottos=mergeUnique(next.libraries.mottos,flattenLibrary(pick(`${base}customMottos`),'mottos'),item=>item.text+'|'+item.group);
  next.libraries.openingLines=mergeUnique(next.libraries.openingLines,flattenLibrary(pick(`${base}customIntros`),'openingLines'),item=>item.text+'|'+item.group);

  const moments=pick('icemist_moments_v1','icemist_moments') || [];
  next.data.moments.posts=Array.isArray(moments)?moments:(asArray(moments.posts));
  const momentsProfile=pick('icemist_moments_profile_v1') || moments.profile || null;
  const momentProfileFields=[];
  if(momentsProfile) {
    const profileMap={nickname:'name',name:'name',signature:'bio',bio:'bio',cover:'cover',customAvatar:'avatar',avatar:'avatar'};
    for(const [oldKey,newKey] of Object.entries(profileMap)) if(momentsProfile[oldKey]) {
      const value=oldKey==='nickname'||oldKey==='name' ? (momentsProfile.nickname||momentsProfile.name) : oldKey==='signature'||oldKey==='bio' ? (momentsProfile.signature||momentsProfile.bio) : oldKey==='customAvatar'||oldKey==='avatar' ? (momentsProfile.customAvatar||momentsProfile.avatar) : momentsProfile.cover;
      next.data.moments.profile[newKey]=value;
      if(!momentProfileFields.includes(newKey))momentProfileFields.push(newKey);
    }
  }
  const diary=pick('icemist_diary_data_v1') || {};
  next.data.diary={mine:asArray(diary.my),partner:asArray(diary.partner)};
  const envelopes=pick('icemist_envelopes') || pick(`${base}envelopeData`) || {};
  next.data.envelopes={outbox:asArray(envelopes.outbox),inbox:asArray(envelopes.inbox)};
  next.data.anniversaries=asArray(pick('icemist_anniversaries') || pick(`${base}anniversaries`));
  next.data.divinationHistory=asArray(pick('icemist_divination_history'));
  next.data.qnaHistory=asArray(pick('icemist_qna_history_v1'));
  const oldBest=pick('icemist_games_best_v1') || {};
  next.data.games.memoryBest=Number(oldBest.matchTime)?Number(oldBest.matchTime)*1000:null;
  next.data.games.sudokuBest=Number(oldBest.sudokuTime)?Number(oldBest.sudokuTime)*1000:null;
  const favorites=pick('icemist_favorites') || [];
  next.data.favorites=asArray(favorites).map(item=>typeof item==='string'?{type:'message',messageId:item,createdAt:Date.now()}:item);
  const themes=pick(`${OLD_PREFIX}themeSchemes`,'icemist_theme_presets');
  if(Array.isArray(themes)) next.themeSchemes=themes;
  else if(isObject(themes)) next.themeSchemes=Object.entries(themes).map(([name,appearance],index)=>({id:`legacy-theme-${index}`,name,appearance,isDefault:false}));
  const greeting=pick('icemist_daily_greeting','dg_custom_data');
  if(Array.isArray(greeting)) next.data.dailyAnnouncement.customTexts=greeting;
  else if(isObject(greeting)) next.data.dailyAnnouncement.customTexts=asArray(greeting.texts||greeting.greetings||greeting.items||greeting.customTexts);
  next.data.dailyAnnouncement.statusPool=asArray(pick('dg_status_pool'));
  const activeMessage=pick('icemist_active_msg_cfg');
  if(isObject(activeMessage)) { if(activeMessage.enabled!==undefined){next.settings.autoMessageEnabled=activeMessage.enabled;settingFields.push('autoMessageEnabled');} if(Number(activeMessage.intervalMin)>0){next.settings.autoMessageIntervalMinutes=Number(activeMessage.intervalMin);settingFields.push('autoMessageIntervalMinutes');} }
  const momentAuto=pick('icemist_moments_auto_v1');
  if(isObject(momentAuto)){next.settings.partnerActivities.moments.enabled=!!momentAuto.partnerPostEnabled;next.settings.partnerActivities.moments.intervalMinutes=Number(momentAuto.partnerPostInterval)||next.settings.partnerActivities.moments.intervalMinutes;next.settings.partnerActivities.moments.cardCount=Number(momentAuto.partnerPostCardsMax)||next.settings.partnerActivities.moments.cardCount;settingFields.push('partnerActivities.moments');}
  const oldSessionSettings=pick('icemist_typing_indicator_cfg');
  if(isObject(oldSessionSettings) && oldSessionSettings.enabled!==undefined)next.settings.typingIndicatorEnabled=!!oldSessionSettings.enabled;

  next.data.legacyArchive={
    importedAt:new Date().toISOString(),
    sourceSignature:source.signature,
    localStorageEntries:clone(source.localStorageEntries||{}),
    indexedDB:clone((source.databases||[]).map(db=>({name:db.name,entries:db.entries}))),
    backupMetadata:clone(source.backupMetadata||null)
  };
  next.meta.lastMigration={at:Date.now(),source:source.backupMetadata?'legacy-json-backup':'legacy-storage-scan',signature:source.signature,localKeys:Object.keys(source.localStorageEntries||{}).length,idbEntries:source.idbEntryCount||0,profileFields,settingFields,appearanceFields,momentProfileFields,themeSchemes:!!pick(`${OLD_PREFIX}themeSchemes`,'icemist_theme_presets')};
  return next;
}

export function mergeMigratedState(current, migrated) {
  const next=clone(current);
  // 只覆盖旧存储中实际存在的字段，避免空的旧存储把当前 4.0 设置重置成默认值。
  const fields=migrated.meta.lastMigration||{};
  for(const key of fields.profileFields||[])next.profile[key]=migrated.profile[key];
  for(const key of fields.appearanceFields||[]){if(key.startsWith('colors.')){const colorKey=key.split('.')[1];next.appearance.colors[colorKey]=migrated.appearance.colors[colorKey];}else next.appearance[key]=migrated.appearance[key];}
  for(const key of fields.settingFields||[]){if(key==='partnerActivities.moments')next.settings.partnerActivities.moments={...next.settings.partnerActivities.moments,...migrated.settings.partnerActivities.moments};else next.settings[key]=migrated.settings[key];}
  if(fields.themeSchemes && Array.isArray(migrated.themeSchemes))next.themeSchemes=mergeUnique(next.themeSchemes,migrated.themeSchemes,item=>String(item.id||item.name));
  for(const key of Object.keys(migrated.libraries)) next.libraries[key]=mergeUnique(next.libraries[key],migrated.libraries[key],item=>`${item.text}|${item.group}`);
  next.data.messages=mergeUnique(next.data.messages,migrated.data.messages,item=>String(item.id));
  next.data.favorites=mergeUnique(next.data.favorites,migrated.data.favorites,item=>String(item.messageId||item.id||item));
  for(const key of ['anniversaries','divinationHistory','qnaHistory']) next.data[key]=mergeUnique(next.data[key],migrated.data[key],item=>String(item.id||item.createdAt||JSON.stringify(item)));
  next.data.moments={
    ...next.data.moments,
    posts:mergeUnique(next.data.moments.posts,migrated.data.moments.posts,item=>String(item.id||item.createdAt||JSON.stringify(item))),
    notifications:mergeUnique(next.data.moments.notifications,migrated.data.moments.notifications,item=>String(item.id||item.createdAt||JSON.stringify(item))),
    profile:{...next.data.moments.profile}
  };
  for(const key of fields.momentProfileFields||[]) next.data.moments.profile[key]=migrated.data.moments.profile[key];
  next.data.diary={mine:mergeUnique(next.data.diary.mine,migrated.data.diary.mine,item=>String(item.id||item.createdAt||JSON.stringify(item))),partner:mergeUnique(next.data.diary.partner,migrated.data.diary.partner,item=>String(item.id||item.createdAt||JSON.stringify(item)))};
  next.data.envelopes={outbox:mergeUnique(next.data.envelopes.outbox,migrated.data.envelopes.outbox,item=>String(item.id||item.createdAt||JSON.stringify(item))),inbox:mergeUnique(next.data.envelopes.inbox,migrated.data.envelopes.inbox,item=>String(item.id||item.createdAt||JSON.stringify(item)))};
  next.data.games={...next.data.games,memoryBest:next.data.games.memoryBest||migrated.data.games.memoryBest,sudokuBest:next.data.games.sudokuBest||migrated.data.games.sudokuBest};
  if(migrated.data.dailyAnnouncement.customTexts.length)next.data.dailyAnnouncement.customTexts=mergeUnique(next.data.dailyAnnouncement.customTexts,migrated.data.dailyAnnouncement.customTexts,item=>String(item));
  if(migrated.data.dailyAnnouncement.statusPool.length)next.data.dailyAnnouncement.statusPool=mergeUnique(next.data.dailyAnnouncement.statusPool,migrated.data.dailyAnnouncement.statusPool,item=>String(item));
  const previousArchive=next.data.legacyArchive||{};
  const incomingArchive=migrated.data.legacyArchive||{};
  const previousSources=Array.isArray(previousArchive.sources) ? previousArchive.sources : (previousArchive.sourceSignature ? [previousArchive] : []);
  next.data.legacyArchive={...incomingArchive,sources:[...previousSources,incomingArchive]};
  next.meta.lastMigration=migrated.meta.lastMigration;
  return next;
}

function renderImportPreview(snapshot, file) {
  pendingBackup=snapshot;
  const messages=asArray(snapshot.data.messages).length;
  const libraryCount=Object.values(snapshot.libraries||{}).reduce((sum,list)=>sum+asArray(list).length,0);
  const mediaCount=JSON.stringify(snapshot).match(/data:image\//g)?.length||0;
  const preview=$('#backup-import-preview');
  preview.hidden=false;
  preview.innerHTML=`<strong>已识别完整备份：${escapeHTML(file.name)}</strong><div class="data-preview-grid"><span>聊天消息 <b>${messages}</b></span><span>自定义内容 <b>${libraryCount}</b></span><span>图片资源 <b>${mediaCount}</b></span><span>文件大小 <b>${formatBytes(file.size)}</b></span></div><p class="muted-note">确认导入后，会用这份备份完整替换当前 Icemist 5.0 数据。导入前请先导出当前备份，避免覆盖后无法找回。</p>`;
  $('#confirm-backup-import').disabled=false;
}

function renderLegacyPreview(source) {
  pendingLegacyScan=source;
  const preview=$('#legacy-scan-preview');
  const counts=source.preview.counts;
  const dbList=source.preview.databases.map(db=>`<li>${escapeHTML(db.name)}：${db.count} 条${db.warning?`（${escapeHTML(db.warning)}）`:''}</li>`).join('')||'<li>没有发现可读取的旧版 IndexedDB 数据库。</li>';
  preview.hidden=false;
  preview.innerHTML=`<strong>${escapeHTML(source.label||'旧版数据扫描结果')}</strong><div class="data-preview-grid"><span>本地旧键值 <b>${source.preview.localKeys}</b></span><span>IndexedDB 记录 <b>${source.preview.idbEntries}</b></span><span>聊天记录 <b>${counts.messages}</b></span><span>字卡/回复 <b>${counts.replies}</b></span><span>纪念日 <b>${counts.anniversaries}</b></span><span>动态/日记 <b>${counts.moments+counts.diary}</b></span></div><ul class="data-db-list">${dbList}</ul><p class="muted-note">${source.databaseScanWarning?`IndexedDB 扫描提示：${escapeHTML(source.databaseScanWarning)}。`:source.backupMetadata?'已读取你选择的旧版备份文件。':source.databaseScanSupported?'已扫描本机同源的旧版数据位置。':'当前浏览器不支持列出 IndexedDB 数据库，只能扫描旧版 localStorage 键值。'} 导入会复制旧数据并合并到当前版本，不会删除旧数据库或旧键值。未直接转换的旧字段也会原样放入迁移存档。${source.backupMetadata?.note?`<br>${escapeHTML(source.backupMetadata.note)}`:''}</p>`;
  $('#confirm-legacy-import').disabled=source.preview.total===0 && source.preview.localKeys===0 && source.preview.idbEntries===0;
}

export function initDataManager() {
  const usage=$('#storage-status');
  const exportButton=$('[data-action="export-full-backup"]');
  const importInput=$('#full-backup-file');
  const scanButton=$('[data-action="scan-legacy"]');
  const legacyBackupInput=$('#legacy-backup-file');
  if(!usage)return;

  async function updateUsage() {
    try {
      const snapshot=state.exportSnapshot();
      const appBytes=new Blob([JSON.stringify(snapshot)]).size;
      const messages=asArray(snapshot.data.messages);
      const imageCount=JSON.stringify(snapshot).match(/data:image\//g)?.length||0;
      let originText='';
      try { const estimate=await storage.estimate(); originText=`浏览器来源占用估算 ${formatBytes(estimate.usage)}；`; } catch { /* 某些浏览器不开放存储估算 */ }
      usage.textContent=`本应用数据约 ${formatBytes(appBytes)}，${messages.length} 条聊天消息、约 ${imageCount} 处图片数据。${originText}实际可用空间由浏览器管理。`;
    } catch(error) { usage.textContent=`暂时无法计算存储用量：${error.message}`; }
  }
  updateUsage();
  let usageDebounce = null;
  state.subscribe(() => { window.clearTimeout(usageDebounce); usageDebounce = window.setTimeout(updateUsage, 900); });

  exportButton?.addEventListener('click',()=>{
    try {
      const payload=createFullBackup(state.exportSnapshot());
      downloadJSON(payload,backupName());
      toast('全量备份已导出，包含聊天记录、字卡、图片和全部设置。');
    } catch(error) { toast(`导出失败：${error.message}`,true); }
  });

  $('[data-action="export-text-backup"]')?.addEventListener('click',()=>{
    try {
      const payload=createTextBackup(state.exportSnapshot());
      downloadJSON(payload,backupName('icemist4-text-backup'));
      toast('文本备份已导出，包含聊天、朋友圈、信件、日记、公告文案等文字内容，不含媒体附件。');
    } catch(error) { toast(`文本备份导出失败：${error.message}`,true); }
  });

  importInput?.addEventListener('change',async event=>{
    const file=event.target.files?.[0];
    pendingBackup=null;
    $('#backup-import-preview').hidden=true;
    $('#confirm-backup-import').disabled=true;
    if(!file)return;
    if(file.size>MAX_BACKUP_BYTES){toast(`备份文件超过 ${formatBytes(MAX_BACKUP_BYTES)}，暂不导入。`,true);event.target.value='';return;}
    try {
      const payload=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
      const snapshot=validateFullBackup(payload);
      renderImportPreview(snapshot,file);
    } catch(error) { toast(`无法读取备份：${error.message}`,true); }
    event.target.value='';
  });

  $('#confirm-backup-import')?.addEventListener('click',async()=>{
    if(!pendingBackup)return;
    const count=pendingBackup.data.messages?.length||0;
    if(!window.confirm(`确定用所选备份替换当前全部数据吗？\n\n备份包含 ${count} 条聊天消息。当前数据将被覆盖，请确认已经另行备份。`))return;
    try {
      await state.replaceSnapshot(pendingBackup);
      pendingBackup=null;
      $('#backup-import-preview').hidden=true;
      $('#confirm-backup-import').disabled=true;
      toast('完整备份已导入，建议刷新页面检查各个模块。');
      updateUsage();
    } catch(error) { toast(`导入失败，原数据已保留：${error.message}`,true); }
  });

  legacyBackupInput?.addEventListener('change',async event=>{
    const file=event.target.files?.[0];
    pendingLegacyScan=null;
    $('#legacy-scan-preview').hidden=true;
    $('#confirm-legacy-import').disabled=true;
    if(!file)return;
    if(file.name.toLowerCase().endsWith('.zip')){toast('旧版 ZIP 暂不支持直接导入，请保留原文件；可以尝试扫描同源旧数据，或选择旧版 JSON 备份。',true);event.target.value='';return;}
    if(file.size>MAX_BACKUP_BYTES){toast(`旧版备份超过 ${formatBytes(MAX_BACKUP_BYTES)}，暂不读取。`,true);event.target.value='';return;}
    try {
      const payload=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
      const source=normalizeLegacyBackupPayload(payload,file.name);
      renderLegacyPreview(source);
      toast('已识别旧版 JSON 备份，请检查内容预览。');
    } catch(error) { toast(`无法读取旧版备份：${error.message}`,true); }
    event.target.value='';
  });

  scanButton?.addEventListener('click',async()=>{
    scanButton.disabled=true;
    try { const source=await scanLegacySources();renderLegacyPreview(source);toast('旧版本数据扫描完成。'); }
    catch(error) { toast(`扫描失败：${error.message}`,true); }
    finally { scanButton.disabled=false; }
  });

  $('#confirm-legacy-import')?.addEventListener('click',async()=>{
    if(!pendingLegacyScan)return;
    const preview=pendingLegacyScan.preview;
    if(!window.confirm(`确认把旧版本数据合并到当前 Icemist 5.0 吗？\n\n检测到 ${preview.localKeys} 个旧键值、${preview.idbEntries} 条旧数据库/媒体记录。\n\n旧数据不会被删除；识别不了的字段会放入迁移存档。`))return;
    try {
      const migrated=convertLegacySources(pendingLegacyScan);
      const existingArchive=state.get('data.legacyArchive')||{};
      const alreadyImported=existingArchive.sourceSignature===migrated.data.legacyArchive.sourceSignature || (existingArchive.sources||[]).some(item=>item.sourceSignature===migrated.data.legacyArchive.sourceSignature);
      if(alreadyImported){toast('这批旧数据已经迁移过了，没有重复导入。');return;}
      await state.replaceSnapshot(mergeMigratedState(state.exportSnapshot(),migrated));
      pendingLegacyScan=null;
      $('#legacy-scan-preview').hidden=true;
      $('#confirm-legacy-import').disabled=true;
      toast('旧版数据已合并。原版数据仍保留在浏览器旧存储中。');
      updateUsage();
    } catch(error) { toast(`迁移失败，当前数据没有被清空：${error.message}`,true); }
  });
}
