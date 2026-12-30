import { initChat } from './modules/chat.js';
import { initSocialPages } from './modules/social.js';
import { initLifeModules } from './modules/life.js';
import { initGames } from './modules/games.js';
import { initDataManager } from './modules/data-manager.js';
import { APP_META } from './config.js';
import { storage } from './core/storage.js';
import { state } from './core/state.js';
import { router } from './core/router.js';
import { applyAppearance, isValidHex, saveThemeScheme, applyThemeScheme, deleteThemeScheme, renameThemeScheme } from './core/theme.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const COLOR_LABELS = {
  primaryBg: '主背景色', secondaryBg: '次级面板色', accent: '强调色', accentDeep: '强调深色',
  icon: '统一图标色', textPrimary: '主文字色', textSecondary: '次要文字色',
  sentBubble: '我方气泡背景', sentText: '我方气泡文字', receivedBubble: '对方气泡背景', receivedText: '对方气泡文字',
  announcementBg: '主页公告卡片', coupleCardBg: '情侣名片基础底色',
  tileBg: '主页功能图标底色', tileBorder: '主页功能图标边框',
  featureHeaderBg: '功能页顶部栏', chatHeaderBg: '聊天界面顶部导航栏', pageCardBg: '功能页通用卡片',
  inputBg: '输入框与表单底色', actionBarBg: '聊天快捷功能栏',
  momentsCardBg: '朋友圈动态卡片', gameCardBg: '游戏面板卡片',
  settingsCardBg: '设置模块卡片', dialogBg: '弹窗底色',
  selectedBg: '选中项目底色', placeholder: '输入提示文字',
  timestamp: '聊天时间戳', linkColor: '链接与辅助强调色',
  divider: '分隔线', badgeBg: '标签底色', badgeText: '标签文字'
};
let clockTimer = null;
let editorSubmit = null;
const makeId = (prefix = 'item') => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function toast(message) {
  const region = $('#toast-region');
  const item = document.createElement('div');
  item.className = 'toast';
  item.textContent = message;
  region.replaceChildren(item);
  window.setTimeout(() => { if (item.isConnected) item.remove(); }, 2600);
}

function updateClock() {
  const now = new Date();
  $('#clock-time').textContent = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  $('#clock-date').textContent = `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS[now.getDay()]}`;
}

function daysBetween(startDate) {
  if (!startDate) return null;
  const start = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(start.getTime())) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.max(1, Math.floor((today - start) / 86400000) + 1);
}

function updateProfileUI() {
  const profile = state.get('profile') || {};
  const cardAppearance = state.get('appearance') || {};
  $('#home-my-name').textContent = cardAppearance.coupleCardMyName || '我';
  $('#home-partner-name').textContent = cardAppearance.coupleCardPartnerName || '齐司礼';
  $('#chat-remark').textContent = profile.chatRemark || profile.partnerName || '齐司礼';
  $('#chat-status-dot').style.background = profile.partnerOnline ? '#37b66b' : '#9aa8a8';
  $('#chat-status-text').textContent = profile.partnerOnline ? '在线' : '不在线';
  $('#moments-name').textContent = profile.myName || '我';
  for (const [elementId, src, fallback] of [
    ['home-my-avatar', cardAppearance.coupleCardMyAvatar, '我'],
    ['home-partner-avatar', cardAppearance.coupleCardPartnerAvatar, '齐'],
    ['chat-partner-avatar', profile.partnerAvatar, '齐'],
    ['moments-avatar', profile.myAvatar, profile.myName || '我']
  ]) {
    const element = document.getElementById(elementId);
    if (!element) continue;
    element.replaceChildren();
    if (src) { const image = document.createElement('img'); image.src = src; image.alt = ''; element.append(image); }
    else { const label = document.createElement('span'); label.textContent = fallback.slice(0, 1); element.append(label); }
  }
  const fixedStartDate = '2021-06-28';
  const days = daysBetween(fixedStartDate);
  $('#together-days').textContent = days ? days.toLocaleString('zh-CN') : '—';
  $('#together-start').textContent = '始于 2021.06.28';
  $('#setting-my-name').value = profile.myName || '';
  $('#setting-partner-name').value = profile.partnerName || '';
  if ($('#setting-chat-remark')) $('#setting-chat-remark').value = profile.chatRemark || '';
}

