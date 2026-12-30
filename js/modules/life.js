import { router } from '../core/router.js';
import { findWeatherLocation, fetchCurrentWeather, describeWeatherCode } from './weather.js';
import { LENORMAND_CARDS, TAROT_CARDS } from './decks.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const makeId = prefix => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const localDateKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const parseLocalDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const [year, month, day] = value.split('-').map(Number);
  const result = new Date(year, month - 1, day);
  return Number.isNaN(result.getTime()) || result.getFullYear() !== year || result.getMonth() !== month - 1 || result.getDate() !== day ? null : result;
};
const dateOnly = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const diffDays = (a, b) => Math.round((dateOnly(b) - dateOnly(a)) / 86400000);
const formatDate = value => {
  const date = parseLocalDate(value);
  return date ? new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(date) : '日期无效';
};
const shuffle = list => {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};
const pick = list => list.length ? list[Math.floor(Math.random() * list.length)] : '';
const annualOccurrence = (year, sourceDate) => new Date(year, sourceDate.getMonth(), Math.min(sourceDate.getDate(), new Date(year, sourceDate.getMonth() + 1, 0).getDate()));

let appState;
let activeDivinationTab = 'daily';
let locationSearchController = null;
let weatherBusy = false;

function toast(message) {
  const region = $('#toast-region');
  if (!region) return;
  const item = document.createElement('div');
  item.className = 'toast';
  item.textContent = message;
  region.replaceChildren(item);
  window.setTimeout(() => { if (item.isConnected) item.remove(); }, 2600);
}

function ensureDailyAnnouncement() {
  const current = appState.get('data.dailyAnnouncement') || {};
  const today = localDateKey();
  const texts = Array.isArray(current.customTexts) ? current.customTexts.filter(Boolean) : [];
  const statuses = Array.isArray(current.statusPool) ? current.statusPool.filter(Boolean) : [];
  const textStillValid = current.selectedText && texts.includes(current.selectedText);
  const statusStillValid = current.selectedStatus && statuses.includes(current.selectedStatus);
  if (current.dateKey === today && (texts.length ? textStillValid : !current.selectedText) && (statuses.length ? statusStillValid : !current.selectedStatus)) return Promise.resolve();
  return appState.update(draft => {
    const announcement = draft.data.dailyAnnouncement;
    announcement.dateKey = today;
    announcement.selectedText = texts.length ? (textStillValid ? current.selectedText : pick(texts)) : '';
    announcement.selectedStatus = statuses.length ? (statusStillValid ? current.selectedStatus : pick(statuses)) : '';
  });
}

function renderAnnouncementSettings() {
  const data = appState.get('data.dailyAnnouncement') || {};
  const texts = Array.isArray(data.customTexts) ? data.customTexts : [];
  const statuses = Array.isArray(data.statusPool) ? data.statusPool : [];
  const textList = $('#announcement-text-list');
  const statusList = $('#announcement-status-list');
  if (textList) textList.innerHTML = texts.length ? texts.map((text, index) => `<div class="announcement-library-item"><span>${escapeHTML(text)}</span><button type="button" data-ann-remove-text="${index}" aria-label="删除公告文案">删除</button></div>`).join('') : '<p class="muted-note">公告文案库目前为空。添加后，首页会每天随机选取一条。</p>';
  if (statusList) statusList.innerHTML = statuses.length ? statuses.map((text, index) => `<div class="announcement-library-item"><span>${escapeHTML(text)}</span><button type="button" data-ann-remove-status="${index}" aria-label="删除状态">删除</button></div>`).join('') : '<p class="muted-note">状态库目前为空。添加后，每天会随机展示一条。</p>';
  const location = $('#announcement-location-current');
  if (location) location.textContent = data.location || '尚未选择地区';
  const lastUpdate = $('#announcement-weather-update');
  if (lastUpdate) lastUpdate.textContent = data.lastWeather?.fetchedAt ? `天气更新时间：${new Date(data.lastWeather.fetchedAt).toLocaleString('zh-CN')}` : '尚未获取天气';
}

