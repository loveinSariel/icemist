import { pickGameLine } from './game-dialogue.js';
const $ = (selector, root = document) => root.querySelector(selector);
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const uid = prefix => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const PIECE_TEXT = { rK: '帅', rA: '仕', rB: '相', rN: '马', rR: '车', rC: '炮', rP: '兵', bK: '将', bA: '士', bB: '象', bN: '马', bR: '车', bC: '炮', bP: '卒' };
const PIECE_VALUE = { K: 10000, R: 900, C: 480, N: 430, B: 220, A: 220, P: 100 };
const INITIAL_CHESS = [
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
const cloneBoard = board => board.map(row => row.slice());
const inside = (r, c) => r >= 0 && r < 10 && c >= 0 && c < 9;
const colorOf = piece => piece?.[0] || null;
const typeOf = piece => piece?.[1] || null;

function shuffled(values, rng) {
  const result = values.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
export function createSudokuSolution(rng = Math.random) {
  const base = shuffled([0,1,2], rng);
  const bands = shuffled([0,1,2], rng);
  const rows = bands.flatMap(b => base.map(r => b * 3 + r));
  const stacks = shuffled([0,1,2], rng);
  const cols = stacks.flatMap(stack => shuffled([0,1,2], rng).map(c => stack * 3 + c));
  const nums = shuffled([1,2,3,4,5,6,7,8,9], rng);
  return rows.map(r => cols.map(c => nums[(r * 3 + Math.floor(r / 3) + c) % 9]));
}
export function countSudokuSolutions(inputBoard, limit = 2) {
  const board = inputBoard.map(row => row.slice());
  let count = 0;
  function solve() {
    if (count >= limit) return;
    let best = null, candidates = null;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      if (board[r][c]) continue;
      const used = new Set();
      for (let i = 0; i < 9; i++) { used.add(board[r][i]); used.add(board[i][c]); }
      const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
      for (let rr = br; rr < br + 3; rr++) for (let cc = bc; cc < bc + 3; cc++) used.add(board[rr][cc]);
      const options = [1,2,3,4,5,6,7,8,9].filter(value => !used.has(value));
      if (!options.length) return;
      if (!candidates || options.length < candidates.length) { best = [r,c]; candidates = options; if (options.length === 1) break; }
    }
    if (!best) { count++; return; }
    const [r,c] = best;
    for (const value of candidates) { board[r][c] = value; solve(); board[r][c] = 0; if (count >= limit) return; }
  }
  solve();
  return count;
}
export function createSudokuPuzzle(level = 'normal', rng = Math.random) {
  const solution = createSudokuSolution(rng);
  const board = solution.map(row => row.slice());
  const targetHoles = level === 'easy' ? 34 : level === 'hard' ? 52 : 43;
  const positions = shuffled(Array.from({ length: 81 }, (_, i) => i), rng);
  let removed = 0;
  for (const index of positions) {
    if (removed >= targetHoles) break;
    const r = Math.floor(index / 9), c = index % 9, previous = board[r][c];
    board[r][c] = 0;
    if (countSudokuSolutions(board, 2) === 1) removed++;
    else board[r][c] = previous;
  }
  return { solution, puzzle: board.map(row => row.slice()), board, level, holes: removed };
}
export function sudokuConflicts(board) {
  const conflicts = new Set();
  const addDuplicates = cells => {
    const groups = new Map();
    cells.forEach(([r,c]) => {
      const value = board[r][c];
      if (!value) return;
      if (!groups.has(value)) groups.set(value, []);
      groups.get(value).push(`${r}-${c}`);
    });
    groups.forEach(cellsForValue => { if (cellsForValue.length > 1) cellsForValue.forEach(key => conflicts.add(key)); });
  };
  for (let r = 0; r < 9; r++) addDuplicates(Array.from({ length: 9 }, (_, c) => [r,c]));
  for (let c = 0; c < 9; c++) addDuplicates(Array.from({ length: 9 }, (_, r) => [r,c]));
  for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) {
    addDuplicates(Array.from({ length: 9 }, (_, i) => [br * 3 + Math.floor(i / 3), bc * 3 + i % 3]));
  }
  return conflicts;
}
export function isSudokuSolved(board, solution) {
  return board.every((row, r) => row.every((value, c) => value === solution[r][c]));
}

export function apply2048Move(sourceBoard, direction) {
  if (!Array.isArray(sourceBoard) || sourceBoard.length !== 4 || !['left','right','up','down'].includes(direction)) throw new Error('2048 棋盘或移动方向无效。');
  const board = sourceBoard.map(row => row.slice());
  let gained = 0, merged = false, maxTile = 0;
  for (let i = 0; i < 4; i++) {
    const coords = direction === 'left' ? Array.from({length:4},(_,j)=>[i,j]) :
      direction === 'right' ? Array.from({length:4},(_,j)=>[i,3-j]) :
      direction === 'up' ? Array.from({length:4},(_,j)=>[j,i]) : Array.from({length:4},(_,j)=>[3-j,i]);
    const values = coords.map(([r,c]) => board[r][c]).filter(Boolean);
    const next = [];
    for (let j = 0; j < values.length; j++) {
      if (values[j] === values[j+1]) { const doubled = values[j] * 2; next.push(doubled); gained += doubled; merged = true; j++; }
      else next.push(values[j]);
    }
    while (next.length < 4) next.push(0);
    coords.forEach(([r,c],index) => { board[r][c] = next[index]; maxTile = Math.max(maxTile,next[index]); });
  }
  return { board, gained, merged, maxTile, moved: JSON.stringify(board) !== JSON.stringify(sourceBoard) };
}

export function createSlidingPuzzle(size = 4, rng = Math.random) {
  size = [3,4,5].includes(Number(size)) ? Number(size) : 4;
  const board = Array.from({length:size*size},(_,i)=>i===size*size-1?0:i+1);
  let zero = board.length - 1, previous = -1;
  const neighbors = index => [index-size,index+size,index-1,index+1].filter(next => next >= 0 && next < size*size && (Math.abs(Math.floor(next/size)-Math.floor(index/size)) + Math.abs(next%size-index%size) === 1));
  for (let i=0;i<size*size*size*4;i++) {
    const possible = neighbors(zero).filter(next=>next!==previous);
    const picked = possible[Math.floor(rng()*possible.length)];
    [board[zero],board[picked]]=[board[picked],board[zero]]; previous=zero; zero=picked;
  }
  // The random walk may theoretically return to the solved arrangement; nudge it once so a new game is not already finished.
  if (board.every((value,index)=>value === (index === board.length-1 ? 0 : index+1))) {
    const picked = neighbors(zero)[0];
    [board[zero],board[picked]]=[board[picked],board[zero]];
  }
  return board;
}

export function isSlidingPuzzleSolved(board) {
  return Array.isArray(board) && board.every((value,index)=>value === (index === board.length-1 ? 0 : index+1));
}

export function chooseSlidingPartnerMove(board, size, previousBlankIndex = -1, rng = Math.random) {
  if (!Array.isArray(board) || ![3,4,5].includes(Number(size)) || board.length !== size * size) return -1;
  const blank = board.indexOf(0);
  if (blank < 0) return -1;
  const row = Math.floor(blank / size), col = blank % size;
  const candidates = [blank-size, blank+size, blank-1, blank+1].filter(index =>
    index >= 0 && index < board.length &&
    Math.abs(Math.floor(index / size) - row) + Math.abs(index % size - col) === 1
  );
  if (!candidates.length) return -1;
  const withoutImmediateUndo = candidates.filter(index => index !== previousBlankIndex);
  const usable = withoutImmediateUndo.length ? withoutImmediateUndo : candidates;
  const distance = candidate => {
    const next = board.slice();
    [next[blank], next[candidate]] = [next[candidate], next[blank]];
    return next.reduce((total, value, index) => {
      if (!value) return total;
      const goal = value - 1;
      return total + Math.abs(Math.floor(index / size) - Math.floor(goal / size)) + Math.abs(index % size - goal % size);
    }, 0);
  };
  const scored = usable.map(index => ({ index, score: distance(index) }));
  const bestScore = Math.min(...scored.map(item => item.score));
  const best = scored.filter(item => item.score === bestScore).map(item => item.index);
  const randomValue = Math.max(0, Math.min(0.999999999, Number(rng()) || 0));
  return best[Math.floor(randomValue * best.length)];
}

