import assert from 'node:assert/strict';
import {
  createSudokuSolution, createSudokuPuzzle, countSudokuSolutions, sudokuConflicts, isSudokuSolved,
  getChessLegalMoves, getAllChessLegalMoves, isChessKingInCheck, chooseChessAIMove
} from '../js/modules/games.js';
import { createFullBackup, validateFullBackup, convertLegacySources, mergeMigratedState, normalizeLegacyBackupPayload } from '../js/modules/data-manager.js';
import { createDefaultState } from '../js/config.js';

const allDigits = values => [...values].sort((a,b)=>a-b).join('') === '123456789';
const solution=createSudokuSolution();
assert.equal(solution.length,9);
solution.forEach(row=>assert.ok(allDigits(row),'Sudoku row must contain 1..9'));
for(let c=0;c<9;c++)assert.ok(allDigits(solution.map(row=>row[c])),'Sudoku column must contain 1..9');
for(let br=0;br<3;br++)for(let bc=0;bc<3;bc++){
  const box=[];for(let r=0;r<3;r++)for(let c=0;c<3;c++)box.push(solution[br*3+r][bc*3+c]);
  assert.ok(allDigits(box),'Sudoku box must contain 1..9');
}
for (const [level, holes] of [['easy',34],['normal',43],['hard',52]]) {
  const puzzle=createSudokuPuzzle(level);
  assert.equal(puzzle.board.flat().filter(value=>value===0).length,holes);
  assert.equal(puzzle.holes,holes);
  assert.equal(countSudokuSolutions(puzzle.puzzle,2),1,'Generated Sudoku puzzles must have exactly one solution');
  assert.equal(isSudokuSolved(puzzle.solution,puzzle.solution),true);
  assert.equal(isSudokuSolved(puzzle.puzzle,puzzle.solution),false);
}
const puzzle=createSudokuPuzzle('normal');
const invalid=puzzle.solution.map(row=>row.slice());invalid[0][0]=invalid[0][1];
assert.ok(sudokuConflicts(invalid).has('0-0'));