function renderAnnouncementCard() {
  const data = appState.get('data.dailyAnnouncement') || {};
  const text = $('#daily-announcement-text');
  const status = $('#daily-announcement-status');
  const weather = $('#daily-announcement-weather');
  if (!text || !status || !weather) return;
  text.textContent = data.selectedText || (data.customTexts?.length ? '今天的问候还没有生成，点此刷新。' : '公告文案库还是空的，可以在设置里添加自己的早安问候。');
  status.textContent = data.selectedStatus || (data.statusPool?.length ? '今日状态尚未生成' : '状态库尚未添加内容');
  const current = data.lastWeather;
  if (current?.current) {
    const temperature = Number(current.current.temperature_2m);
    const apparent = Number(current.current.apparent_temperature);
    const high = current.daily?.temperature_2m_max?.[0];
    const low = current.daily?.temperature_2m_min?.[0];
    const range = Number.isFinite(high) && Number.isFinite(low) ? ` · ${Math.round(low)}° / ${Math.round(high)}°` : '';
    weather.innerHTML = `<span class="weather-symbol">${weatherEmoji(current.current.weather_code)}</span><span><strong>${escapeHTML(current.location?.name || data.location || '当地天气')} ${Number.isFinite(temperature) ? `${Math.round(temperature)}°C` : ''}</strong><small>${escapeHTML(describeWeatherCode(current.current.weather_code))}${Number.isFinite(apparent) ? ` · 体感 ${Math.round(apparent)}°C` : ''}${range}</small></span>`;
  } else {
    weather.innerHTML = `<span class="weather-symbol">☁</span><span><strong>${escapeHTML(data.location || '天气还没有设置')}</strong><small>${current?.error ? escapeHTML(current.error) : '在设置里选择地区后，可查看实时天气'}</small></span>`;
  }
}

function weatherEmoji(code) {
  const n = Number(code);
  if (n === 0) return '☀️';
  if ([1, 2].includes(n)) return '🌤️';
  if (n === 3) return '☁️';
  if ([45, 48].includes(n)) return '🌫️';
  if ([51, 53, 55, 56, 57].includes(n)) return '🌦️';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(n)) return '🌧️';
  if ([71, 73, 75, 77, 85, 86].includes(n)) return '❄️';
  if ([95, 96, 99].includes(n)) return '⛈️';
  return '☁️';
}

async function refreshWeather({ quiet = false } = {}) {
  if (weatherBusy) return;
  const data = appState.get('data.dailyAnnouncement') || {};
  const location = data.locationDetails;
  if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) {
    if (!quiet) toast('请先在设置里的每日公告中选择天气地区。');
    return;
  }
  weatherBusy = true;
  const buttons = $$('[data-action="refresh-weather"]');
  buttons.forEach(button => { button.disabled = true; button.textContent = '获取中…'; });
  try {
    const result = await fetchCurrentWeather(location);
    await appState.update(draft => { draft.data.dailyAnnouncement.lastWeather = result; });
    renderAnnouncementCard();
    renderAnnouncementSettings();
    if (!quiet) toast('已更新真实天气。');
  } catch (error) {
    const latest = appState.get('data.dailyAnnouncement') || {};
    await appState.update(draft => {
      draft.data.dailyAnnouncement.lastWeather = { ...(latest.lastWeather || {}), error: error.message, failedAt: Date.now() };
    });
    renderAnnouncementCard();
    if (!quiet) toast(error.message || '天气获取失败，请稍后重试。');
  } finally {
    weatherBusy = false;
    buttons.forEach(button => { button.disabled = false; button.textContent = '刷新天气'; });
  }
}