function betweenCount(board, r1, c1, r2, c2) {
  if (r1 !== r2 && c1 !== c2) return -1;
  const dr = Math.sign(r2 - r1), dc = Math.sign(c2 - c1);
  let count = 0, r = r1 + dr, c = c1 + dc;
  while (r !== r2 || c !== c2) { if (board[r][c]) count++; r += dr; c += dc; }
  return count;
}
function inPalace(color, r, c) { return c >= 3 && c <= 5 && (color === 'r' ? r >= 7 : r <= 2); }
function pseudoMoves(board, r, c) {
  const piece = board[r]?.[c];
  if (!piece) return [];
  const color = colorOf(piece), type = typeOf(piece), moves = [];
  const add = (nr, nc, canCaptureOnly = false, canQuietOnly = false) => {
    if (!inside(nr, nc)) return;
    const target = board[nr][nc];
    if (target && colorOf(target) === color) return;
    if (canCaptureOnly && !target) return;
    if (canQuietOnly && target) return;
    moves.push([nr, nc]);
  };
  if (type === 'R' || type === 'C') {
    for (const [dr,dc] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      let nr = r + dr, nc = c + dc, jumped = false;
      while (inside(nr,nc)) {
        const target = board[nr][nc];
        if (type === 'R') { if (!target) add(nr,nc); else { if (colorOf(target) !== color) add(nr,nc); break; } }
        else if (!jumped) { if (!target) add(nr,nc); else jumped = true; }
        else if (target) { if (colorOf(target) !== color) add(nr,nc, true); break; }
        nr += dr; nc += dc;
      }
    }
  } else if (type === 'N') {
    const legs = [[-1,0,[-2,-1],[-2,1]],[1,0,[2,-1],[2,1]],[0,-1,[-1,-2],[1,-2]],[0,1,[-1,2],[1,2]]];
    for (const [lr,lc,...targets] of legs) if (!board[r+lr]?.[c+lc]) targets.forEach(([dr,dc]) => add(r+dr,c+dc));
  } else if (type === 'B') {
    for (const [dr,dc] of [[-2,-2],[-2,2],[2,-2],[2,2]]) {
      const nr=r+dr,nc=c+dc;
      if (!inside(nr,nc) || (color === 'r' ? nr < 5 : nr > 4) || board[r+dr/2]?.[c+dc/2]) continue;
      add(nr,nc);
    }
  } else if (type === 'A') {
    for (const [dr,dc] of [[-1,-1],[-1,1],[1,-1],[1,1]]) { const nr=r+dr,nc=c+dc; if (inPalace(color,nr,nc)) add(nr,nc); }
  } else if (type === 'K') {
    for (const [dr,dc] of [[-1,0],[1,0],[0,-1],[0,1]]) { const nr=r+dr,nc=c+dc; if (inPalace(color,nr,nc)) add(nr,nc); }
    // 将帅照面规则
    const step = color === 'r' ? -1 : 1;
    for (let nr=r+step; nr>=0 && nr<10; nr+=step) {
      if (board[nr][c]) { if (board[nr][c] === (color === 'r' ? 'bK' : 'rK')) add(nr,c); break; }
    }
  } else if (type === 'P') {
    const forward = color === 'r' ? -1 : 1;
    add(r+forward,c);
    if (color === 'r' ? r <= 4 : r >= 5) { add(r,c-1); add(r,c+1); }
  }
  return moves;
}
function findKing(board, color) {
  for (let r=0;r<10;r++) for (let c=0;c<9;c++) if (board[r][c] === `${color}K`) return [r,c];
  return null;
}
export function isChessSquareAttacked(board, r, c, byColor) {
  for (let pr=0;pr<10;pr++) for (let pc=0;pc<9;pc++) {
    if (colorOf(board[pr][pc]) !== byColor) continue;
    if (pseudoMoves(board,pr,pc).some(([nr,nc]) => nr===r && nc===c)) return true;
  }
  return false;
}
export function isChessKingInCheck(board, color) {
  const king = findKing(board,color);
  if (!king) return true;
  return isChessSquareAttacked(board,king[0],king[1],color === 'r' ? 'b' : 'r');
}
export function getChessLegalMoves(board, r, c) {
  const piece = board[r]?.[c];
  if (!piece) return [];
  const color = colorOf(piece);
  return pseudoMoves(board,r,c).filter(([nr,nc]) => {
    const next = cloneBoard(board); next[nr][nc] = next[r][c]; next[r][c] = null;
    return !isChessKingInCheck(next,color);
  });
}
export function getAllChessLegalMoves(board, color) {
  const all = [];
  for (let r=0;r<10;r++) for (let c=0;c<9;c++) if (colorOf(board[r][c])===color) {
    getChessLegalMoves(board,r,c).forEach(([nr,nc]) => all.push({ from:[r,c], to:[nr,nc], piece:board[r][c], captured:board[nr][nc] }));
  }
  return all;
}
function moveChess(board, move) {
  const next=cloneBoard(board); next[move.to[0]][move.to[1]]=next[move.from[0]][move.from[1]]; next[move.from[0]][move.from[1]]=null; return next;
}
function evaluateChessPosition(board) {
  let score = 0;
  for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
    const piece = board[r][c];
    if (!piece) continue;
    const color = colorOf(piece), type = typeOf(piece), sign = color === 'b' ? 1 : -1;
    const value = PIECE_VALUE[type] || 0;
    score += sign * value;
    const center = 4 - Math.abs(c - 4);
    if (type === 'P') {
      const progress = color === 'b' ? Math.max(0, r - 3) : Math.max(0, 6 - r);
      score += sign * (progress * 9 + center * (progress > 0 ? 2.2 : 0.8));
    } else if (type === 'N') {
      score += sign * (center * 5 + (color === 'b' ? r : 9 - r) * 1.2);
      if ((color === 'b' && r !== 0) || (color === 'r' && r !== 9)) score += sign * 9;
    } else if (type === 'C') {
      score += sign * (center * 3 + Math.max(0, 4 - Math.abs(r - 4.5)) * 1.2);
      const enemyKing = findKing(board, color === 'b' ? 'r' : 'b');
      if (enemyKing && (enemyKing[0] === r || enemyKing[1] === c)) {
        const screens = betweenCount(board, r, c, enemyKing[0], enemyKing[1]);
        if (screens === 1) score += sign * 24;
      }
    } else if (type === 'R') {
      score += sign * (center * 2 + (c === 4 ? 4 : 0));
      const mobility = pseudoMoves(board, r, c).length;
      score += sign * Math.min(18, mobility) * 1.1;
    } else if (type === 'A' || type === 'B') {
      score += sign * 8;
    }
    // Penalize loose major pieces: this catches discovered cannon/rook attacks
    // that a shallow search may otherwise miss by one reply.
    if (value >= 220) {
      const attacked = isChessSquareAttacked(board, r, c, color === 'b' ? 'r' : 'b');
      if (attacked) {
        const defended = isChessSquareAttacked(board, r, c, color);
        score -= sign * value * (defended ? 0.12 : 0.58);
      }
    }
  }
  if (isChessKingInCheck(board, 'b')) score -= 165;
  if (isChessKingInCheck(board, 'r')) score += 165;
  // Encourage safe formations: guards and elephants near the home palace support the king.
  for (const color of ['b', 'r']) {
    const king = findKing(board, color);
    if (!king) continue;
    let guards = 0;
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const piece = board[r][c];
      if (colorOf(piece) !== color || !['A', 'B'].includes(typeOf(piece))) continue;
      if (Math.abs(r - king[0]) <= 2 && Math.abs(c - king[1]) <= 2) guards++;
    }
    score += (color === 'b' ? 1 : -1) * guards * 7;
  }
  return score;
}