function renderAppearancePreviews() {
  const appearance = state.get('appearance') || {};
  const profile = state.get('profile') || {};
  const previews = [
    ['setting-background-preview', appearance.backgroundImage],
    ['setting-chat-background-preview', appearance.chatBackgroundImage],
    ['setting-couple-background-preview', appearance.coupleCardBackgroundImage],
    ['setting-sent-bubble-preview', appearance.sentBubbleImage],
    ['setting-received-bubble-preview', appearance.receivedBubbleImage],
    ['setting-my-avatar-preview', profile.myAvatar],
    ['setting-partner-avatar-preview', profile.partnerAvatar]
  ];
  for (const [id, source] of previews) {
    const node = document.getElementById(id);
    if (!node) continue;
    node.replaceChildren();
    node.hidden = !source;
    if (source) {
      const image = document.createElement('img');
      image.src = source;
      image.alt = '当前已上传图片预览';
      node.append(image);
    }
  }
}

function renderThemeControls() {
  const colors = state.get('appearance.colors');
  const colorGroups = [
    ['全局基础', ['primaryBg','secondaryBg','textPrimary','textSecondary','placeholder','divider']],
    ['主页桌面', ['announcementBg','coupleCardBg','tileBg','tileBorder']],
    ['功能页面', ['featureHeaderBg','pageCardBg','momentsCardBg','gameCardBg','settingsCardBg','dialogBg','selectedBg','badgeBg','badgeText','linkColor']],
    ['聊天界面', ['chatHeaderBg','sentBubble','sentText','receivedBubble','receivedText','inputBg','actionBarBg','timestamp']],
    ['主题强调', ['accent','accentDeep','icon']]
  ];
  $('#theme-fields').innerHTML = colorGroups.map(([group, keys]) => `
    <section class="color-group"><h4>${group}</h4><div class="color-group-fields">${keys.map(key => {
      const label = COLOR_LABELS[key];
      return `<label class="color-field"><span class="color-field-label">${label}</span><span class="color-preview-chip" data-color-preview="${key}" style="--color-preview:${colors[key]}"></span><input class="color-hex-input" type="text" data-color-text="${key}" value="${colors[key]}" maxlength="7" inputmode="text" spellcheck="false" aria-label="${label}十六进制颜色"></label>`;
    }).join('')}</div></section>`).join('');
  renderThemeSchemes();
  const appearance = state.get('appearance');
  $('#setting-font-family').value = appearance.fontFamily || 'system';
  $('#setting-font-size').value = String(appearance.fontSize || 18);
  $('#font-size-output').textContent = `${appearance.fontSize || 18}px`;
  $('#setting-bubble-style').value = appearance.bubbleStyle || 'glass';
  $('#setting-background-mode').value = appearance.backgroundMode || 'solid';
  $('#gradient-color-a').value = appearance.gradientA || '#d0f2f3';
  $('#gradient-color-b').value = appearance.gradientB || '#e5f7f5';
  $('#gradient-preview-a')?.style.setProperty('--color-preview', appearance.gradientA || '#d0f2f3');
  $('#gradient-preview-b')?.style.setProperty('--color-preview', appearance.gradientB || '#e5f7f5');
  $('#setting-my-avatar-frame').value = appearance.myAvatarFrame || 'none';
  $('#setting-partner-avatar-frame').value = appearance.partnerAvatarFrame || 'none';
  $('#setting-chat-avatar-enabled').checked = appearance.chatAvatarEnabled !== false;
  $('#setting-chat-avatar-always').checked = appearance.chatAvatarAlwaysVisible !== false;
  $('#setting-chat-avatar-size').value = String(Math.max(24, Math.min(48, Number(appearance.chatAvatarSize) || 40)));
  $('#setting-chat-avatar-size-value').textContent = `${$('#setting-chat-avatar-size').value}px`;
  $('#setting-chat-avatar-radius').value = String(Math.max(0, Math.min(24, Number(appearance.chatAvatarCornerRadius ?? 8))));
  $('#setting-chat-avatar-radius-value').textContent = `${$('#setting-chat-avatar-radius').value}px`;
  document.querySelectorAll('[data-avatar-align]').forEach(button => button.classList.toggle('is-selected', button.dataset.avatarAlign === (appearance.chatAvatarAlign || 'top')));
  document.querySelectorAll('[data-avatar-shape]').forEach(button => button.classList.toggle('is-selected', button.dataset.avatarShape === (appearance.chatAvatarShape || 'circle')));
  $('#avatar-corner-control').hidden = (appearance.chatAvatarShape || 'circle') !== 'square';
  renderAppearancePreviews();
}