function searchWeatherLocation() {
  const input = $('#announcement-location-query');
  const results = $('#announcement-location-results');
  const query = input?.value.trim();
  if (!query || !results) { toast('请先输入城市或地区名称。'); return; }
  locationSearchController?.abort();
  locationSearchController = new AbortController();
  results.innerHTML = '<p class="muted-note">正在查询地区…</p>';
  findWeatherLocation(query, { signal: locationSearchController.signal }).then(places => {
    if (!places.length) { results.innerHTML = '<p class="muted-note">没有找到这个地区，请换一个名称试试。</p>'; return; }
    results.innerHTML = places.map((place, index) => `<button type="button" class="weather-location-option" data-weather-location="${index}"><strong>${escapeHTML(place.name)}</strong><small>${escapeHTML([place.admin1, place.country].filter(Boolean).join(' · '))}</small></button>`).join('');
    results._places = places;
  }).catch(error => {
    if (error.name !== 'AbortError') results.innerHTML = `<p class="muted-note">${escapeHTML(error.message || '地区查询失败。')}</p>`;
  });
}

export function isCurrentDailyFortune(record, now = new Date()) {
  return Boolean(record?.cards?.length && record.dateKey === localDateKey(now));
}

export function nextAnniversaryInfo(item, now = new Date()) {
  const start = parseLocalDate(item.date);
  if (!start) return null;
  const today = dateOnly(now);
  if (item.type === 'countdown') {
    let target = start;
    if (item.repeatYear && target < today) target = annualOccurrence(today.getFullYear(), start);
    if (item.repeatYear && target < today) target = annualOccurrence(today.getFullYear() + 1, start);
    return { kind: 'countdown', days: Math.max(0, diffDays(today, target)), target, elapsed: null, isPast: target < today && !item.repeatYear };
  }
  const elapsed = Math.max(0, diffDays(start, today));
  let next = null;
  if (item.repeatYear) {
    const inThisYear = annualOccurrence(today.getFullYear(), start);
    next = inThisYear < today ? annualOccurrence(today.getFullYear() + 1, start) : inThisYear;
  }
  return { kind: 'anniversary', days: elapsed, target: next, until: next ? Math.max(0, diffDays(today, next)) : null, elapsed };
}

function renderAnniversaries() {
  const list = $('#anniversary-list');
  const summary = $('#anniversary-summary');
  if (!list || !summary) return;
  const items = [...(appState.get('data.anniversaries') || [])].sort((a, b) => {
    const ai = nextAnniversaryInfo(a)?.target?.getTime() ?? Infinity;
    const bi = nextAnniversaryInfo(b)?.target?.getTime() ?? Infinity;
    return ai - bi;
  });
  if (!items.length) {
    summary.innerHTML = '<div class="anniversary-summary-empty"><span>♡</span><strong>把重要的日子收藏起来</strong><small>纪念日、生日、期待见面的日子，都值得被认真记住。</small></div>';
    list.innerHTML = '<div class="empty-state"><strong>还没有重要日记录</strong><p>添加一条，留住专属于你们的时间。</p></div>';
    return;
  }
  const upcoming = items.map(item => ({ item, info: nextAnniversaryInfo(item) })).filter(row => row.info?.target && !row.info.isPast).sort((a, b) => a.info.target - b.info.target)[0];
  summary.innerHTML = upcoming ? `<div class="anniversary-summary-card"><span class="anniversary-summary-mark">✧</span><div><small>下一个值得期待的日子</small><strong>${escapeHTML(upcoming.item.name)}</strong><span>${upcoming.info.kind === 'countdown' ? (upcoming.info.days === 0 ? '就是今天' : `还有 ${upcoming.info.days} 天`) : `相伴第 ${upcoming.info.elapsed} 天 · 下次纪念还有 ${upcoming.info.until} 天`}</span></div></div>` : '<div class="anniversary-summary-empty"><span>♡</span><strong>每一段时光都好好收藏着</strong><small>添加每年重复的纪念日或倒数目标，这里会显示下一个值得期待的日子。</small></div>';
  list.innerHTML = items.map(item => {
    const info = nextAnniversaryInfo(item);
    if (!info) return '';
    const isCountdown = info.kind === 'countdown';
    const mainNumber = isCountdown ? info.days : info.elapsed;
    const typeName = isCountdown ? '倒数日' : '纪念日';
    return `<article class="anniversary-item-card ${isCountdown ? 'is-countdown' : 'is-anniversary'}">
      <div class="anniversary-item-main"><span class="anniversary-item-icon">${isCountdown ? '✧' : '♡'}</span><div class="anniversary-item-copy"><strong>${escapeHTML(item.name || '未命名')}</strong><small>${formatDate(item.date)} · ${typeName}${item.repeatYear ? ' · 每年重复' : ''}</small>${isCountdown ? `<small>${info.isPast ? '目标日期已过' : info.days === 0 ? '就是今天' : `距离目标日期还有 ${info.days} 天`}</small>` : `<small>已经过去 ${mainNumber.toLocaleString('zh-CN')} 天${item.repeatYear ? ` · 下次纪念 ${info.until} 天后` : ''}</small>`}</div><div class="anniversary-item-count"><strong>${mainNumber.toLocaleString('zh-CN')}</strong><small>天</small></div></div>
      <div class="anniversary-item-actions"><button type="button" data-ann-edit="${escapeHTML(item.id)}">编辑</button><button type="button" data-ann-delete="${escapeHTML(item.id)}">删除</button></div>
    </article>`;
  }).join('');
}

