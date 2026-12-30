import assert from 'node:assert/strict';
import { state } from '../js/core/state.js';
import {
  parseBatchQuestions,
  drawUniformMainCard,
  createAnswer,
  questionnaireMarkup
} from '../js/modules/chat.js';

// Questionnaire syntax: single choice, multi-choice, and text-card questions.
const questions = parseBatchQuestions(`【齐司礼，你在吗？】
在
不在

【今天想做什么？（多选·最多2）】
看电影
散步
吃饭

【还有什么想对我说？】
-`, 3);
assert.equal(questions.length, 3);
assert.equal(questions[0].type, 'single');
assert.deepEqual(questions[0].options.map(option => option.label), ['在', '不在']);
assert.equal(questions[1].type, 'multiple');
assert.equal(questions[1].maxPick, 2);
assert.equal(questions[2].type, 'text');
assert.equal(questions[2].options.length, 0);

// Legacy custom reply suffixes are not appended to option answers.
const legacySyntax = parseBatchQuestions('【是否同意？】\n同意~那就同意吧\n不同意~不行', 3);
assert.deepEqual(legacySyntax[0].options.map(option => option.label), ['同意', '不同意']);
const selected = createAnswer(legacySyntax[0]);
assert.equal(selected.answerText, '', 'choice replies do not gain generated sentence text');
assert.equal(selected.pickedOptionIds.length, 1);
assert.ok(legacySyntax[0].options.some(option => option.label === selected.pickedLabels[0]));

// Main Card text questions draw uniformly from all available cards, ignoring group weights.
await state.update(draft => {
  draft.libraries.replies = [
    { id: 'card-a', text: '甲字卡', group: 'A', enabled: true, blocked: false },
    { id: 'card-b', text: '乙字卡', group: 'B', enabled: true, blocked: false },
    { id: 'card-hidden', text: '屏蔽字卡', group: 'A', enabled: true, blocked: true },
    { id: 'card-disabled', text: '关闭字卡', group: 'A', enabled: false, blocked: false }
  ];
  draft.weights.replies = {
    A: { weight: 0, disabled: true },
    B: { weight: 100, disabled: false }
  };
}, { persist: false });
assert.equal(drawUniformMainCard(() => 0).id, 'card-a', 'uniform draw can select a card in a weight-disabled group');
assert.equal(drawUniformMainCard(() => 0.99).id, 'card-b');
const textQuestion = { type: 'text' };
assert.ok(['甲字卡', '乙字卡'].includes(createAnswer(textQuestion).answerText));
// Repeated text questions may legitimately draw the same card; no no-repeat pool is kept.
const repeatedAnswer = createAnswer(textQuestion).answerText;
assert.ok(['甲字卡', '乙字卡'].includes(repeatedAnswer), 'repeated draws remain inside the available unblocked card pool');

// The result is rendered inside the original question bubble and only marks the selected option.
const markup = questionnaireMarkup({
  status: 'done',
  questions: [{
    id: 'q1', question: '齐司礼，你在吗？', type: 'single', answered: true,
    options: [{ id: 'yes', label: '在' }, { id: 'no', label: '不在' }],
    pickedOptionIds: ['no'], pickedLabels: ['不在']
  }]
});
assert.match(markup, /class="questionnaire-option is-selected"/);
assert.match(markup, /●<\/span><span>不在/);
assert.match(markup, /○<\/span><span>在/);
assert.match(markup, /已完成/);
assert.doesNotMatch(markup, /那就不在吧|选「不在」/);

// Text responses remain the exact source-card wording in a plain text-answer area.
const textMarkup = questionnaireMarkup({ status: 'done', questions: [{
  question: '你想对我说什么？', type: 'text', answered: true,
  answerText: '原样显示的字卡内容。'
}] });
assert.match(textMarkup, /原样显示的字卡内容。/);
assert.doesNotMatch(textMarkup, /原样显示的字卡内容。[^<]*(?:吧|哦)/);
console.log('Alpha 10 questionnaire tests passed: structured in-bubble answers, no appended wording, uniform Main Card sampling, text-card repeats, and legacy option suffix handling.');