function renderThemeSchemes() {
  $('#theme-schemes').innerHTML = state.get('themeSchemes').map(scheme => `
    <div class="scheme-item"><span>${escapeHTML(scheme.name)}${scheme.isDefault ? ' · 默认' : ''}</span><span class="scheme-actions">
      <button type="button" data-apply-scheme="${scheme.id}">应用</button>
      ${scheme.isDefault ? '' : `<button type="button" data-rename-scheme="${scheme.id}">重命名</button><button type="button" data-delete-scheme="${scheme.id}">删除</button>`}
    </span></div>`).join('');
}

function syncColorControl(key, value) {
  if (!isValidHex(value)) return false;
  const normalized = value.toLowerCase();
  state.update(draft => { draft.appearance.colors[key] = normalized; });
  applyAppearance();
  const text = $(`[data-color-text="${key}"]`);
  if (text) text.value = normalized;
  const preview = $(`[data-color-preview="${key}"]`); if (preview) preview.style.setProperty('--color-preview', normalized);
  return true;
}

function openEditor({ title, eyebrow, fields, onSave }) {
  const dialog = $('#editor-dialog');
  $('#editor-title').textContent = title;
  $('#editor-eyebrow').textContent = eyebrow || 'A LITTLE NOTE';
  $('#editor-fields').innerHTML = fields;
  editorSubmit = onSave;
  dialog.showModal();
}

async function imageToDataURL(file, maxEdge = 1200, quality = .84) {
  if (!file || !file.type.startsWith('image/')) throw new Error('请选择图片文件。');
  if (file.size > 12 * 1024 * 1024) throw new Error('图片不能超过 12MB。');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const preserveTransparency = /image\/(png|webp|gif|avif)/i.test(file.type);
  const preferredType = preserveTransparency ? 'image/webp' : 'image/jpeg';
  const encoded = canvas.toDataURL(preferredType, quality);
  return encoded.startsWith(`data:${preferredType}`) ? encoded : canvas.toDataURL('image/png');
}

function focusWithoutScroll(node) {
  if (!node) return;
  try { node.focus({ preventScroll: true }); }
  catch { node.focus?.(); }
}

function openSettingsPanel(panel, { tab = '' } = {}) {
  // The card/material library is a standalone settings destination, not a Chat Settings tab.
  if (panel === 'library' || panel === 'cards' || (panel === 'chat' && tab === 'cards')) {
    window.dispatchEvent(new CustomEvent('icemist:open-library'));
    return;
  }
  const overview = $('#settings-overview');
  if (overview?.contains(document.activeElement)) document.activeElement?.blur?.();
  if (overview) { overview.hidden = true; overview.setAttribute('aria-hidden', 'true'); }
  document.querySelectorAll('[data-settings-panel]').forEach(node => {
    const active = node.dataset.settingsPanel === panel;
    node.hidden = !active;
    node.setAttribute('aria-hidden', String(!active));
  });
  if (panel === 'appearance') setPreferenceTab('appearance', 'theme');
  if (panel === 'advanced') setPreferenceTab('advanced', tab || 'profile');
  if (panel === 'data') setPreferenceTab('data', tab || 'backup');
  if (panel === 'chat') window.dispatchEvent(new CustomEvent('icemist:settings-panel-open', { detail: { panel, tab } }));
  if (panel === 'advanced') window.dispatchEvent(new CustomEvent('icemist:settings-panel-open', { detail: { panel: 'advanced', tab } }));
  focusWithoutScroll(document.querySelector(`[data-settings-panel="${panel}"]`));
  const settingsBody = $('.settings-body');
  if (settingsBody) settingsBody.scrollTop = 0;
}

function closeSettingsPanel() {
  document.querySelectorAll('[data-settings-panel]').forEach(node => {
    if (node.contains(document.activeElement)) document.activeElement?.blur?.();
    node.hidden = true;
    node.setAttribute('aria-hidden', 'true');
  });
  const overview = $('#settings-overview');
  if (overview) { overview.hidden = false; overview.setAttribute('aria-hidden', 'false'); }
  focusWithoutScroll(overview?.querySelector('[data-settings-open]'));
  const settingsBody = $('.settings-body');
  if (settingsBody) settingsBody.scrollTop = 0;
}