function openAnniversaryEditor(item = null) {
  const dialog = $('#feature-dialog');
  $('#feature-dialog-title').textContent = item ? '编辑重要日' : '添加重要日';
  $('#feature-dialog-eyebrow').textContent = 'A DATE TO REMEMBER';
  $('#feature-dialog-body').innerHTML = `<form id="anniversary-editor-form" class="feature-editor-form" data-record-id="${escapeHTML(item?.id || '')}">
    <label class="field-label" for="anniversary-name">名称</label><input class="text-input" id="anniversary-name" name="name" maxlength="40" required value="${escapeHTML(item?.name || '')}" placeholder="例如：相识的日子">
    <label class="field-label" for="anniversary-date">日期</label><input class="text-input" id="anniversary-date" name="date" type="date" required value="${escapeHTML(item?.date || '')}">
    <label class="field-label" for="anniversary-type">记录类型</label><select class="text-input" id="anniversary-type" name="type"><option value="anniversary" ${item?.type !== 'countdown' ? 'selected' : ''}>纪念日（计算已经过去多少天）</option><option value="countdown" ${item?.type === 'countdown' ? 'selected' : ''}>倒数日（计算距离目标日期）</option></select>
    <label class="settings-check"><input type="checkbox" name="repeatYear" ${item?.repeatYear ? 'checked' : ''}> 每年重复（适合生日、周年纪念）</label>
    <p class="muted-note">日期按本机所在时区计算。每年重复只影响下一次日期提醒，不会改动最初记录的日期。</p>
  </form>`;
  dialog.showModal();
}

function createTarotDraw(card, position) {
  const isReversed = Math.random() < 0.5;
  return {
    name: card.name, num: card.num, type: card.type, eng: card.eng,
    keyword: card.keyword, position, isReversed,
    meaning: isReversed ? card.reversed : card.upright,
    img: card.img || '', icon: card.icon || '✦'
  };
}

