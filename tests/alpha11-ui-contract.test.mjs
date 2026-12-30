import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const app = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
const router = await readFile(new URL('../js/core/router.js', import.meta.url), 'utf8');
const chat = await readFile(new URL('../js/modules/chat.js', import.meta.url), 'utf8');
const social = await readFile(new URL('../js/modules/social.js', import.meta.url), 'utf8');
const theme = await readFile(new URL('../js/core/theme.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../css/app.css', import.meta.url), 'utf8');

assert.match(html, /<span class="wordmark-sub">Sariel &amp; Yogurt<\/span>/);
assert.doesNotMatch(html, /A LITTLE WORLD FOR Sariel/);
assert.ok(html.indexOf('id="home-partner-avatar"') < html.indexOf('id="home-my-avatar"'), 'partner avatar must appear before user avatar on the home card');
assert.match(app, /card-edit-partner-avatar-file/);
assert.match(app, /card-edit-my-avatar-file/);
assert.match(app, /card-edit-background-file/);
assert.doesNotMatch(`${html}\n${app}`, /name="startDate"|id="card-edit-start-date"|id="setting-start-date"/);
assert.match(html, /maximum-scale=1.*user-scalable=no/, 'Icemist 5.0 keeps the viewport fixed as requested');
assert.match(app, /event.touches\?\.length > 1/);
assert.match(app, /gesturestart/);
for (const panel of ['appearance', 'chat', 'advanced', 'data']) {
  assert.equal([...html.matchAll(new RegExp(`data-settings-panel="${panel}"`, 'g'))].length, 1, `settings panel ${panel}`);
  assert.match(html, new RegExp(`data-settings-open="${panel}"`), `settings entry ${panel}`);
  assert.match(html, new RegExp(`<section[^>]*data-settings-panel="${panel}"[^>]*\\shidden(?:\\s|>)`), `settings subpage ${panel} starts hidden`);
}
for (const tab of ['basic', 'rhythm', 'moments', 'diary', 'letters']) {
  assert.ok(chat.includes(`data-chat-settings-tab="${tab}"`), `missing chat tab ${tab}`);
  assert.ok(chat.includes(`data-chat-settings-pane="${tab}"`), `missing chat pane ${tab}`);
}
assert.match(html, /data-settings-open="library"/);
assert.match(app, /panel === 'library'[\s\S]*?icemist:open-library/);
assert.match(chat, /window.addEventListener\('icemist:open-library'[\s\S]*?showModal\(\)/);
for (const tab of ['replies', 'vibe', 'notice']) assert.ok(chat.includes(`data-library-main-tab=\"${tab}\"`), `missing library top tab ${tab}`);
for (const tab of ['pokes', 'statuses', 'mottos', 'openingLines']) assert.ok(chat.includes(`data-vibe-tab=\"${tab}\"`), `missing vibe tab ${tab}`);
assert.ok(chat.includes('data-poke-owner=\"me\"') && chat.includes('data-poke-owner=\"partner\"'), 'both sides have separate poke libraries');
assert.match(chat, /data-minute-range=\"\$\{key\}\"/, 'minute slider template binds each setting key');
for (const key of ['replyDelayMin', 'replyDelayMax', 'autoMessageIntervalMinutes', 'qnaDelayMinutes']) {
  assert.ok(chat.includes(`minuteSlider('${key}'`), `missing minute slider for ${key}`);
}
assert.match(chat, /function formatMinuteValue/);
assert.match(chat, /function minuteSliderPosition/);
assert.match(chat, /function minuteSliderValue/);
assert.match(chat, /Math\.cbrt\(ratio\)/, 'minute slider gives short waits more precise thumb travel');
assert.match(chat, /data-minute-max="\$\{max\}"/);
assert.match(chat, /if \(key === 'replyDelayMin'/);
assert.match(chat, /if \(key === 'replyDelayMax'/);
assert.match(chat, /activityCard\('moments'\)/);
assert.match(chat, /activityCard\('diary'\)/);
assert.match(chat, /activityCard\('letters'\)/);
assert.match(chat, /data-activity-interval=\"\$\{type\}\"/);
assert.match(chat, /partnerMomentLikeProbability/);
assert.match(chat, /partnerMomentCommentProbability/);
assert.match(chat, /partnerMomentReplyProbability/);
assert.match(social, /schedulePartnerMomentInteractions\(postId\)/);
assert.match(social, /schedulePartnerMomentFollowup\(postId, replyTarget\.commentId\)/);
assert.match(social, /schedulePartnerPostCommentReply\(postId, createdCommentId\)/);
assert.match(social, /partnerPostCommentReplyEnabled/);
assert.match(social, /partnerMomentReplyEnabled === false/);
assert.match(social, /partnerMomentReplyProbability/);
assert.match(social, /authorType: 'partner', content, image, createdAt: Date\.now\(\), replies: \[\]/);
assert.match(social, /comment\.replies\.push/);
assert.match(social, /post\.likedByPartner = true/);
assert.match(css, /touch-action:\s*manipulation/);
assert.match(css, /\.screen-home\s*\{[^}]*min-height:\s*100svh/);
assert.doesNotMatch(css, /body\s*\{[^}]*overflow:\s*hidden/s, 'the document must not be globally locked');
assert.doesNotMatch(css, /\.screen\s*\{[^}]*max-height:\s*var\([^}]*100dvh/s, 'feature screens must not be fixed to a clipped viewport');
assert.match(css, /\.chat-message-list[^{]*\{[^}]*overflow-y:\s*auto/s);
assert.ok(html.indexOf('class="couple-card"') < html.indexOf('class="home-grid"') && html.indexOf('class="home-grid"') < html.indexOf('class="daily-announcement-card"'), 'Icemist 4.0 home order is couple card, 8 app icons, then announcement');
assert.equal([...html.matchAll(/class="home-tile"/g)].length, 8, 'retain all eight home entries');
assert.match(css, /grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/, 'Icemist 4.0 home uses a compact four-column grid');
assert.match(css, /\.home-tile, \.home-tile:nth-child\(n\)\s*\{[^}]*grid-column:auto/s, 'all eight icons use the same compact grid cells');

assert.match(css, /\.home-wordmark\s*\{[^}]*text-align:\s*center/s, 'the desktop wordmark remains centered');
assert.match(css, /\.home-tile\s*\{[^}]*min-height:\s*58px/s, 'home entries are reduced in visual size');
assert.match(css, /\.screen\[hidden\]\s*\{\s*display:\s*none\s*!important;/, 'inactive routes must be forcibly hidden');
assert.match(html, /<section id="screen-chat"[^>]*hidden aria-hidden="true"/);
assert.match(router, /screen\.hidden = !active/, 'router must toggle the native hidden property for each screen');
assert.match(router, /screen\.setAttribute\('aria-hidden', String\(!active\)\)/);
assert.match(chat, /data-chat-settings-tab/);
assert.doesNotMatch(app, /installViewportSync|visualViewport\?\.addEventListener\('resize'/, 'do not force every page to a visual viewport height');
assert.match(css, /#screen-chat\.is-immersive \.chat-header\s*\{\s*display:\s*grid\s*!important;/, 'chat header must remain visible in immersive mode');
assert.match(app, /new MutationObserver\(/, 'dynamic controls must be watched');
assert.doesNotMatch(app, /window\.visualViewport\?\.addEventListener\('resize'/, 'avoid forced viewport resizing on every page');
assert.match(app, /ensureFormFieldIdentifiers\(document\)/, 'static form fields must be checked at startup');
assert.match(app, /coupleCardContentCustomized/);
assert.match(theme, /COUPLE_CARD_IDENTITY_KEYS/);
assert.match(theme, /withoutCoupleCardIdentity\(state\.get\('appearance'\)\)/, 'theme presets must not capture couple-card identity');
assert.match(theme, /preserveCoupleCardIdentity\(schemeAppearance, currentAppearance\)/, 'theme changes must preserve current couple-card identity');
assert.match(app, /draft\.appearance\.coupleCardPartnerName/);
assert.doesNotMatch(app.match(/if \(action === 'edit-couple-card'\)[\s\S]*?\/\/ 问狐狐由 chat 模块统一接管。/)?.[0] || '', /draft\.profile\.(?:partnerName|myName|startDate)\s*=/, 'card editor must not overwrite global profile data');
assert.match(app, /始于 2021\.06\.28/);
assert.match(chat, /await addMessage\('partner', record\.answer\)/, 'single text questionnaire uses raw card text without add-on probabilities');
assert.doesNotMatch(chat, /问卷已经答完了|那就\$\{label\}吧|选「\$\{label\}」/);
console.log('Icemist 5.0 UI contract checks passed: home order, compact 4x2 grid, explicit screen hiding, app-shell scrolling, couple-card separation, and questionnaire response rules.');
