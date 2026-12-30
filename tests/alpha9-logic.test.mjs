import assert from 'node:assert/strict';
import { apply2048Move, createSlidingPuzzle, isSlidingPuzzleSolved, chooseSlidingPartnerMove, initGames } from '../js/modules/games.js';
import { GAME_DIALOGUE, pickGameLine } from '../js/modules/game-dialogue.js';
import { createDefaultState } from '../js/config.js';
import { normalizeState, state } from '../js/core/state.js';
import { storage } from '../js/core/storage.js';
import { createFullBackup, validateFullBackup } from '../js/modules/data-manager.js';

// 2048: equal tiles merge once per move and score correctly.
let result = apply2048Move([[2,2,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]], 'left');
assert.deepEqual(result.board[0], [4,4,0,0]);
assert.equal(result.gained, 8);
assert.equal(result.merged, true);
result = apply2048Move([[2,2,4,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], 'left');
assert.deepEqual(result.board[0], [4,4,0,0]);
assert.equal(result.gained, 4);
result = apply2048Move([[4,4,4,4],[0,0,0,0],[0,0,0,0],[0,0,0,0]], 'left');
assert.deepEqual(result.board[0], [8,8,0,0]);
assert.equal(result.gained, 16);
assert.equal(result.moved, true);
assert.equal(apply2048Move([[2,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], 'left').moved, false);

// Sliding puzzle boards are made from legal moves off the solved state, so are reachable.
function inversions(values) {
  const numbers = values.filter(value => value !== 0);
  let total = 0;
  for (let i = 0; i < numbers.length; i++) for (let j = i + 1; j < numbers.length; j++) if (numbers[i] > numbers[j]) total++;
  return total;
}
for (const size of [3,4,5]) {
  for (let seed = 1; seed <= 30; seed++) {
    let state = seed * 7919;
    const rng = () => { state = (state * 48271) % 2147483647; return (state - 1) / 2147483646; };
    const board = createSlidingPuzzle(size, rng);
    assert.equal(board.length, size * size);
    assert.equal(new Set(board).size, size * size);
    assert.equal(board.filter(value => value === 0).length, 1);
    assert.equal(isSlidingPuzzleSolved(board), false, `unexpected solved scramble size=${size} seed=${seed}`);
    const inv = inversions(board);
    if (size % 2 === 1) assert.equal(inv % 2, 0);
    else {
      const blankRowFromBottom = size - Math.floor(board.indexOf(0) / size);
      assert.equal((inv + blankRowFromBottom) % 2, 1);
    }
  }
}


// Partner turn in the sliding puzzle: one legal move, avoiding an immediate undo and preferring progress.
const almostSolved = [1,2,3,4,5,6,7,0,8];
assert.equal(chooseSlidingPartnerMove(almostSolved, 3, 6, () => 0), 8, 'partner should move the final tile toward its target');
assert.equal(chooseSlidingPartnerMove(almostSolved, 3, 7), 8, 'partner move should be a legal adjacent tile');
assert.equal(chooseSlidingPartnerMove([1,2,3], 3), -1, 'invalid sliding board size should be rejected');

// Game dialogue is a separate fixed resource, with the user's supplied lines intact.
const expectedCounts = {
  general: { inviteStart: 3, yourTurn: 2, win: 3 },
  game2048: { mergeSuccess: 5, bigTile: 5, near2048: 4, boardCrowded: 5, highScore: 5 },
  numberPuzzle: { move: 3, rowComplete: 3, mistake: 5, nearFinish: 6, solved: 6 },
  miniMonopoly: { roll: 4, buyProperty: 4, rentReceived: 6, opponentProperty: 4, event: 4, lowFunds: 8 }
};
for (const [section, categories] of Object.entries(expectedCounts)) {
  for (const [key, count] of Object.entries(categories)) {
    assert.equal(GAME_DIALOGUE[section][key].length, count, `${section}.${key}`);
    assert.ok(GAME_DIALOGUE[section][key].every(line => typeof line === 'string' && line.trim()));
    assert.ok(pickGameLine(`${section}.${key}`, () => 0).length > 0);
  }
}

// Alpha 7 migration: merge channel-specific partner text pools into Main Card,
// preserve original pools in the archive, and keep main weights on name conflicts.
const legacy = createDefaultState();
legacy.meta.libraryMergeAlpha8 = false;
legacy.libraries.replies = [{ id: 'reply-1', text: '早上好', group: '日常', blocked: false, enabled: true }];
legacy.libraries.moments = [{ id: 'moment-1', text: '今天的天空很好', group: '生活', blocked: false, enabled: true }, { id: 'moment-dup', text: '早上好', group: '日常' }, { id: 'moment-case-dup', text: '  ＡＢＣ  ', group: '测试' }];
legacy.libraries.diary = [{ id: 'diary-1', text: '今天也要好好休息', group: '生活' }];
legacy.libraries.letters = [{ id: 'letter-1', text: '晚安', group: '' }, { id: 'letter-ascii-dup', text: 'abc', group: '测试' }];
legacy.weights.replies = { '日常': { weight: 70, disabled: false } };
legacy.weights.moments = { '日常': { weight: 15, disabled: false }, '生活': { weight: 35, disabled: false } };
legacy.weights.diary = { '未分组': { weight: 20, disabled: false } };
const migrated = normalizeState(legacy);
assert.equal(migrated.libraries.replies.length, 5, 'legacy channel pools should deduplicate into Main Card (including Unicode/case duplicates)');
assert.deepEqual(migrated.libraries.moments, []);
assert.deepEqual(migrated.libraries.diary, []);
assert.deepEqual(migrated.libraries.letters, []);
assert.equal(migrated.weights.replies['日常'].weight, 70, 'existing Main Card weight takes priority');
assert.equal(migrated.weights.replies['生活'].weight, 35, 'legacy channel group weight should be retained');
assert.equal(migrated.weights.replies['未分组'].weight, 20, 'legacy ungrouped weight should be retained');
assert.equal(migrated.data.legacyArchive.alpha7ChannelLibraries.moments.length, 3, 'original channel arrays remain archived');
assert.equal(migrated.data.legacyArchive.alpha7ChannelWeights.moments['日常'].weight, 15, 'original channel weights remain archived');
assert.equal(normalizeState(migrated).libraries.replies.length, 5, 'migration is idempotent');

// Newly exported 3.0 backups use the new label; Alpha 8 / 2.0 backups remain importable.
const backupSnapshot = normalizeState(createDefaultState());
const backup3 = createFullBackup(backupSnapshot);
assert.equal(backup3.type, 'icemist-3-full-backup');
assert.equal(validateFullBackup(backup3).profile.partnerName, backupSnapshot.profile.partnerName);
const backup2 = { ...backup3, type: 'icemist-2-full-backup' };
assert.equal(validateFullBackup(backup2).profile.partnerName, backupSnapshot.profile.partnerName);

// Startup must persist the one-time migration immediately, even before the user changes a setting.
const localValues = new Map();
globalThis.window = {};
globalThis.localStorage = {
  getItem(key) { return localValues.has(key) ? localValues.get(key) : null; },
  setItem(key, value) { localValues.set(key, String(value)); },
  removeItem(key) { localValues.delete(key); },
  get length() { return localValues.size; },
  key(index) { return [...localValues.keys()][index] ?? null; }
};
await storage.open();
localStorage.setItem('icemist2:root-state', JSON.stringify(legacy));
const loaded = await state.load();
const persisted = JSON.parse(localStorage.getItem('icemist2:root-state'));
assert.equal(loaded.meta.libraryMergeAlpha8, true);
assert.equal(persisted.meta.libraryMergeAlpha8, true, 'startup migration marker must be persisted immediately');
assert.equal(persisted.libraries.replies.length, 5, 'migrated Main Card must be persisted immediately');
assert.equal(persisted.data.legacyArchive.alpha7ChannelLibraries.moments.length, 3, 'legacy records must persist in the archive');

const totalLines = Object.values(GAME_DIALOGUE).flatMap(section => Object.values(section)).reduce((sum, lines) => sum + lines.length, 0);
assert.equal(totalLines, 85);
assert.equal(pickGameLine('not.a.category'), '');
assert.equal(typeof initGames, 'function', 'the games module should load its independent dialogue module');
console.log('Alpha 9 regression tests passed: 2048 merge rules, solvable sliding puzzle generation and partner-turn move selection, 85 independent game dialogue lines, loss-safe card migration, and immediate persistence of the one-time migration.');
