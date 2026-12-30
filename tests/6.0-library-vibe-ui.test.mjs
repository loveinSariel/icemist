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
