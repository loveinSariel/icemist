import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const chat = readFileSync(new URL('../js/modules/chat.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');

test('氛围感只显示拍一拍、对方状态、顶部格言三个分类', () => {
  const vibeNav = chat.match(/<nav class="library-subtabs"[\s\S]*?<\/nav>/)?.[0] ?? '';
  assert.match(vibeNav, /data-vibe-tab="pokes"/);
  assert.match(vibeNav, /data-vibe-tab="statuses"/);
  assert.match(vibeNav, /data-vibe-tab="mottos"/);
  assert.doesNotMatch(vibeNav, /openingLines|开场动画/);
});

test('氛围感旧分类状态回退到有效分类，不触碰旧数据', () => {
  assert.match(chat, /if \(!\['pokes', 'statuses', 'mottos'\]\.includes\(activeLibraryVibeTab\)\) activeLibraryVibeTab = 'pokes'/);
  assert.match(chat, /librarySection\('mottos', '顶部格言'/);
});

test('三个分类标签使用等宽三列且不会横向滚动裁切', () => {
  assert.match(css, /\.library-subtabs\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css, /\.library-subtabs button\s*\{[^}]*min-width:\s*0;[^}]*white-space:\s*nowrap;/);
  assert.doesNotMatch(css.match(/\.library-subtabs\s*\{[^}]*\}/)?.[0] ?? '', /overflow-x:\s*auto/);
});


test('主标签栏与氛围感子标签栏有明确高度并完整居中显示', () => {
  assert.match(css, /\.library-settings-content > \.settings-tabs\.chat-settings-tabs\s*\{[^}]*min-height:\s*50px/);
  assert.match(css, /\.library-settings-content > \.settings-tabs\.chat-settings-tabs button\s*\{[^}]*min-height:\s*40px/);
  assert.match(css, /\.library-subtabs\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.library-subtabs button\s*\{[^}]*min-height:\s*40px/);
});

test('朋友圈评论和回复同字号，且小于朋友圈正文', () => {
  assert.match(css, /\.moment-comment-list \.moment-comment-text,[\s\S]*?font-size:\s*13px !important/);
  assert.match(css, /\.moment-comment-text strong,[\s\S]*?\.moment-reply-content/);
  assert.match(css, /\.moment-post-content\s*\{[^}]*font-size:\s*16px/);
});

test('聊天顶部备注和在线状态同一行，状态文案位于第二行', () => {
  assert.match(css, /grid-template-areas:\s*"remark online"\s*"status status"/);
  assert.match(css, /#chat-remark\s*\{\s*grid-area:\s*remark/);
  assert.match(css, /\.online-status\s*\{\s*grid-area:\s*online/);
  assert.match(css, /\.chat-partner-status\s*\{\s*grid-area:\s*status/);
});