const initial=[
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
assert.ok(getChessLegalMoves(initial,9,1).length>0,'Red horse should have opening moves');
const aiMove=chooseChessAIMove(initial,()=>0.5);
assert.ok(aiMove,'Black AI should find an opening move');
const afterAI=initial.map(row=>row.slice());
afterAI[aiMove.to[0]][aiMove.to[1]]=afterAI[aiMove.from[0]][aiMove.from[1]];
afterAI[aiMove.from[0]][aiMove.from[1]]=null;
assert.equal(afterAI.flat().filter(Boolean).length,32-(aiMove.captured?1:0),'AI move updates piece count consistently with capture status');

// Black general is checked by a red rook on the same file. Every legal black response must resolve check.
const checked=Array.from({length:10},()=>Array(9).fill(null));
checked[0][4]='bK';checked[9][3]='rK';checked[5][4]='rR';checked[0][3]='bA';
assert.equal(isChessKingInCheck(checked,'b'),true);
const responses=getAllChessLegalMoves(checked,'b');
assert.ok(responses.length>0,'Black should have at least one legal response');
const aiResponse=chooseChessAIMove(checked,()=>0.25);
assert.ok(responses.some(move=>move.from.join(',')===aiResponse.from.join(',')&&move.to.join(',')===aiResponse.to.join(',')),'Chess AI must choose a legal move when its general is in check');
for(const move of responses){
  const next=checked.map(row=>row.slice());next[move.to[0]][move.to[1]]=next[move.from[0]][move.from[1]];next[move.from[0]][move.from[1]]=null;
  assert.equal(isChessKingInCheck(next,'b'),false,'Black legal moves must resolve check');
}

const base=createDefaultState();base.data.messages.push({id:'m1',sender:'me',text:'hello',createdAt:1,read:true});
const backup=createFullBackup(base,'2026-12-28T00:00:00.000Z');
assert.equal(validateFullBackup(backup).data.messages.length,1);
assert.throws(()=>validateFullBackup({type:'not-a-backup'}));
const rawMessages=[{id:'old-1',sender:'user',content:'旧消息',timestamp:'2024-01-01T00:00:00.000Z'}];
const migrated=convertLegacySources({
  signature:'test-abc',idbEntryCount:1,
  localStorageEntries:{
    icemist_session_id:'"default"',
    icemist_messages_default:JSON.stringify(rawMessages),
    icemist_settings:JSON.stringify({myName:'旧昵称',partnerName:'齐司礼'}),
    icemist_anniversaries:JSON.stringify([{id:'ann-1',title:'相识日'}]),
    icemist_custom_replies:JSON.stringify({reply:{default:['在呢。']}})
  },
  databases:[{name:'ChatApp_V3',entries:[{key:'CHAT_APP_V3_sessionList',value:[{id:'session-old'}]},{key:'CHAT_APP_V3_session-old_chatMessages',value:[{id:'v3-1',sender:'user',text:'旧版聊天',timestamp:1700000000000}]}]}]
});
assert.equal(migrated.data.messages[0].text,'旧版聊天','Initial/3.x IndexedDB message should be recognized');
assert.equal(migrated.profile.myName,'旧昵称');
assert.equal(migrated.data.anniversaries.length,1);
assert.ok(migrated.data.legacyArchive.indexedDB[0].entries.length===2,'Unknown legacy fields remain archived');
const current=createDefaultState();current.profile.myName='当前昵称';current.settings.autoReplyEnabled=false;
current.data.moments.profile.bio='当前签名';
current.data.moments.notifications.push({id:'notice-current',text:'当前通知'});
current.data.legacyArchive={sourceSignature:'previous-import',localStorageEntries:{old:'keep me'}};
const partial=convertLegacySources({signature:'only-diary',idbEntryCount:0,localStorageEntries:{icemist_diary_data_v1:JSON.stringify({my:[{id:'d1'}],partner:[]})},databases:[]});
const merged=mergeMigratedState(current,partial);
assert.equal(merged.profile.myName,'当前昵称','A scan without profile fields must not reset the current profile');
assert.equal(merged.settings.autoReplyEnabled,false,'A scan without settings must not reset current preferences');
assert.equal(merged.data.diary.mine.length,1);
assert.equal(merged.data.moments.profile.bio,'当前签名','Partial migrations must preserve current moment profile fields');
assert.equal(merged.data.moments.notifications[0].id,'notice-current','Partial migrations must preserve current notifications');
assert.equal(merged.data.legacyArchive.sources.length,2,'New migrations must preserve prior legacy archives');

const legacyV1=normalizeLegacyBackupPayload({manifest:{version:5,app:'IceMist',exportedAt:'2024-01-01'},snapshot:{icemist_messages_default:JSON.stringify(rawMessages)},media:{'media-key':'data:image/png;base64,AAA'}},'icemist-backup.json');
assert.equal(legacyV1.preview.counts.messages,1,'Legacy 1.0 JSON backup should expose its chat messages');
assert.equal(legacyV1.databases[0].entries[0].value,'data:image/png;base64,AAA','Legacy media entries should remain available for archival');
const legacyV4=normalizeLegacyBackupPayload({type:'chatapp-backup-v4',formatVersion:4,appPrefix:'CHAT_APP_V3_',localStorage:{'CHAT_APP_V3_sessionList':'[]'},localforage:{'CHAT_APP_V3_sid_chatMessages':[{id:'m-v4',sender:'user',text:'v4 message'}]},mediaStore:{img1:'data:image/png;base64,AAA'}},'chatapp-backup.json');
assert.equal(legacyV4.preview.counts.messages,1,'Legacy ChatApp JSON backup should expose localForage messages');
const expanded=normalizeLegacyBackupPayload({type:'chatapp-backup-v4',formatVersion:4,localStorage:{'icemist_test':JSON.stringify({image:{__mRef:'img1'}})},mediaStore:{img1:'data:image/png;base64,AAA'}},'media-backup.json');
assert.equal(JSON.parse(expanded.localStorageEntries.icemist_test).image,'data:image/png;base64,AAA','Separated media references should be expanded when mediaStore is included');
console.log('Alpha 7 logic tests passed.');