function renderTarotCard(card, index, type = 'tarot') {
  const orientation = card.isReversed ? '逆位' : '正位';
  return `<article class="divination-drawn-card ${card.isReversed ? 'is-reversed' : ''}">
    <div class="divination-card-art">${card.img ? `<img src="${escapeHTML(card.img)}" alt="${escapeHTML(card.name)}" data-tarot-image><span class="tarot-fallback" hidden>✧</span>` : `<span class="tarot-fallback">✧</span>`}</div>
    <div class="divination-card-position">${escapeHTML(card.position || `第 ${index + 1} 张`)}</div>
    <strong>${escapeHTML(card.name)} · ${orientation}</strong>
    <span class="divination-card-keyword">「${escapeHTML(card.keyword || '')}」</span>
    <p>${escapeHTML(card.meaning || '')}</p>
  </article>`;
}

function renderDailyFortune() {
  const host = $('#daily-fortune-content');
  if (!host) return;
  const data = appState.get('data.dailyFortune');
  if (!isCurrentDailyFortune(data)) {
    host.innerHTML = '<div class="empty-state"><strong>今日运势还没有生成</strong><p>点击下方按钮，抽取今天的三张指引牌。</p><button class="primary-button small-button" type="button" data-action="draw-daily-fortune">抽取今日运势</button></div>';
    return;
  }
  host.innerHTML = `<div class="daily-fortune-date">${escapeHTML(data.dateKey)} · 今日三牌指引</div><div class="divination-drawn-grid">${data.cards.map((card, index) => renderTarotCard(card, index, 'daily')).join('')}</div>
    <label class="field-label" for="daily-fortune-notes">今日感悟</label><textarea id="daily-fortune-notes" class="text-input divination-notes" rows="3" maxlength="2000" placeholder="写下你对今天的感受…">${escapeHTML(data.notes || '')}</textarea><div class="divination-actions"><button class="soft-button" type="button" data-action="save-daily-notes">保存感悟</button><button class="soft-button" type="button" data-action="draw-daily-fortune">重新抽取</button></div>`;
}

function renderTarotResult(result) {
  const host = $('#tarot-result');
  if (!host) return;
  if (!result?.cards?.length) { host.innerHTML = '<p class="muted-note">写下问题，选择牌阵，然后开始抽牌。</p>'; return; }
  host.innerHTML = `${result.question ? `<p class="divination-question">「${escapeHTML(result.question)}」</p>` : ''}<div class="divination-drawn-grid">${result.cards.map((card, index) => renderTarotCard(card, index)).join('')}</div>`;
}

function renderLenormandResult(result) {
  const host = $('#lenormand-result');
  if (!host) return;
  if (!result?.cards?.length) { host.innerHTML = '<p class="muted-note">写下想问的事情，选择抽牌张数后开始。</p>'; return; }
  host.innerHTML = `${result.question ? `<p class="divination-question">「${escapeHTML(result.question)}」</p>` : ''}<div class="lenormand-drawn-grid">${result.cards.map((card, index) => `<article class="lenormand-drawn-card"><span>${escapeHTML(card.icon)}</span><small>No.${card.num} · ${escapeHTML(card.position || `第 ${index + 1} 张`)}</small><strong>${escapeHTML(card.name)}</strong><b>${escapeHTML(card.keyword)}</b><p>${escapeHTML(card.meaning)}</p></article>`).join('')}</div><p class="lenormand-reading-note">多张牌可以按抽取顺序连读，结合每张牌的关键词理解整体线索。</p>`;
}