function orderedChessMoves(board, color) {
  return getAllChessLegalMoves(board, color).map(move => ({
    move, order: (PIECE_VALUE[typeOf(move.captured)] || 0) * 8 + (typeOf(move.piece) === 'P' ? 8 : 0)
  })).sort((a, b) => b.order - a.order).map(item => item.move);
}

function minimaxChess(board, side, depth, alpha, beta, context) {
  context.nodes++;
  if (depth <= 0 || context.nodes > context.nodeLimit || !findKing(board, 'b') || !findKing(board, 'r')) {
    if (!findKing(board, 'b')) return -100000;
    if (!findKing(board, 'r')) return 100000;
    return evaluateChessPosition(board);
  }
  const moves = orderedChessMoves(board, side);
  if (!moves.length) return side === 'b' ? -90000 - depth : 90000 + depth;
  if (side === 'b') {
    let best = -Infinity;
    for (const move of moves) {
      const score = minimaxChess(moveChess(board, move), 'r', depth - 1, alpha, beta, context);
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
      if (beta <= alpha || context.nodes > context.nodeLimit) break;
    }
    return best;
  }
  let best = Infinity;
  for (const move of moves) {
    const score = minimaxChess(moveChess(board, move), 'b', depth - 1, alpha, beta, context);
    best = Math.min(best, score);
    beta = Math.min(beta, best);
    if (beta <= alpha || context.nodes > context.nodeLimit) break;
  }
  return best;
}

export function chooseChessAIMove(board, rng = Math.random) {
  const moves = orderedChessMoves(board, 'b');
  if (!moves.length) return null;
  // Three-ply alpha-beta search with a bounded per-root budget keeps mobile play responsive.
  const depth = 3;
  const perMoveNodeLimit = Math.max(80, Math.floor(5000 / moves.length));
  let best = -Infinity;
  const candidates = [];
  for (const move of moves) {
    const next = moveChess(board, move);
    const context = { nodes: 0, nodeLimit: perMoveNodeLimit };
    const score = minimaxChess(next, 'r', depth - 1, -Infinity, Infinity, context) + rng() * 0.04;
    if (score > best + 0.001) { best = score; candidates.length = 0; candidates.push(move); }
    else if (Math.abs(score - best) <= 0.001) candidates.push(move);
  }
  return candidates[Math.floor(Math.max(0, Math.min(0.999999, Number(rng()) || 0)) * candidates.length)] || moves[0];
}

