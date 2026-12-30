import assert from 'node:assert/strict';
import { createDefaultState } from '../js/config.js';
import { normalizeState } from '../js/core/state.js';

// A pre-Alpha-11 Alpha 10 snapshot used millisecond reply delays and shared profile identity.
const alpha10 = createDefaultState();
alpha10.profile.myName = 'Yogurt';
alpha10.profile.partnerName = '齐司礼的聊天备注';
alpha10.profile.myAvatar = 'data:image/png;base64,MYCHAT';
alpha10.profile.partnerAvatar = 'data:image/png;base64,PARTNERCHAT';
alpha10.profile.startDate = '2020-01-01';
alpha10.appearance.coupleCardContentCustomized = false;
alpha10.appearance.coupleCardPartnerName = '';
alpha10.appearance.coupleCardMyName = '';
alpha10.settings.replyDelayMin = 3000;
alpha10.settings.replyDelayMax = 7000;
delete alpha10.appearance.coupleCardPartnerAvatar;
delete alpha10.appearance.coupleCardMyAvatar;

const migrated = normalizeState(alpha10);
assert.equal(migrated.appearance.coupleCardPartnerName, '齐司礼的聊天备注');
assert.equal(migrated.appearance.coupleCardMyName, 'Yogurt');
assert.equal(migrated.appearance.coupleCardPartnerAvatar, 'data:image/png;base64,PARTNERCHAT');
assert.equal(migrated.appearance.coupleCardMyAvatar, 'data:image/png;base64,MYCHAT');
assert.equal(migrated.appearance.coupleCardStartDate, '2021-06-28');
assert.equal(migrated.profile.startDate, '2021-06-28');
assert.equal(migrated.settings.replyDelayMin, 0.05);
assert.ok(Math.abs(migrated.settings.replyDelayMax - (7000 / 60000)) < 1e-10);

// An Alpha 10 user-customized card remains customized and does not get overwritten by profile names.
const customized = createDefaultState();
customized.profile.myName = '聊天里的我';
customized.profile.partnerName = '聊天里的备注';
customized.appearance.coupleCardContentCustomized = true;
customized.appearance.coupleCardMyName = '名片里的我';
customized.appearance.coupleCardPartnerName = '名片里的齐司礼';
const customizedMigrated = normalizeState(customized);
assert.equal(customizedMigrated.appearance.coupleCardMyName, '名片里的我');
assert.equal(customizedMigrated.appearance.coupleCardPartnerName, '名片里的齐司礼');

// Once separated, intentionally clearing a card avatar must not be undone on the next load.
const intentionallyEmpty = createDefaultState();
intentionallyEmpty.meta.alpha11CoupleCardSeparated = true;
intentionallyEmpty.profile.myAvatar = 'data:image/png;base64,CHAT';
intentionallyEmpty.appearance.coupleCardMyAvatar = '';
assert.equal(normalizeState(intentionallyEmpty).appearance.coupleCardMyAvatar, '');

assert.equal(migrated.settings.partnerMomentLikeEnabled, true);
assert.equal(migrated.settings.partnerMomentCommentEnabled, true);
assert.equal(migrated.settings.partnerMomentReplyEnabled, true);
console.log('Alpha 11 state migration tests passed: independent couple-card identity, fixed date, minute conversion, and default social interaction controls.');
