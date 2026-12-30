import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chooseChessAIMove, getAllChessLegalMoves } from '../js/modules/games.js';

const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const initialBoard = [
  ['bR','bN','bB','bA','bK','bA','bB','bN','bR'],
  [null,null,null,null,null,null,null,null,null],
  [null,'bC',null,null,null,null,null,'bC',null],
  ['bP',null,'bP',null,'bP',null,'bP',null,'bP'],
  [null,null,null,null,null,null,null,null,null],
  [null,null,null,null,null,null,null,null,null],
  ['rP',null,'rP',null,'rP',null,'rP',null,'rP'],
  [null,'rC',null,null,null,null,null,'rC',null],
  [null,null,null,null,null,null,null,null,null],
  ['rR','rN','rB','rA','rK','rA','rB','rN','rR']
];

test('Icemist 5.0 chess AI returns a legal move from a multi-ply search', () => {
  const move = chooseChessAIMove(initialBoard, () => 0.5);
  assert.ok(move, 'AI must return a move in the initial position');
  const legal = getAllChessLegalMoves(initialBoard, 'b');
  assert.ok(legal.some(item => item.from.join(',') === move.from.join(',') && item.to.join(',') === move.to.join(',')), 'AI move must be legal');
});

test('Icemist 5.0 chat rendering and controls match the agreed message permissions', async () => {
  const chat = await read('../js/modules/chat.js');
  assert.match(chat, /data-edit-message=/);
  assert.match(chat, /target\.sender !== 'partner' \|\| target\.retracted/);
  assert.match(chat, /item\.sender === 'me'/);
  assert.match(chat, /item\?\.sender === 'partner'/);
  assert.match(chat, /齐司礼撤回了一条消息/);
  assert.match(chat, /originalText/);
  assert.match(chat, /data-retraction-original=/);
  assert.match(chat, /latest\?\.id !== messageId/);
  assert.doesNotMatch(chat, /<div class="chat-sender">/);
});

test('Icemist 5.0 keeps HEX-only theme rows and independent chat-header color', async () => {
  const app = await read('../js/app.js');
  const config = await read('../js/config.js');
  const theme = await read('../js/core/theme.js');
  const html = await read('../index.html');
  assert.match(app, /chatHeaderBg: '聊天界面顶部导航栏'/);
  assert.match(config, /chatHeaderBg: '#[0-9a-f]{6}'/i);
  assert.match(theme, /chatHeaderBg: '--chat-header-bg'/);
  assert.match(html, /class="settings-module-card" data-settings-open="chat"[\s\S]*?自定义回复/);
  assert.match(html, /class="settings-module-card" data-settings-open="appearance"[\s\S]*?美化设置/);
});
