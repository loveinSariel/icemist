import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const chat = fs.readFileSync(new URL('../js/modules/chat.js', import.meta.url), 'utf8');
const config = fs.readFileSync(new URL('../js/config.js', import.meta.url), 'utf8');

test('partner diary card quantity is a configurable random interval, not a fixed five-card cap', () => {
  assert.match(config, /diary:\s*\{[^}]*cardCountMin:\s*3,\s*cardCountMax:\s*8/);
  assert.match(chat, /data-activity-count-min="\$\{type\}"/);
  assert.match(chat, /data-activity-count-max="\$\{type\}"/);
  assert.match(chat, /Math\.min\(30, Number\(config\.cardCountMin/);
  assert.match(chat, /Math\.min\(30, Number\(config\.cardCountMax/);
  assert.match(chat, /minCount \+ Math\.floor\(Math\.random\(\) \* \(maxCount - minCount \+ 1\)\)/);
  assert.match(chat, /function drawWeightedItems\(type, count\)/);
  assert.match(chat, /pool\.splice\(pickedIndex, 1\)/, 'a selected card is removed from the current draw pool to prevent duplicates');
});

test('legacy single-count setting remains readable and new range is persisted without a storage migration', () => {
  assert.match(chat, /config\.cardCountMin \?\? \(type === 'diary' \? defaultMin : legacyCount\)/);
  assert.match(chat, /config\.cardCountMax \?\? \(type === 'diary' \? defaultMax/);
  assert.match(chat, /config\.cardCount = config\.cardCountMax/);
});