function renderDivinationHistory() {
  const host = $('#divination-history-list');
  if (!host) return;
  const history = [...(appState.get('data.divinationHistory') || [])].sort((a, b) => {
    const timeOf = entry => {
      const timestamp = Number(entry.createdAt);
      if (Number.isFinite(timestamp) && timestamp > 0) return timestamp;
      const parsed = Date.parse(entry.time || '');
      return Number.isFinite(parsed) ? parsed : 0;
    };
    return timeOf(b) - timeOf(a);
  });
  if (!history.length) {
    host.innerHTML = '<div class="empty-state"><strong>还没有占卜记录</strong><p>每一次抽牌都会自动保存在这里。</p></div>';
    return;
  }
  host.innerHTML = history.map(entry => {
    const cards = Array.isArray(entry.cards) ? entry.cards : [];
    const dateText = entry.createdAt ? new Date(entry.createdAt).toLocaleString('zh-CN') : (entry.time || '历史记录');
    return `<details class="divination-history-item"><summary><span><strong>${escapeHTML(entry.type || '占卜记录')}</strong><small>${escapeHTML(dateText)}${entry.question ? ` · ${escapeHTML(entry.question)}` : ''}</small></span><b>${cards.length} 张牌</b></summary><div class="divination-history-detail">${cards.map((card, index) => { const orientation = typeof card.isReversed === 'boolean' ? (card.isReversed ? ' · 逆位' : ' · 正位') : ''; return `<div><strong>${escapeHTML(card.position || `第 ${index + 1} 张`)} · ${escapeHTML(card.name)}${orientation}</strong><small>${escapeHTML(card.keyword || '')}</small><p>${escapeHTML(card.meaning || '')}</p></div>`; }).join('')}</div></details>`;
  }).join('');
}

function renderDivination() {
  $$('[data-divination-tab]').forEach(button => {
    const selected = button.dataset.divinationTab === activeDivinationTab;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', String(selected));
  });
  $$('[data-divination-panel]').forEach(panel => { panel.hidden = panel.dataset.divinationPanel !== activeDivinationTab; });
  renderDailyFortune();
  renderTarotResult(appState.get('data.lastTarotResult'));
  renderLenormandResult(appState.get('data.lastLenormandResult'));
  renderDivinationHistory();
}

async function drawDailyFortune(force = false) {
  const existing = appState.get('data.dailyFortune');
  const today = localDateKey();
  if (existing?.dateKey === today && !force) return existing;
  const drawn = shuffle(TAROT_CARDS).slice(0, 3).map((card, index) => createTarotDraw(card, ['过去 · 根源', '现在 · 核心', '未来 · 启示'][index]));
  const record = { dateKey: today, cards: drawn, notes: '', createdAt: Date.now() };
  await appState.update(draft => {
    draft.data.dailyFortune = record;
    const history = draft.data.divinationHistory || (draft.data.divinationHistory = []);
    const prior = history.findIndex(entry => entry.type === '每日运势' && entry.dateKey === today);
    const item = { id: makeId('divi'), type: '每日运势', dateKey: today, createdAt: Date.now(), cards: drawn, question: '' };
    if (prior >= 0) history[prior] = item; else history.unshift(item);
    history.splice(100);
  });
  return record;
}

async function saveDailyNotes() {
  const notes = $('#daily-fortune-notes')?.value || '';
  await appState.update(draft => { if (draft.data.dailyFortune) draft.data.dailyFortune.notes = notes; });
  toast('今日感悟已保存。');
}

async function drawTarot() {
  const question = $('#tarot-question')?.value.trim() || '';
  const spread = $('#tarot-spread')?.value || 'single';
  const count = spread === 'three' ? 3 : 1;
  const positions = spread === 'three' ? ['过去 · 根源', '现在 · 核心', '未来 · 发展'] : ['当下'];
  const cards = shuffle(TAROT_CARDS).slice(0, count).map((card, index) => createTarotDraw(card, positions[index]));
  const result = { type: spread === 'three' ? '三张塔罗' : '单张塔罗', question, cards, createdAt: Date.now() };
  await appState.update(draft => {
    draft.data.lastTarotResult = result;
    draft.data.divinationHistory.unshift({ id: makeId('divi'), ...result });
    draft.data.divinationHistory.splice(100);
  });
  renderTarotResult(result);
  renderDivinationHistory();
}