function setAppearanceTab(tab) {
  document.querySelectorAll('[data-appearance-tab]').forEach(button => button.classList.toggle('is-selected', button.dataset.appearanceTab === tab));
  document.querySelectorAll('[data-appearance-pane]').forEach(panel => { panel.hidden = panel.dataset.appearancePane !== tab; });
}

function setPreferenceTab(group, tab) {
  if (!group || !tab) return;
  document.querySelectorAll(`[data-pref-tab-group="${group}"]`).forEach(button => {
    const selected = button.dataset.prefTab === tab;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', String(selected));
  });
  document.querySelectorAll(`[data-pref-pane-group="${group}"]`).forEach(panel => {
    panel.hidden = panel.dataset.prefPane !== tab;
  });
}

function setupEvents() {
  // Keep the app viewport fixed on touch devices; single-finger scrolling remains native.
  document.addEventListener('touchmove', event => { if (event.touches?.length > 1) event.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', event => event.preventDefault(), { passive: false });
  document.addEventListener('click', async event => {
    const go = event.target.closest('[data-go]');
    if (go) { router.go(go.dataset.go); if (go.dataset.go === 'settings') closeSettingsPanel(); return; }
    const action = event.target.closest('[data-action]')?.dataset.action;
    const settingsOpen = event.target.closest('[data-settings-open]')?.dataset.settingsOpen;
    if (settingsOpen) { openSettingsPanel(settingsOpen, { tab: event.target.closest('[data-settings-tab]')?.dataset.settingsTab || '' }); return; }
    if (event.target.closest('[data-settings-back]')) { closeSettingsPanel(); return; }
    const preferenceTab = event.target.closest('[data-pref-tab]');
    if (preferenceTab) { setPreferenceTab(preferenceTab.dataset.prefTabGroup, preferenceTab.dataset.prefTab); return; }
    const appearanceTab = event.target.closest('[data-appearance-tab]')?.dataset.appearanceTab;
    if (appearanceTab) { setAppearanceTab(appearanceTab); return; }
    if (action === 'open-settings') { router.go('settings'); closeSettingsPanel(); return; }
    if (action === 'edit-couple-card') {
      const appearance = state.get('appearance') || {};
      let partnerAvatar = appearance.coupleCardPartnerAvatar || '';
      let myAvatar = appearance.coupleCardMyAvatar || '';
      let selectedBackground = appearance.coupleCardBackgroundImage || '';
      let useDefaultColor = !appearance.coupleCardBackgroundColor;
      openEditor({
        title: '编辑情侣名片',
        eyebrow: 'OUR LITTLE CARD',
        fields: `<div class="dialog-fields couple-card-editor-fields">
          <section class="couple-card-person-editor"><strong>齐司礼 · 左侧</strong><label class="field-label" for="card-edit-partner-name">名片昵称</label><input id="card-edit-partner-name" name="cardPartnerName" class="text-input" maxlength="24" value="${escapeHTML(appearance.coupleCardPartnerName || '齐司礼')}"><label class="soft-button upload-inline" for="card-edit-partner-avatar-file">上传 / 更换齐司礼头像</label><input id="card-edit-partner-avatar-file" name="cardPartnerAvatar" type="file" accept="image/*" hidden><div id="card-edit-partner-avatar-preview" class="appearance-image-preview avatar-preview" ${partnerAvatar ? '' : 'hidden'}>${partnerAvatar ? `<img src="${escapeHTML(partnerAvatar)}" alt="齐司礼名片头像预览">` : ''}</div><button type="button" class="text-button" id="card-edit-clear-partner-avatar">移除头像</button></section>
          <section class="couple-card-person-editor"><strong>我 · 右侧</strong><label class="field-label" for="card-edit-my-name">名片昵称</label><input id="card-edit-my-name" name="cardMyName" class="text-input" maxlength="24" value="${escapeHTML(appearance.coupleCardMyName || '我')}"><label class="soft-button upload-inline" for="card-edit-my-avatar-file">上传 / 更换我的头像</label><input id="card-edit-my-avatar-file" name="cardMyAvatar" type="file" accept="image/*" hidden><div id="card-edit-my-avatar-preview" class="appearance-image-preview avatar-preview" ${myAvatar ? '' : 'hidden'}>${myAvatar ? `<img src="${escapeHTML(myAvatar)}" alt="我的名片头像预览">` : ''}</div><button type="button" class="text-button" id="card-edit-clear-my-avatar">移除头像</button></section>
          <section class="couple-card-person-editor"><strong>我们的名片底图</strong><label class="field-label" for="card-edit-background-color">名片底色</label><div class="card-color-row"><span class="color-preview-chip" id="card-edit-background-swatch" style="--color-preview:${escapeHTML(appearance.coupleCardBackgroundColor || '#69bfc2')}"></span><input id="card-edit-background-color" name="cardBackgroundColor" class="text-input color-hex-input" type="text" maxlength="7" value="${escapeHTML(appearance.coupleCardBackgroundColor || '#69bfc2')}" aria-label="名片底色十六进制颜色"><span>保留原有卡片布局与玻璃质感。</span><button type="button" class="text-button" id="card-edit-reset-color">恢复默认</button></div><label class="soft-button upload-inline" for="card-edit-background-file">上传 / 更换名片底图</label><input id="card-edit-background-file" name="cardBackgroundImage" type="file" accept="image/*" hidden><div id="card-edit-background-preview" class="card-edit-background-preview" aria-label="名片背景预览"></div><button type="button" class="text-button" id="card-edit-clear-background">移除底图</button></section>
          <p class="muted-note">在一起的日期固定为 2021 年 6 月 28 日。名片头像与聊天、朋友圈头像完全独立。</p>
        </div>`,
        onSave: async () => {
          await state.update(draft => {
            draft.appearance.coupleCardContentCustomized = true;
            draft.appearance.coupleCardPartnerName = $('#card-edit-partner-name').value.trim() || '齐司礼';
            draft.appearance.coupleCardMyName = $('#card-edit-my-name').value.trim() || '我';
            draft.appearance.coupleCardPartnerAvatar = partnerAvatar;
            draft.appearance.coupleCardMyAvatar = myAvatar;
            draft.appearance.coupleCardStartDate = '2021-06-28';
            const cardColor = $('#card-edit-background-color').value.trim();
            if (!useDefaultColor && !isValidHex(cardColor)) throw new Error('请输入有效的六位十六进制颜色。');
            draft.appearance.coupleCardBackgroundColor = useDefaultColor ? '' : cardColor.toLowerCase();
            draft.appearance.coupleCardBackgroundImage = selectedBackground;
          });
          applyAppearance(); updateProfileUI(); renderAppearancePreviews(); toast('情侣名片已更新。');
        }
      });
      const paintPreview = () => {
        const preview = $('#card-edit-background-preview');
        const rawColor = $('#card-edit-background-color').value.trim();
        const color = useDefaultColor ? '#69bfc2' : (isValidHex(rawColor) ? rawColor : '#69bfc2');
        $('#card-edit-background-swatch')?.style.setProperty('--color-preview', color);
        preview.style.backgroundColor = color;
        preview.style.backgroundImage = selectedBackground ? `linear-gradient(135deg, color-mix(in srgb, ${color} 62%, transparent), color-mix(in srgb, ${color} 48%, transparent)), url("${selectedBackground}")` : 'none';
        preview.classList.toggle('has-image', Boolean(selectedBackground));
      };
      const bindAvatarUpload = (inputId, previewId, which) => {
        document.getElementById(inputId).addEventListener('change', async event => {
          const file = event.target.files?.[0]; if (!file) return;
          try {
            const image = await imageToDataURL(file, 720, .86);
            if (which === 'partner') partnerAvatar = image; else myAvatar = image;
            const preview = document.getElementById(previewId);
            preview.innerHTML = `<img src="${escapeHTML(image)}" alt="名片头像预览">`; preview.hidden = false;
          } catch (error) { toast(error.message || '头像上传失败。'); }
          finally { event.target.value = ''; }
        });
      };
      bindAvatarUpload('card-edit-partner-avatar-file', 'card-edit-partner-avatar-preview', 'partner');
      bindAvatarUpload('card-edit-my-avatar-file', 'card-edit-my-avatar-preview', 'mine');
      $('#card-edit-clear-partner-avatar').addEventListener('click', () => { partnerAvatar = ''; $('#card-edit-partner-avatar-preview').replaceChildren(); $('#card-edit-partner-avatar-preview').hidden = true; });
      $('#card-edit-clear-my-avatar').addEventListener('click', () => { myAvatar = ''; $('#card-edit-my-avatar-preview').replaceChildren(); $('#card-edit-my-avatar-preview').hidden = true; });
      $('#card-edit-background-color').addEventListener('input', () => { useDefaultColor = false; paintPreview(); });
      $('#card-edit-reset-color').addEventListener('click', () => { useDefaultColor = true; $('#card-edit-background-color').value = '#69bfc2'; paintPreview(); });
      $('#card-edit-background-file').addEventListener('change', async event => {
        const file = event.target.files?.[0]; if (!file) return;
        try { selectedBackground = await imageToDataURL(file, 1600, .88); paintPreview(); toast('名片底图已载入预览，保存后生效。'); }
        catch (error) { toast(error.message || '图片上传失败。'); }
        finally { event.target.value = ''; }
      });
      $('#card-edit-clear-background').addEventListener('click', () => { selectedBackground = ''; paintPreview(); });
      paintPreview(); return;
    }
    // 问狐狐由 chat 模块统一接管。
    if (action === 'save-scheme') {
      try { await saveThemeScheme($('#scheme-name').value); $('#scheme-name').value = ''; renderThemeSchemes(); toast('外观方案已保存。'); } catch (error) { toast(error.message); }
    }
    if (action === 'show-storage-usage') {
      const bytes = new Blob([JSON.stringify(state.exportSnapshot())]).size;
      const size = bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(2)} MB`;
      $('#storage-status').textContent = `本应用数据约 ${size}，已重新计算。`;
    }
    const applyId = event.target.closest('[data-apply-scheme]')?.dataset.applyScheme;
    if (applyId) { try { await applyThemeScheme(applyId); renderThemeControls(); toast('已切换外观方案。'); } catch (error) { toast(error.message); } }
    const deleteId = event.target.closest('[data-delete-scheme]')?.dataset.deleteScheme;
    if (deleteId) { try { await deleteThemeScheme(deleteId); renderThemeSchemes(); toast('外观方案已删除。'); } catch (error) { toast(error.message); } }
    const renameId = event.target.closest('[data-rename-scheme]')?.dataset.renameScheme;
    if (renameId) { const current = state.get('themeSchemes').find(item => item.id === renameId); const next = window.prompt('请输入新的方案名称', current?.name || ''); if (next !== null) { try { await renameThemeScheme(renameId, next); renderThemeSchemes(); toast('方案名称已更新。'); } catch (error) { toast(error.message); } } }
    if (action === 'clear-background') { await state.update(draft => { draft.appearance.backgroundMode = 'solid'; draft.appearance.backgroundImage = ''; draft.appearance.gradientA = '#d0f2f3'; draft.appearance.gradientB = '#e5f7f5'; }); applyAppearance(); renderThemeControls(); toast('已恢复纯色背景。'); }
    const imageClearMap = { 'clear-chat-background': 'chatBackgroundImage', 'clear-couple-background': 'coupleCardBackgroundImage', 'clear-sent-bubble': 'sentBubbleImage', 'clear-received-bubble': 'receivedBubbleImage' };
    if (imageClearMap[action]) { const key = imageClearMap[action]; await state.update(draft => { draft.appearance[key] = ''; }); applyAppearance(); renderAppearancePreviews(); toast('已恢复该区域的默认样式。'); }
    const avatarClearMap = { 'clear-my-avatar': 'myAvatar', 'clear-partner-avatar': 'partnerAvatar' };
    if (avatarClearMap[action]) { const key = avatarClearMap[action]; await state.update(draft => { draft.profile[key] = ''; }); updateProfileUI(); renderAppearancePreviews(); toast('头像已恢复默认。'); }
  });

  $('#editor-form').addEventListener('submit', async event => {
    if (event.submitter?.value === 'cancel') return;
    event.preventDefault();
    try { await editorSubmit?.(); $('#editor-dialog').close(); }
    catch (error) { toast(error.message || '保存失败，请重试。'); }
  });

  $('#setting-my-name').addEventListener('change', event => state.update(draft => { draft.profile.myName = event.target.value.trim() || '我'; }).then(updateProfileUI));
  $('#setting-partner-name').addEventListener('change', event => state.update(draft => { draft.profile.partnerName = event.target.value.trim() || '齐司礼'; }).then(updateProfileUI));
  $('#setting-chat-remark')?.addEventListener('change', event => state.update(draft => { draft.profile.chatRemark = event.target.value.trim() || draft.profile.partnerName; }).then(updateProfileUI));

  $('#theme-fields').addEventListener('input', event => {
    const textKey = event.target.dataset.colorText;
    if (textKey && isValidHex(event.target.value)) syncColorControl(textKey, event.target.value);
  });

  $('#setting-font-family').addEventListener('change', async event => { await state.update(draft => { draft.appearance.fontFamily = event.target.value; }); applyAppearance(); });
  $('#setting-font-size').addEventListener('input', async event => { const size = Number(event.target.value); $('#font-size-output').textContent = `${size}px`; await state.update(draft => { draft.appearance.fontSize = size; }); applyAppearance(); });
  $('#setting-bubble-style').addEventListener('change', async event => { await state.update(draft => { draft.appearance.bubbleStyle = event.target.value; }); applyAppearance(); });
  const bindAvatarAppearance = (id, key, normalize = value => value) => {
    const control = document.getElementById(id);
    control?.addEventListener('input', async event => {
      const value = normalize(event.target.type === 'checkbox' ? event.target.checked : event.target.value);
      if (id === 'setting-chat-avatar-size') $('#setting-chat-avatar-size-value').textContent = `${value}px`;
      if (id === 'setting-chat-avatar-radius') $('#setting-chat-avatar-radius-value').textContent = `${value}px`;
      await state.update(draft => { draft.appearance[key] = value; });
      applyAppearance();
      window.dispatchEvent(new CustomEvent('icemist:chat-avatar-settings-changed'));
    });
  };
  bindAvatarAppearance('setting-chat-avatar-enabled', 'chatAvatarEnabled', Boolean);
  bindAvatarAppearance('setting-chat-avatar-always', 'chatAvatarAlwaysVisible', Boolean);
  bindAvatarAppearance('setting-chat-avatar-size', 'chatAvatarSize', value => Math.max(24, Math.min(48, Number(value) || 40)));
  bindAvatarAppearance('setting-chat-avatar-radius', 'chatAvatarCornerRadius', value => Math.max(0, Math.min(24, Number(value) || 0)));
  document.querySelectorAll('[data-avatar-align]').forEach(button => button.addEventListener('click', async () => {
    const value = button.dataset.avatarAlign;
    await state.update(draft => { draft.appearance.chatAvatarAlign = value; });
    document.querySelectorAll('[data-avatar-align]').forEach(item => item.classList.toggle('is-selected', item === button));
    applyAppearance(); window.dispatchEvent(new CustomEvent('icemist:chat-avatar-settings-changed'));
  }));
  document.querySelectorAll('[data-avatar-shape]').forEach(button => button.addEventListener('click', async () => {
    const value = button.dataset.avatarShape;
    await state.update(draft => { draft.appearance.chatAvatarShape = value; });
    document.querySelectorAll('[data-avatar-shape]').forEach(item => item.classList.toggle('is-selected', item === button));
    $('#avatar-corner-control').hidden = value !== 'square';
    applyAppearance(); window.dispatchEvent(new CustomEvent('icemist:chat-avatar-settings-changed'));
  }));
  $('#setting-background-mode').addEventListener('change', async event => { await state.update(draft => { draft.appearance.backgroundMode = event.target.value; }); applyAppearance(); });
  const bindGradientHex = (id, key, previewId) => { const input = document.getElementById(id); input?.addEventListener('change', async event => { const value = String(event.target.value || '').trim(); if (!isValidHex(value)) { event.target.value = state.get(`appearance.${key}`) || (key === 'gradientA' ? '#d0f2f3' : '#e5f7f5'); toast('请输入有效的六位十六进制颜色，例如 #D0F2F3。'); return; } const normalized = value.toLowerCase(); await state.update(draft => { draft.appearance[key] = normalized; }); document.getElementById(previewId)?.style.setProperty('--color-preview', normalized); applyAppearance(); }); };
  bindGradientHex('gradient-color-a', 'gradientA', 'gradient-preview-a');
  bindGradientHex('gradient-color-b', 'gradientB', 'gradient-preview-b');
  $('#setting-my-avatar-frame').addEventListener('change', async event => { await state.update(draft => { draft.appearance.myAvatarFrame = event.target.value; }); applyAppearance(); });
  $('#setting-partner-avatar-frame').addEventListener('change', async event => { await state.update(draft => { draft.appearance.partnerAvatarFrame = event.target.value; }); applyAppearance(); });
  $('#background-image-input').addEventListener('change', async event => { try { const image = await imageToDataURL(event.target.files[0], 1800, .88); await state.update(draft => { draft.appearance.backgroundImage = image; draft.appearance.backgroundMode = 'image'; }); $('#setting-background-mode').value = 'image'; applyAppearance(); toast('桌面背景已更新。'); } catch (error) { toast(error.message); } finally { event.target.value = ''; } });

  const appearanceUploads = [
    ['chat-background-image-input', 'chatBackgroundImage', '聊天背景已更新。', 1800],
    ['couple-card-background-input', 'coupleCardBackgroundImage', '纪念日名片底图已更新。', 1600],
    ['sent-bubble-image-input', 'sentBubbleImage', '我的右侧气泡底图已更新。', 1000],
    ['received-bubble-image-input', 'receivedBubbleImage', '齐司礼左侧气泡底图已更新。', 1000]
  ];
  for (const [inputId, key, message, edge] of appearanceUploads) {
    $(`#${inputId}`)?.addEventListener('change', async event => {
      try { const image = await imageToDataURL(event.target.files[0], edge, .88); await state.update(draft => { draft.appearance[key] = image; }); applyAppearance(); renderAppearancePreviews(); toast(message); }
      catch (error) { toast(error.message || '图片上传失败。'); }
      finally { event.target.value = ''; }
    });
  }

  $('#my-avatar-input').addEventListener('change', async event => {
    try { const image = await imageToDataURL(event.target.files[0], 640, .86); await state.update(draft => { draft.profile.myAvatar = image; }); updateProfileUI(); renderAppearancePreviews(); toast('我的头像已更新。'); }
    catch (error) { toast(error.message); } finally { event.target.value = ''; }
  });
  $('#partner-avatar-input').addEventListener('change', async event => {
    try { const image = await imageToDataURL(event.target.files[0], 640, .86); await state.update(draft => { draft.profile.partnerAvatar = image; }); updateProfileUI(); renderAppearancePreviews(); toast('齐司礼头像已更新。'); }
    catch (error) { toast(error.message); } finally { event.target.value = ''; }
  });
}

window.addEventListener('icemist:open-settings', event => {
  if (router.current !== 'settings') router.go('settings');
  const panel = event.detail?.panel || 'chat';
  const tab = event.detail?.tab || '';
  openSettingsPanel(panel, { tab });
  if (tab && (panel === 'appearance' || panel === 'advanced' || panel === 'data')) setPreferenceTab(panel, tab);
});

let generatedFieldId = 0;
function ensureFormFieldIdentifiers(root = document) {
  const fields = [];
  if (root?.matches?.('input, select, textarea')) fields.push(root);
  if (root?.querySelectorAll) fields.push(...root.querySelectorAll('input, select, textarea'));
  for (const field of fields) {
    if (field.id || field.name) continue;
    let candidate;
    do { candidate = `icemist-auto-field-${++generatedFieldId}`; }
    while (document.getElementById(candidate));
    field.id = candidate;
  }
}

function installFormFieldIdentifiers() {
  ensureFormFieldIdentifiers(document);
  if (typeof MutationObserver === 'undefined' || !document.body) return;
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) ensureFormFieldIdentifiers(node);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

async function bootstrap() {
  try {
    await storage.open();
    await state.load();
    applyAppearance();
    updateClock();
    clockTimer = window.setInterval(updateClock, 30_000);
    updateProfileUI();
    renderThemeControls();
    installFormFieldIdentifiers();
    setupEvents();
    initSocialPages(state);
    initLifeModules(state);
    initChat();
    initGames(state);
    initDataManager();
    state.subscribe(() => { updateProfileUI(); });
    $('#storage-status').textContent = `本地数据存储：${storage.mode === 'indexedDB' ? 'IndexedDB' : 'localStorage'} 已就绪`;
    document.title = `${APP_META.name} 8.0`;
  } catch (error) {
    console.error('[Icemist] 初始化失败：', error);
    toast('网站初始化失败，请打开控制台查看错误信息。');
  }
}

window.addEventListener('pagehide', () => { clearInterval(clockTimer); void state.flush(); });
bootstrap();

// PWA registration: only static shell assets are cached; IndexedDB/localStorage are untouched.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(error => {
      console.warn('[Icemist] Service worker registration failed:', error);
    });
  }, { once: true });
}