export function initGames(appState) {
  const root = $('#games-content');
  if (!root) return;
  const toast = message => {
    const region = $('#toast-region'); if (!region) return;
    const node=document.createElement('div'); node.className='toast'; node.textContent=message; region.replaceChildren(node);
    setTimeout(()=>node.remove(),2300);
  };
  let memory = null, sudoku = null, chess = null, game2048 = null, sliding = null, monopoly = null, timers = [];
  const gameLine = key => pickGameLine(key) || '';
  const gameMessage = key => gameLine(key);
  const getGamesData = () => appState?.get('data.games') || {};
  const saveGameData = async patch => appState?.update(draft => { draft.data.games = { ...draft.data.games, ...patch }; });
  const formatTime = ms => { const sec=Math.max(0,Math.floor(ms/1000)); return `${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`; };
  const stopTimers = () => { timers.forEach(clearInterval); timers=[]; };
  const setPage = html => { stopTimers(); root.innerHTML=html; };
  const renderHome = () => {
    const stats=getGamesData();
    setPage(`<div class="game-welcome-note">${escapeHTML(gameLine('general.inviteStart'))}</div><p class="section-intro">留一点时间，和他玩一局。</p>
      <button class="game-card" type="button" data-game="memory"><span class="game-emoji">🃏</span><span><strong>翻牌配对</strong><small>你和齐司礼轮流寻找相同图案 · 最佳用时 ${stats.memoryBest ? formatTime(stats.memoryBest) : '暂无'}</small></span><span class="chevron">›</span></button>
      <button class="game-card" type="button" data-game="sudoku"><span class="game-emoji">▦</span><span><strong>数独</strong><small>9×9 数字挑战 · 最佳用时 ${stats.sudokuBest ? formatTime(stats.sudokuBest) : '暂无'}</small></span><span class="chevron">›</span></button>
      <button class="game-card" type="button" data-game="chess"><span class="game-emoji">♟</span><span><strong>中国象棋</strong><small>你执红棋，齐司礼执黑棋 · 胜 ${stats.chessStats?.wins||0} / 负 ${stats.chessStats?.losses||0}</small></span><span class="chevron">›</span></button>
      <button class="game-card" type="button" data-game="2048"><span class="game-emoji">🔢</span><span><strong>2048</strong><small>合并数字，挑战最高分 · 最高纪录 ${stats.game2048Stats?.bestScore || 0}</small></span><span class="chevron">›</span></button>
      <button class="game-card" type="button" data-game="sliding"><span class="game-emoji">▦</span><span><strong>数字华容道</strong><small>移动数字完成排序 · 最佳用时 ${stats.numberPuzzleStats?.bestMs ? formatTime(stats.numberPuzzleStats.bestMs) : '暂无'}</small></span><span class="chevron">›</span></button>
      <button class="game-card" type="button" data-game="monopoly"><span class="game-emoji">🎲</span><span><strong>迷你大富翁</strong><small>和齐司礼轮流掷骰子，买地与收租 · 对战 ${stats.monopolyStats?.wins || 0} 胜</small></span><span class="chevron">›</span></button>
      <p class="muted-note game-note">游戏成绩会保存在本机数据中，并包含在全量备份里。</p>`);
  };
  const backButton = title => `<div class="game-toolbar-head"><button class="soft-button" type="button" data-game-home>‹ 返回游戏</button><strong>${title}</strong><span></span></div>`;

  function startMemory() {
    const icons=['🍓','🍰','🍵','🍑','🧁','🍒','🍮','🍪'];
    const cards=[...icons,...icons].sort(()=>Math.random()-.5).map((value,index)=>({id:index,value,matched:false}));
    memory={cards,turn:'me',first:null,lock:false,me:0,partner:0,moves:0,startAt:Date.now(),seen:{me:{},partner:{}},finished:false};
    renderMemory();
  }
  function renderMemory() {
    if (!memory) return;
    setPage(`${backButton('翻牌配对')}<div class="game-stats-row"><span>用时 <b id="memory-time">00:00</b></span><span>我 <b>${memory.me}</b> : <b>${memory.partner}</b> 齐司礼</span><span>${memory.turn==='me'?'轮到你':'齐司礼的回合'}</span><button class="soft-button" data-memory-restart>重新开始</button></div>
      <div class="memory-grid">${memory.cards.map(card=>`<button class="memory-card ${card.matched?'is-matched':''}" type="button" data-memory-card="${card.id}" ${card.matched?'disabled':''} aria-label="${card.matched?'已配对':'翻开卡片'}">${card.matched||memory.revealed?.includes(card.id)?card.value:'✧'}</button>`).join('')}</div>
      <p class="muted-note game-message">${memory.finished?`游戏结束，${memory.me>memory.partner?'你赢了！':memory.me<memory.partner?'齐司礼赢了。':'平局。'}`:'配对成功就可以再得一分，没配对成功便轮到另一方。'}</p>`);
    const time=$('#memory-time'); if(time) { const update=()=>{ if(time.isConnected) time.textContent=formatTime(Date.now()-memory.startAt); }; update(); if(!memory.finished) timers.push(setInterval(update,1000)); }
  }
  function revealMemory(id) {
    if (!memory || memory.lock || memory.finished || memory.turn!=='me') return;
    const card=memory.cards[id]; if (!card||card.matched||memory.revealed?.includes(id)) return;
    memory.revealed ??=[]; memory.revealed.push(id); memory.seen.me[id]=card.value;
    if(memory.revealed.length===2) {
      memory.moves++; const [a,b]=memory.revealed.map(index=>memory.cards[index]);
      if(a.value===b.value) { a.matched=b.matched=true; memory.me++; memory.revealed=[]; finishMemoryIfDone(); renderMemory(); }
      else { memory.lock=true; renderMemory(); const pair=memory.revealed.slice(); setTimeout(()=>{ if(!memory)return; memory.revealed=[]; memory.lock=false; memory.turn='partner'; partnerMemoryTurn(); },850); }
    } else renderMemory();
  }
  function partnerMemoryTurn() {
    if(!memory||memory.finished)return;
    const available=memory.cards.map((card,index)=>({card,index})).filter(item=>!item.card.matched);
    let picks=[];
    const known=new Map();
    available.forEach(({card,index})=>{ const seen=memory.seen.partner[index]; if(seen){ if(!known.has(seen))known.set(seen,[]);known.get(seen).push(index); } });
    const knownPair=[...known.values()].find(pair=>pair.length>=2);
    if(knownPair)picks=knownPair.slice(0,2);
    else { const first=available[Math.floor(Math.random()*available.length)]; if(!first)return; picks=[first.index]; const possible=available.filter(item=>item.index!==first.index); const second=possible[Math.floor(Math.random()*possible.length)]; if(second)picks.push(second.index); }
    memory.revealed=picks;
    picks.forEach(index=>{memory.seen.partner[index]=memory.cards[index].value;});
    renderMemory();
    setTimeout(()=>{
      if(!memory||memory.finished)return;
      if(picks.length===2&&memory.cards[picks[0]].value===memory.cards[picks[1]].value){picks.forEach(i=>memory.cards[i].matched=true);memory.partner++;memory.revealed=[];finishMemoryIfDone();renderMemory();if(!memory.finished)setTimeout(()=>{if(!memory)return;partnerMemoryTurn();},450);}
      else { setTimeout(()=>{if(!memory)return;memory.revealed=[];memory.turn='me';renderMemory();},650); }
    },800);
  }
  async function finishMemoryIfDone() {
    if(memory.cards.every(card=>card.matched)) {
      memory.finished=true; const elapsed=Date.now()-memory.startAt; const old=getGamesData().memoryBest;
      if(!old||elapsed<old) await saveGameData({memoryBest:elapsed,memoryStats:{wins:(getGamesData().memoryStats?.wins||0)+(memory.me>memory.partner?1:0),losses:(getGamesData().memoryStats?.losses||0)+(memory.me<memory.partner?1:0),draws:(getGamesData().memoryStats?.draws||0)+(memory.me===memory.partner?1:0)}});
      else await saveGameData({memoryStats:{wins:(getGamesData().memoryStats?.wins||0)+(memory.me>memory.partner?1:0),losses:(getGamesData().memoryStats?.losses||0)+(memory.me<memory.partner?1:0),draws:(getGamesData().memoryStats?.draws||0)+(memory.me===memory.partner?1:0)}});
      setTimeout(()=>toast(memory.me>memory.partner?'这局你赢啦！':memory.me<memory.partner?'齐司礼赢了，下次再来。':'打成平手啦！'),80);
    }
  }

  function startSudoku(level='normal') {
    const puzzle=createSudokuPuzzle(level);
    sudoku={...puzzle,selected:null,startAt:Date.now(),mistakes:0,finished:false};
    renderSudoku();
  }
  function renderSudoku() {
    if(!sudoku)return;
    const conflicts=sudokuConflicts(sudoku.board);
    setPage(`${backButton('数独')}<div class="game-toolbar-row"><span>用时 <b id="sudoku-time">00:00</b></span><label class="game-level">难度 <select id="sudoku-level"><option value="easy" ${sudoku.level==='easy'?'selected':''}>简单</option><option value="normal" ${sudoku.level==='normal'?'selected':''}>普通</option><option value="hard" ${sudoku.level==='hard'?'selected':''}>困难</option></select></label><button class="soft-button" data-sudoku-hint>提示</button><button class="soft-button" data-sudoku-new>新游戏</button></div>
      <div class="sudoku-wrap"><div class="sudoku-grid" role="grid" aria-label="数独棋盘">${sudoku.board.flatMap((row,r)=>row.map((value,c)=>{const fixed=sudoku.puzzle[r][c]!==0,selected=sudoku.selected?.[0]===r&&sudoku.selected?.[1]===c,conflict=conflicts.has(`${r}-${c}`);return `<button class="sudoku-cell ${fixed?'is-fixed':''} ${selected?'is-selected':''} ${conflict?'is-conflict':''} ${c%3===2?'box-right':''} ${r%3===2?'box-bottom':''}" type="button" data-sudoku-cell="${r},${c}" ${fixed||sudoku.finished?'disabled':''}>${value||''}</button>`;})).join('')}</div>
      <div class="sudoku-numpad">${[1,2,3,4,5,6,7,8,9].map(n=>`<button type="button" data-sudoku-number="${n}" ${!sudoku.selected||sudoku.finished?'disabled':''}>${n}</button>`).join('')}<button type="button" data-sudoku-number="0" class="sudoku-erase" ${!sudoku.selected||sudoku.finished?'disabled':''}>擦除</button></div></div>
      <p class="muted-note game-message">${sudoku.finished?'恭喜完成！':conflicts.size?'有重复数字，请检查红色标记。':'选择空格，再点下方数字填写。'}</p>`);
    const time=$('#sudoku-time'); const update=()=>{if(time?.isConnected)time.textContent=formatTime(Date.now()-sudoku.startAt);};update();if(!sudoku.finished)timers.push(setInterval(update,1000));
  }
  async function completeSudokuIfSolved() {
    if(!sudoku || sudoku.finished || !isSudokuSolved(sudoku.board,sudoku.solution)) return false;
    sudoku.finished=true;
    const elapsed=Date.now()-sudoku.startAt;
    const previous=getGamesData();
    const stats=previous.sudokuStats||{};
    const patch={sudokuStats:{...stats,games:(stats.games||0)+1,mistakes:sudoku.mistakes}};
    if(!previous.sudokuBest || elapsed<previous.sudokuBest) patch.sudokuBest=elapsed;
    await saveGameData(patch);
    toast('数独完成！成绩已经保存。');
    return true;
  }
  async function setSudokuValue(value) {
    if(!sudoku||!sudoku.selected||sudoku.finished)return;
    const [r,c]=sudoku.selected; sudoku.board[r][c]=value;
    if(value && value!==sudoku.solution[r][c])sudoku.mistakes++;
    await completeSudokuIfSolved();
    renderSudoku();
  }

  // 2048: single-player board with event-specific partner dialogue.
  const clone2048 = board => board.map(row => row.slice());
  function spawn2048(board) {
    const empty = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (!board[r][c]) empty.push([r,c]);
    if (!empty.length) return false;
    const [r,c] = empty[Math.floor(Math.random() * empty.length)];
    board[r][c] = Math.random() < .9 ? 2 : 4;
    return true;
  }
  function start2048() {
    const board = Array.from({ length: 4 }, () => [0,0,0,0]);
    spawn2048(board); spawn2048(board);
    game2048 = { board, score: 0, bestTile: 2, startAt: Date.now(), finished: false, moveCount: 0, newBestNotified: false, near2048Notified: false, message: gameLine('general.yourTurn') };
    render2048();
  }
  function move2048(direction) {
    if (!game2048 || game2048.finished) return;
    const result=apply2048Move(game2048.board,direction);
    if (!result.moved) return;
    game2048.board=result.board; game2048.score+=result.gained; game2048.bestTile=Math.max(game2048.bestTile,result.maxTile); game2048.moveCount++;
    spawn2048(game2048.board);
    let message=result.merged?gameLine('game2048.mergeSuccess'):gameLine('general.yourTurn');
    if (result.maxTile >= 128 && result.merged && result.maxTile > (game2048.lastBigTile || 0)) { message=gameLine('game2048.bigTile'); game2048.lastBigTile=result.maxTile; }
    if (result.maxTile >= 1024 && result.maxTile < 2048 && !game2048.near2048Notified) { message=gameLine('game2048.near2048'); game2048.near2048Notified=true; }
    if (result.maxTile >= 2048) message=gameLine('general.win');
    if (!canMove2048(game2048.board)) { game2048.finished=true; message=gameLine('game2048.boardCrowded'); void finish2048(); }
    game2048.message=message;
    const previous=getGamesData().game2048Stats||{};
    if (!game2048.newBestNotified && game2048.score > (previous.bestScore||0)) { game2048.message=gameLine('game2048.highScore'); game2048.newBestNotified=true; }
    render2048();
  }
  function canMove2048(board) {
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      if (!board[r][c]) return true;
      if (r < 3 && board[r][c] === board[r+1][c]) return true;
      if (c < 3 && board[r][c] === board[r][c+1]) return true;
    }
    return false;
  }
  async function finish2048() {
    if (!game2048) return;
    const previous = getGamesData().game2048Stats || {};
    await saveGameData({ game2048Stats: { games: (previous.games||0)+1, bestScore: Math.max(previous.bestScore||0, game2048.score), bestTile: Math.max(previous.bestTile||0, game2048.bestTile) } });
  }
  function render2048() {
    if (!game2048) return;
    const board = game2048.board;
    setPage(`${backButton('2048')}
      <div class="game-screen-intro"><div><span class="eyebrow">NUMBER PUZZLE · SOLO MODE</span><h2>2048</h2><p>滑动相同数字，让它们合并成更大的数字，目标是拼出 2048。</p></div><span class="game-mode-tag">单人挑战</span></div>
      <div class="game-toolbar-row"><span>当前分数 <b>${game2048.score}</b></span><span>棋盘最高数字 <b>${game2048.bestTile}</b></span><button class="soft-button" type="button" data-2048-reset>重新开始</button></div>
      <div class="game2048-grid" role="grid" aria-label="2048 数字合并棋盘">${board.flat().map((value,index)=>`<div class="game2048-tile ${value ? `tile-${Math.min(value,2048)}` : 'tile-empty'}" role="gridcell" aria-label="第 ${Math.floor(index/4)+1} 行第 ${index%4+1} 列：${value || '空格'}">${value || ''}</div>`).join('')}</div>
      <p class="muted-note game-message">${escapeHTML(game2048.message || '')}</p>
      <p class="game-input-hint">电脑：按方向键或按住鼠标拖动棋盘。手机 / 平板：在棋盘上用手指向上下左右滑动。</p>`);
  }

  // Sliding number puzzle: the player and QI Sili alternate one legal move each.
  function createSlidingBoard(size) { return createSlidingPuzzle(size); }
  function startSliding(size=4) {
    size = [3,4,5].includes(Number(size)) ? Number(size) : 4;
    sliding = {
      size, board:createSlidingBoard(size), moves:0, myMoves:0, partnerMoves:0,
      startAt:Date.now(), finished:false, turn:'me', aiThinking:false,
      previousRowsComplete:0, previousBlankIndex:-1, message:gameLine('general.yourTurn')
    };
    sliding.previousRowsComplete = countSlidingCompletedRows();
    renderSliding();
  }
  function slidingCorrectCount() {
    return sliding.board.reduce((count,value,index) => count + (value === (index === sliding.board.length-1 ? 0 : index+1) ? 1 : 0),0);
  }
  function countSlidingCompletedRows() {
    if (!sliding) return 0;
    let rows = 0;
    for (let row = 0; row < sliding.size; row++) {
      const values = sliding.board.slice(row * sliding.size, (row + 1) * sliding.size);
      if (values.every((value, col) => { const index = row * sliding.size + col; return value === (index === sliding.size * sliding.size - 1 ? 0 : index + 1); })) rows++;
    }
    return rows;
  }
  async function finishSliding() {
    if (!sliding || sliding.finished) return;
    sliding.finished = true;
    sliding.turn = 'done';
    sliding.aiThinking = false;
    sliding.message = gameLine('numberPuzzle.solved');
    const elapsed = Date.now() - sliding.startAt;
    const previous = getGamesData().numberPuzzleStats || {};
    await saveGameData({ numberPuzzleStats:{ games:(previous.games||0)+1, bestMs:!previous.bestMs ? elapsed : Math.min(previous.bestMs,elapsed) } });
    renderSliding();
  }
  function updateSlidingMoveMessage() {
    const correct = slidingCorrectCount();
    const rowsComplete = countSlidingCompletedRows();
    let message = gameLine('numberPuzzle.move');
    if (rowsComplete > sliding.previousRowsComplete) message = gameLine('numberPuzzle.rowComplete');
    sliding.previousRowsComplete = rowsComplete;
    if (correct >= sliding.size * sliding.size - 4) message = gameLine('numberPuzzle.nearFinish');
    sliding.message = message;
    return correct === sliding.size * sliding.size;
  }
  async function moveSliding(index) {
    if (!sliding || sliding.finished || sliding.turn !== 'me' || sliding.aiThinking) return;
    const zero = sliding.board.indexOf(0), size = sliding.size;
    if (index === zero) return;
    if (Math.abs(Math.floor(index/size)-Math.floor(zero/size)) + Math.abs(index%size-zero%size) !== 1) {
      sliding.message = gameLine('numberPuzzle.mistake');
      renderSliding();
      return;
    }
    sliding.previousBlankIndex = zero;
    [sliding.board[index],sliding.board[zero]]=[sliding.board[zero],sliding.board[index]];
    sliding.moves++;
    sliding.myMoves++;
    if (updateSlidingMoveMessage()) { await finishSliding(); return; }
    sliding.turn = 'partner';
    sliding.aiThinking = true;
    renderSliding();
    const partnerTimer = setTimeout(() => { void partnerSlidingTurn(); }, 560);
    timers.push(partnerTimer);
  }
  async function partnerSlidingTurn() {
    if (!sliding || sliding.finished || sliding.turn !== 'partner') return;
    sliding.aiThinking = false;
    const zero = sliding.board.indexOf(0);
    const chosen = chooseSlidingPartnerMove(sliding.board, sliding.size, sliding.previousBlankIndex);
    if (chosen < 0) {
      sliding.turn = 'me';
      sliding.message = gameLine('numberPuzzle.move');
      renderSliding();
      return;
    }
    sliding.previousBlankIndex = zero;
    [sliding.board[chosen],sliding.board[zero]]=[sliding.board[zero],sliding.board[chosen]];
    sliding.moves++;
    sliding.partnerMoves++;
    if (updateSlidingMoveMessage()) { await finishSliding(); return; }
    sliding.turn = 'me';
    sliding.message = gameLine('general.yourTurn') || gameLine('numberPuzzle.move');
    renderSliding();
  }
  function renderSliding() {
    if (!sliding) return;
    const turnLabel = sliding.finished ? '已完成' : sliding.turn === 'partner' ? (sliding.aiThinking ? '齐司礼正在移动' : '齐司礼的回合') : '轮到你';
    setPage(`${backButton('数字华容道')}
      <div class="game-screen-intro"><div><span class="eyebrow">SLIDING NUMBER PUZZLE · TWO PLAYER TURNS</span><h2>数字华容道</h2><p>你和齐司礼轮流移动，每人每次只能挪动一块相邻数字。</p></div><span class="game-mode-tag">双人轮流</span></div>
      <div class="game-toolbar-row"><label class="game-level">规格 <select id="sliding-size" ${sliding.turn==='partner' || sliding.finished?'disabled':''}><option value="3" ${sliding.size===3?'selected':''}>3 × 3</option><option value="4" ${sliding.size===4?'selected':''}>4 × 4</option><option value="5" ${sliding.size===5?'selected':''}>5 × 5</option></select></label><span>总步数 <b>${sliding.moves}</b></span><span>用时 <b id="sliding-time">00:00</b></span><button class="soft-button" data-sliding-reset type="button">重开</button></div>
      <div class="sliding-turn-panel" role="status" aria-live="polite"><strong>${turnLabel}</strong><span class="sliding-turn-counts"><span>我 ${sliding.myMoves} 步</span><span>齐司礼 ${sliding.partnerMoves} 步</span></span></div>
      <div class="sliding-puzzle-grid size-${sliding.size} ${sliding.turn==='partner'?'is-partner-turn':''}" aria-label="数字华容道棋盘">${sliding.board.map((value,index)=>`<button type="button" class="sliding-puzzle-tile ${value?'':'is-empty'}" data-slide-cell="${index}" aria-label="${value ? `数字 ${value}` : '空格'}" ${sliding.finished || sliding.turn!=='me'?'disabled':''}>${value||''}</button>`).join('')}</div>
      <p class="muted-note game-message">${escapeHTML(sliding.message||'')}</p>
      <p class="game-input-hint">点击空格旁边的数字即可移动。你走一步，齐司礼也会走一步；先把数字排成从 1 到 ${sliding.size*sliding.size-1} 的顺序。</p>`);
    const time=$('#sliding-time');
    const update=()=>{if(time?.isConnected && !sliding.finished)time.textContent=formatTime(Date.now()-sliding.startAt);};
    update();
    if(!sliding.finished)timers.push(setInterval(update,1000));
  }

  // Mini Monopoly: 24 squares, simple rent and event rules, fixed short match.
  const MONOPOLY_TILES = [
    {name:'起点',type:'start'}, {name:'薄荷小路',type:'property',cost:90,rent:24}, {name:'机会',type:'chance'}, {name:'白露街',type:'property',cost:110,rent:30},
    {name:'税费',type:'tax'}, {name:'晚风巷',type:'property',cost:130,rent:36}, {name:'休息站',type:'rest'}, {name:'月桂路',type:'property',cost:150,rent:42},
    {name:'机会',type:'chance'}, {name:'星河街',type:'property',cost:170,rent:50}, {name:'奖励',type:'bonus'}, {name:'云杉路',type:'property',cost:190,rent:58},
    {name:'起点',type:'start'}, {name:'雾岛街',type:'property',cost:210,rent:64}, {name:'机会',type:'chance'}, {name:'青柠巷',type:'property',cost:230,rent:72},
    {name:'税费',type:'tax'}, {name:'栀子路',type:'property',cost:250,rent:80}, {name:'休息站',type:'rest'}, {name:'银杏街',type:'property',cost:270,rent:88},
    {name:'机会',type:'chance'}, {name:'雪松路',type:'property',cost:290,rent:96}, {name:'奖励',type:'bonus'}, {name:'日光大道',type:'property',cost:320,rent:110}
  ];
  const MONO_COORDS = [...Array.from({length:7},(_,c)=>[0,c]),...Array.from({length:5},(_,i)=>[i+1,6]),...Array.from({length:7},(_,i)=>[6,6-i]),...Array.from({length:5},(_,i)=>[5-i,0])];
  function startMonopoly() {
    monopoly={positions:[0,0],cash:[1000,1000],owners:{},player:0,round:1,maxRounds:10,pending:null,finished:false,message:gameLine('general.inviteStart'),lastDice:0};
    renderMonopoly();
  }
  function monopolyNetWorth(player) {
    return monopoly.cash[player] + Object.entries(monopoly.owners).filter(([,owner])=>owner===player).reduce((sum,[index])=>sum+(MONOPOLY_TILES[Number(index)].cost||0),0);
  }
  async function finishMonopoly() {
    if (!monopoly || monopoly.finished) return;
    monopoly.finished=true;
    const me=monopolyNetWorth(0), partner=monopolyNetWorth(1), result=me>partner?'wins':me<partner?'losses':'draws';
    const stats=getGamesData().monopolyStats||{};
    await saveGameData({monopolyStats:{...stats,[result]:(stats[result]||0)+1,games:(stats.games||0)+1}});
    monopoly.message=result==='wins'?gameLine('general.win'):result==='losses'?'齐司礼赢了这局，下次再把地盘夺回来。':'最后算下来，你们打成了平手。';
    renderMonopoly();
  }
  async function endMonopolyTurn() {
    if (!monopoly || monopoly.finished) return;
    const next=1-monopoly.player;
    if (next===0) { monopoly.round++; if (monopoly.round>monopoly.maxRounds) { await finishMonopoly(); return; } }
    monopoly.player=next; monopoly.pending=null; renderMonopoly();
    if (next===1) window.setTimeout(()=>{ if (!monopoly||monopoly.finished||monopoly.player!==1||monopoly.pending) return; rollMonopoly(true); },700);
  }
  async function resolveMonopolyLanding(player) {
    const tileIndex=monopoly.positions[player], tile=MONOPOLY_TILES[tileIndex], owner=monopoly.owners[tileIndex];
    if (tile.type==='start') { if (player!==0) monopoly.message='经过起点，收下奖励。'; else monopoly.message='经过起点，收下奖励。'; monopoly.cash[player]+=150; return endMonopolyTurn(); }
    if (tile.type==='property') {
      if (owner === undefined) {
        if (player===0) { monopoly.pending={player,tileIndex}; monopoly.message=`停在${tile.name}，售价 ${tile.cost}。`; renderMonopoly(); return; }
        if (monopoly.cash[player] > tile.cost + 180 && Math.random()>.25) { monopoly.owners[tileIndex]=player; monopoly.cash[player]-=tile.cost; monopoly.message=`齐司礼买下了${tile.name}。`; }
        else monopoly.message=`齐司礼经过${tile.name}，这次没有购买。`;
        renderMonopoly(); return endMonopolyTurn();
      }
      if (owner!==player) {
        const rent=tile.rent;
        monopoly.cash[player]-=rent; monopoly.cash[owner]+=rent;
        monopoly.message=player===0?gameLine('miniMonopoly.opponentProperty'):gameLine('miniMonopoly.rentReceived');
        if (monopoly.cash[player]<0) { const lowFundsText = player === 0 ? gameLine('miniMonopoly.lowFunds') : '齐司礼的资金已经不足。'; await finishMonopoly(); if (player === 0) monopoly.message = `${lowFundsText} ${monopoly.message}`; renderMonopoly(); return; }
        renderMonopoly(); return endMonopolyTurn();
      }
      monopoly.message=`这是你自己的${tile.name}，不用交租。`; renderMonopoly(); return endMonopolyTurn();
    }
    if (tile.type==='tax') { monopoly.cash[player]-=80; monopoly.message=monopoly.cash[player]<120?(player===0?gameLine('miniMonopoly.lowFunds'):'齐司礼的资金周转有些吃紧。'):'遇到税费，支付 80。'; }
    else if (tile.type==='bonus') { monopoly.cash[player]+=70; monopoly.message='收到一笔奖励，资金增加 70。'; }
    else if (tile.type==='chance') {
      const events=[{delta:120,label:'意外收到一笔小奖金。'},{delta:-90,label:'遇到临时支出，支付 90。'},{delta:60,label:'小小的好运，得到 60。'},{delta:-50,label:'发生一笔小开销，支付 50。'}];
      const chosen=events[Math.floor(Math.random()*events.length)]; monopoly.cash[player]+=chosen.delta; monopoly.message=`${gameLine('miniMonopoly.event')} ${chosen.label}`;
      if (monopoly.cash[player]<120) monopoly.message=player===0?gameLine('miniMonopoly.lowFunds'):'齐司礼的资金周转有些吃紧。';
    } else { monopoly.message='在休息站停一会儿，下一轮继续。'; }
    if (monopoly.cash[player]<0) { await finishMonopoly(); return; }
    renderMonopoly(); return endMonopolyTurn();
  }
  async function rollMonopoly(byAI=false) {
    if (!monopoly || monopoly.finished || monopoly.pending || (monopoly.player===1&&!byAI)) return;
    const player=monopoly.player, dice=1+Math.floor(Math.random()*6);
    monopoly.lastDice=dice;
    let next=monopoly.positions[player]+dice;
    if (next>=MONOPOLY_TILES.length) { next%=MONOPOLY_TILES.length; monopoly.cash[player]+=150; }
    monopoly.positions[player]=next;
    monopoly.message=byAI?`齐司礼掷出了 ${dice} 点。`:`${gameLine('miniMonopoly.roll')} 掷出了 ${dice} 点。`;
    renderMonopoly();
    await new Promise(resolve=>window.setTimeout(resolve,220));
    await resolveMonopolyLanding(player);
  }
  async function buyMonopolyProperty() {
    if (!monopoly?.pending || monopoly.pending.player!==0) return;
    const {tileIndex}=monopoly.pending, tile=MONOPOLY_TILES[tileIndex];
    if (monopoly.cash[0]<tile.cost) { monopoly.message=gameLine('miniMonopoly.lowFunds'); monopoly.pending=null; renderMonopoly(); await endMonopolyTurn(); return; }
    monopoly.cash[0]-=tile.cost; monopoly.owners[tileIndex]=0; monopoly.message=gameLine('miniMonopoly.buyProperty'); monopoly.pending=null; renderMonopoly(); await endMonopolyTurn();
  }
  async function skipMonopolyProperty() { if(!monopoly?.pending)return; monopoly.message='这块地先留给别人吧。'; monopoly.pending=null; renderMonopoly(); await endMonopolyTurn(); }
  function renderMonopoly() {
    if (!monopoly) return;
    const cells=MONOPOLY_TILES.map((tile,index)=>{
      const owner=monopoly.owners[index]; const players=[0,1].filter(player=>monopoly.positions[player]===index).map(player=>player===0?'我':'齐').join(' ');
      return `<div class="monopoly-cell ${tile.type==='property'?'is-property':`is-${tile.type}`} ${owner===0?'owned-me':owner===1?'owned-partner':''}"><strong>${escapeHTML(tile.name)}</strong><small>${tile.cost?`¥${tile.cost} / 租 ${tile.rent}`:tile.type==='chance'?'机会事件':tile.type==='tax'?'支付费用':tile.type==='bonus'?'奖励':''}</small><span>${players}</span></div>`;
    }).join('');
    const waiting=monopoly.pending?`<div class="monopoly-choice"><p>要购买「${escapeHTML(MONOPOLY_TILES[monopoly.pending.tileIndex].name)}」吗？</p><button class="primary-button" type="button" data-monopoly-buy>购买</button><button class="soft-button" type="button" data-monopoly-skip>跳过</button></div>`:'';
    setPage(`${backButton('迷你大富翁')}<div class="monopoly-score-row"><span>你：¥${monopoly.cash[0]}</span><span>齐司礼：¥${monopoly.cash[1]}</span><span>第 ${Math.min(monopoly.round,monopoly.maxRounds)} / ${monopoly.maxRounds} 轮</span></div><div class="monopoly-board"><div class="monopoly-center"><strong>小小地产游戏</strong><span>${monopoly.player===0?'轮到你掷骰子':'齐司礼回合'}</span><small>${monopoly.lastDice?`上次骰子：${monopoly.lastDice} 点`: '从起点出发吧'}</small></div>${cells}</div><p class="muted-note game-message">${escapeHTML(monopoly.message||'')}</p>${waiting}${monopoly.finished?`<button class="primary-button" type="button" data-monopoly-restart>再来一局</button>`:`<button class="primary-button monopoly-roll-button" type="button" data-monopoly-roll ${monopoly.player!==0||monopoly.pending?'disabled':''}>${monopoly.player===0?'掷骰子':'等待齐司礼'}</button>`}<p class="muted-note">简化规则：经过起点获得奖励，购买地产后收租；10 轮后按现金与地产价值结算。</p>`);
    // Build the board grid as a compact ring; map fixed positions after render.
    const board=$('.monopoly-board',root); const center=$('.monopoly-center',board); const nodes=[...board.querySelectorAll('.monopoly-cell')];
    if (nodes.length===24) {
      const positions=[...Array.from({length:7},(_,c)=>[1,c]),...Array.from({length:5},(_,i)=>[i+2,7]),...Array.from({length:7},(_,i)=>[7,7-i]),...Array.from({length:5},(_,i)=>[6-i,1])];
      board.style.gridTemplateColumns='repeat(8,minmax(0,1fr))'; board.style.gridTemplateRows='repeat(8,minmax(58px,auto))';
      center.style.gridArea='2 / 2 / 7 / 8';
      nodes.forEach((node,index)=>{const [r,c]=positions[index];node.style.gridRow=String(r);node.style.gridColumn=String(c);});
    }
  }

  function newChess() { chess={board:cloneBoard(INITIAL_CHESS),selected:null,legal:[],turn:'r',finished:false,history:[]};renderChess(); }
  function renderChess(message='红方先行，请选择棋子。') {
    if(!chess)return;
    const selected=chess.selected;
    setPage(`${backButton('中国象棋')}<div class="game-toolbar-row"><span class="chess-turn">${chess.finished?'本局结束':chess.turn==='r'?'轮到你（红方）':'齐司礼思考中（黑方）'}</span><button class="soft-button" data-chess-undo ${chess.history.length===0?'disabled':''}>悔棋</button><button class="soft-button" data-chess-reset>重新开局</button></div>
      <div class="chess-board-wrap"><div class="chess-board" role="grid" aria-label="中国象棋棋盘">${chess.board.flatMap((row,r)=>row.map((piece,c)=>{const chosen=selected?.[0]===r&&selected?.[1]===c,legal=chess.legal.some(([nr,nc])=>nr===r&&nc===c);return `<button type="button" class="chess-square ${chosen?'is-selected':''} ${legal?'is-legal':''}" data-chess-square="${r},${c}" aria-label="${piece?PIECE_TEXT[piece]: '空位'} 第${r+1}行第${c+1}列">${piece?`<span class="chess-piece ${colorOf(piece)==='r'?'red':'black'}">${PIECE_TEXT[piece]}</span>`:''}</button>`;})).join('')}</div><div class="chess-river"><span>楚 河</span><span>汉 界</span></div></div>
      <p class="muted-note game-message">${escapeHTML(chess.message||message)}</p><p class="muted-note chess-rule-note">红方为你，黑方为齐司礼。棋子移动按中国象棋规则判定；被将军时只允许能够解除将军的走法。</p>`);
  }
  async function doChessMove(from,to,byAI=false) {
    const moving=chess.board[from[0]][from[1]],captured=chess.board[to[0]][to[1]];
    chess.history.push({board:cloneBoard(chess.board),turn:chess.turn});
    const next=cloneBoard(chess.board);next[to[0]][to[1]]=moving;next[from[0]][from[1]]=null;chess.board=next;
    if(!findKing(chess.board,'r')||!findKing(chess.board,'b')) { chess.finished=true;chess.message=!findKing(chess.board,'r')?'你被将死了，这局齐司礼获胜。':'齐司礼的将被吃掉了，你赢了！';await recordChessResult(!findKing(chess.board,'b')?'wins':'losses');renderChess();return; }
    const nextColor=byAI?'r':'b';
    const replyMoves=getAllChessLegalMoves(chess.board,nextColor);
    if(!replyMoves.length) {chess.finished=true;chess.message=nextColor==='b'?'齐司礼无棋可走，你赢了！':'你无棋可走，本局齐司礼获胜。';await recordChessResult(nextColor==='b'?'wins':'losses');renderChess();return;}
    const check=isChessKingInCheck(chess.board,nextColor);
    chess.turn=nextColor;chess.selected=null;chess.legal=[];
    chess.message=captured?`吃掉了${captured[0]==='b'?'黑方':'红方'}${PIECE_TEXT[captured]}。`:check?(nextColor==='b'?'将军！齐司礼必须应将。':'你被将军了，请先解将。'):'棋局继续。';
    renderChess();
    if(chess.turn==='b'&&!chess.finished) setTimeout(()=>{if(!chess||chess.finished||chess.turn!=='b')return;const move=chooseChessAIMove(chess.board);if(move)doChessMove(move.from,move.to,true);},520);
  }
  async function recordChessResult(result) {
    const stats=getGamesData().chessStats||{};
    await saveGameData({chessStats:{...stats,[result]:(stats[result]||0)+1,games:(stats.games||0)+1}});
  }
  function clickChess(r,c) {
    if(!chess||chess.finished||chess.turn!=='r')return;
    const piece=chess.board[r][c];
    if(chess.selected&&chess.legal.some(([nr,nc])=>nr===r&&nc===c)){void doChessMove(chess.selected,[r,c],false);return;}
    if(piece&&colorOf(piece)==='r'){chess.selected=[r,c];chess.legal=getChessLegalMoves(chess.board,r,c);renderChess();return;}
    chess.selected=null;chess.legal=[];renderChess('请选择自己的红方棋子。');
  }
  function undoChess() {
    if(!chess?.history.length||chess.finished)return;
    const snapshot=chess.history.pop();chess.board=cloneBoard(snapshot.board);chess.turn=snapshot.turn;
    if(chess.turn==='b'&&chess.history.length){const previous=chess.history.pop();chess.board=cloneBoard(previous.board);chess.turn=previous.turn;}
    chess.selected=null;chess.legal=[];chess.message='已悔棋。';renderChess();
  }

  root.addEventListener('click',event=>{
    const gameButton=event.target.closest('[data-game]');
    if(gameButton){const game=gameButton.dataset.game;if(game==='memory')startMemory();if(game==='sudoku')startSudoku();if(game==='chess')newChess();if(game==='2048')start2048();if(game==='sliding')startSliding(4);if(game==='monopoly')startMonopoly();return;}
    if(event.target.closest('[data-game-home]')){memory=sudoku=chess=game2048=sliding=monopoly=null;renderHome();return;}
    if(event.target.closest('[data-2048-reset]')){start2048();return;}
    if(event.target.closest('[data-sliding-reset]')){startSliding(Number($('#sliding-size')?.value)||4);return;}
    const slideCell=event.target.closest('[data-slide-cell]');if(slideCell){void moveSliding(Number(slideCell.dataset.slideCell));return;}
    if(event.target.closest('[data-monopoly-roll]')){void rollMonopoly(false);return;}
    if(event.target.closest('[data-monopoly-buy]')){void buyMonopolyProperty();return;}
    if(event.target.closest('[data-monopoly-skip]')){void skipMonopolyProperty();return;}
    if(event.target.closest('[data-monopoly-restart]')){startMonopoly();return;}
    if(event.target.closest('[data-memory-restart]')){startMemory();return;}
    const memoryCard=event.target.closest('[data-memory-card]');if(memoryCard){revealMemory(Number(memoryCard.dataset.memoryCard));return;}
    if(event.target.closest('[data-sudoku-new]')){startSudoku($('#sudoku-level')?.value||'normal');return;}
    if(event.target.closest('[data-sudoku-hint]')){if(sudoku?.selected){const [r,c]=sudoku.selected;sudoku.board[r][c]=sudoku.solution[r][c];void completeSudokuIfSolved().then(()=>renderSudoku());}else toast('请先选择一个空格。');return;}
    const cell=event.target.closest('[data-sudoku-cell]');if(cell){sudoku.selected=cell.dataset.sudokuCell.split(',').map(Number);renderSudoku();return;}
    const num=event.target.closest('[data-sudoku-number]');if(num){void setSudokuValue(Number(num.dataset.sudokuNumber));return;}
    const square=event.target.closest('[data-chess-square]');if(square){clickChess(...square.dataset.chessSquare.split(',').map(Number));return;}
    if(event.target.closest('[data-chess-reset]')){newChess();return;}
    if(event.target.closest('[data-chess-undo]')){undoChess();return;}
  });
  root.addEventListener('change',event=>{if(event.target.id==='sudoku-level')startSudoku(event.target.value);if(event.target.id==='sliding-size')startSliding(Number(event.target.value));});
  document.addEventListener('keydown', event => {
    const screen = root.closest('[data-screen]');
    if (!game2048 || game2048.finished || !screen?.classList.contains('is-active')) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
    const directions={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down'};
    if(directions[event.key]){event.preventDefault();move2048(directions[event.key]);}
  });
  let boardPointerStart = null;
  root.addEventListener('pointerdown', event => {
    const grid = event.target.closest('.game2048-grid');
    if (!grid || !game2048 || game2048.finished || (event.pointerType === 'mouse' && event.button !== 0)) return;
    boardPointerStart = { x:event.clientX, y:event.clientY, pointerId:event.pointerId, grid };
    try { grid.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional. */ }
  });
  root.addEventListener('pointerup', event => {
    if (!boardPointerStart || event.pointerId !== boardPointerStart.pointerId) return;
    const {x,y} = boardPointerStart;
    boardPointerStart = null;
    const dx = event.clientX - x, dy = event.clientY - y;
    if (Math.max(Math.abs(dx),Math.abs(dy)) < 22) return;
    move2048(Math.abs(dx)>Math.abs(dy) ? (dx>0?'right':'left') : (dy>0?'down':'up'));
  });
  root.addEventListener('pointercancel', () => { boardPointerStart = null; });
  renderHome();
}