async function drawLenormand() {
  const question = $('#lenormand-question')?.value.trim() || '';
  const deckSize = Number($('#lenormand-deck-size')?.value || 36);
  const count = Number($('#lenormand-count')?.value || 1);
  const deck = LENORMAND_CARDS.slice(0, deckSize === 40 ? 40 : 36);
  const positions = count === 1 ? ['核心'] : count === 3 ? ['起因', '现状', '走向'] : ['背景', '现状', '阻碍', '建议', '结果'];
  const cards = shuffle(deck).slice(0, count).map((card, index) => ({ ...card, position: positions[index] }));
  const result = { type: `雷诺曼${count}张`, question, cards, createdAt: Date.now() };
  await appState.update(draft => {
    draft.data.lastLenormandResult = result;
    draft.data.divinationHistory.unshift({ id: makeId('divi'), ...result });
    draft.data.divinationHistory.splice(100);
  });
  renderLenormandResult(result);
  renderDivinationHistory();
}

function handleImageFallback(event) {
  const image = event.target;
  if (!image.matches('[data-tarot-image]')) return;
  image.hidden = true;
  const fallback = image.nextElementSibling;
  if (fallback) fallback.hidden = false;
}

function setupEvents() {
  document.addEventListener('click', async event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'add-anniversary') openAnniversaryEditor();
    if (action === 'refresh-weather') await refreshWeather();
    if (action === 'edit-announcement') {
      router.go('settings');
      window.dispatchEvent(new CustomEvent('icemist:open-settings', { detail: { panel: 'advanced', tab: 'announcement' } }));
      window.setTimeout(() => $('#announcement-text-input')?.focus({ preventScroll: true }), 0);
    }
    if (action === 'draw-daily-fortune') { await drawDailyFortune(true); renderDailyFortune(); renderDivinationHistory(); }
    if (action === 'save-daily-notes') await saveDailyNotes();
    if (action === 'draw-tarot') await drawTarot();
    if (action === 'draw-lenormand') await drawLenormand();
    if (action === 'clear-divination-history') {
      if (!window.confirm('确定清空全部占卜历史吗？此操作无法撤销。')) return;
      await appState.update(draft => { draft.data.divinationHistory = []; });
      renderDivinationHistory(); toast('占卜历史已清空。');
    }
    const editId = event.target.closest('[data-ann-edit]')?.dataset.annEdit;
    if (editId) {
      const item = (appState.get('data.anniversaries') || []).find(entry => String(entry.id) === String(editId));
      if (item) openAnniversaryEditor(item);
    }
    const deleteId = event.target.closest('[data-ann-delete]')?.dataset.annDelete;
    if (deleteId) {
      if (!window.confirm('确定删除这条重要日记录吗？')) return;
      await appState.update(draft => { draft.data.anniversaries = draft.data.anniversaries.filter(entry => String(entry.id) !== String(deleteId)); });
      renderAnniversaries(); toast('重要日记录已删除。');
    }
    if (event.target.closest('[data-ann-add-text]')) {
      const input = $('#announcement-text-input');
      const value = input?.value.trim();
      if (!value) { toast('先写下一条公告文案。'); return; }
      await appState.update(draft => { draft.data.dailyAnnouncement.customTexts.push(value); });
      input.value = ''; renderAnnouncementSettings(); await ensureDailyAnnouncement(); renderAnnouncementCard();
    }
    if (event.target.closest('[data-ann-add-status]')) {
      const input = $('#announcement-status-input');
      const value = input?.value.trim();
      if (!value) { toast('先写下一条状态内容。'); return; }
      await appState.update(draft => { draft.data.dailyAnnouncement.statusPool.push(value); });
      input.value = ''; renderAnnouncementSettings(); await ensureDailyAnnouncement(); renderAnnouncementCard();
    }
    const removeText = event.target.closest('[data-ann-remove-text]')?.dataset.annRemoveText;
    if (removeText !== undefined) {
      await appState.update(draft => { draft.data.dailyAnnouncement.customTexts.splice(Number(removeText), 1); });
      renderAnnouncementSettings(); await ensureDailyAnnouncement(); renderAnnouncementCard();
    }
    const removeStatus = event.target.closest('[data-ann-remove-status]')?.dataset.annRemoveStatus;
    if (removeStatus !== undefined) {
      await appState.update(draft => { draft.data.dailyAnnouncement.statusPool.splice(Number(removeStatus), 1); });
      renderAnnouncementSettings(); await ensureDailyAnnouncement(); renderAnnouncementCard();
    }
    if (event.target.closest('[data-weather-search]')) searchWeatherLocation();
    const locationIndex = event.target.closest('[data-weather-location]')?.dataset.weatherLocation;
    if (locationIndex !== undefined) {
      const results = $('#announcement-location-results');
      const place = results?._places?.[Number(locationIndex)];
      if (!place) return;
      await appState.update(draft => {
        draft.data.dailyAnnouncement.location = [place.name, place.admin1, place.country].filter(Boolean).join(' · ');
        draft.data.dailyAnnouncement.locationDetails = place;
      });
      if (results) { results.innerHTML = ''; results._places = []; }
      renderAnnouncementSettings();
      await refreshWeather();
    }
    const divinationTab = event.target.closest('[data-divination-tab]')?.dataset.divinationTab;
    if (divinationTab) { activeDivinationTab = divinationTab; renderDivination(); }
  });

  document.addEventListener('submit', async event => {
    if (event.target.id !== 'anniversary-editor-form') return;
    event.preventDefault();
    const form = event.target;
    const name = form.elements.namedItem('name')?.value.trim() || '';
    const date = form.elements.namedItem('date')?.value || '';
    const type = form.elements.namedItem('type')?.value === 'countdown' ? 'countdown' : 'anniversary';
    if (!name || !parseLocalDate(date)) { toast('请填写有效名称和日期。'); return; }
    const id = form.dataset.recordId;
    try {
      await appState.update(draft => {
        if (id) {
          const target = draft.data.anniversaries.find(item => String(item.id) === String(id));
          if (target) Object.assign(target, { name, date, type, repeatYear: Boolean(form.elements.namedItem('repeatYear')?.checked) });
        } else {
          draft.data.anniversaries.push({ id: makeId('ann'), name, date, type, repeatYear: Boolean(form.elements.namedItem('repeatYear')?.checked), createdAt: Date.now() });
        }
      });
      $('#feature-dialog')?.close();
      renderAnniversaries();
      toast(id ? '重要日已更新。' : '重要日已添加。');
    } catch (error) {
      toast(error.message || '保存重要日失败，请重试。');
    }
  });

  document.addEventListener('change', event => {
    if (event.target.id === 'divination-history-filter') renderDivinationHistory();
  });
  $('#divination-result-root')?.addEventListener('error', handleImageFallback, true);
  $('#feature-dialog')?.addEventListener('click', event => {
    if (event.target.closest('[data-feature-close]')) $('#feature-dialog').close();
  });
}

export function initLifeModules(state) {
  appState = state;
  setupEvents();
  void ensureDailyAnnouncement().then(() => { renderAnnouncementCard(); renderAnnouncementSettings(); });
  renderAnniversaries();
  renderAnnouncementCard();
  renderAnnouncementSettings();
  renderDivination();
  if (appState.get('data.dailyAnnouncement.locationDetails')) {
    const last = appState.get('data.dailyAnnouncement.lastWeather');
    if (!last?.fetchedAt || Date.now() - last.fetchedAt > 60 * 60 * 1000) void refreshWeather({ quiet: true });
  }
  router.subscribe(screen => {
    if (screen === 'anniversary') renderAnniversaries();
    if (screen === 'divination') renderDivination();
    if (screen === 'home') { renderAnnouncementCard(); void ensureDailyAnnouncement().then(renderAnnouncementCard); }
    if (screen === 'settings') renderAnnouncementSettings();
  });
}
