import test from 'node:test';
import assert from 'node:assert/strict';
import { createTextBackup } from '../js/modules/data-manager.js';

test('text backup keeps requested text sections and strips media payloads', () => {
  const snapshot = {
    schemaVersion: 4,
    profile: { myName: '我', myAvatar: 'data:image/png;base64,AAAA' },
    data: {
      messages: [{ id: 'm1', content: '聊天文本', image: 'data:image/jpeg;base64,BBBB' }],
      moments: { posts: [{ id: 'p1', content: '朋友圈内容', images: ['data:image/png;base64,CCCC'], comments: [{ content: '评论文字' }] }] },
      envelopes: { inbox: [{ id: 'l1', content: '齐司礼来信' }], outbox: [{ id: 'l2', content: '我的信件' }] },
      diary: { mine: [{ content: '我的日记' }], partner: [{ content: '齐司礼日记' }] },
      dailyAnnouncement: { customTexts: ['早安文案'], statusPool: ['每日状态'] }
    },
    libraries: { main: [{ text: '字卡文本' }] }
  };
  const result = createTextBackup(snapshot, '2026-12-30T00:00:00.000Z');
  assert.equal(result.type, 'icemist-4-text-backup');
  assert.equal(result.snapshot.data.messages[0].content, '聊天文本');
  assert.equal('image' in result.snapshot.data.messages[0], false);
  assert.equal(result.snapshot.data.moments.posts[0].comments[0].content, '评论文字');
  assert.equal('images' in result.snapshot.data.moments.posts[0], false);
  assert.equal(result.snapshot.data.envelopes.inbox[0].content, '齐司礼来信');
  assert.equal(result.snapshot.data.diary.partner[0].content, '齐司礼日记');
  assert.deepEqual(result.snapshot.data.dailyAnnouncement.customTexts, ['早安文案']);
  assert.equal(result.snapshot.profile.myAvatar, undefined);
  assert.deepEqual(result.snapshot.data.dailyAnnouncement.statusPool, ['每日状态']);
  assert.equal(snapshot.profile.myAvatar, 'data:image/png;base64,AAAA');
});

test('data export UI separates full and text backup without changing full restore input', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const source = readFileSync(new URL('../js/modules/data-manager.js', import.meta.url), 'utf8');
  assert.match(html, /导出全量备份/);
  assert.match(html, /导出文本备份/);
  assert.match(html, /聊天记录、朋友圈动态与评论、收发信件、双方日记、公告文案/);
  assert.match(source, /data-action=\"export-text-backup\"/);
  assert.match(source, /type: 'icemist-4-text-backup'/);
});
