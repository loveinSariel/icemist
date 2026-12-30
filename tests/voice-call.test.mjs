import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chat = fs.readFileSync(path.join(root, 'js/modules/chat.js'), 'utf8');
const config = fs.readFileSync(path.join(root, 'js/config.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
test('bidirectional simulated call controls and distinct outcomes are wired', () => {
  for (const token of ['startOutgoingCall()', 'showIncomingCall()', 'answerCall()', 'rejectCall(false)', "appendCallRecord('no_answer'", "appendCallRecord('connected'"]) assert.ok(chat.includes(token), token);
  assert.match(chat, /outgoingCallAnswerProbability/);
  assert.match(chat, /正在呼叫齐司礼/);
  assert.doesNotMatch(chat, /data-call-partner-answer|data-call-partner-reject/);
  for (const status of ['connected', 'partner_rejected', 'no_answer', 'user_rejected']) assert.ok(chat.includes(status), status);
  assert.match(html, /id="voice-call-actions"/);
  assert.match(html, /id="voice-call-state"/);
});
test('incoming calls are opt-in and frequency is configurable in minutes', () => {
  assert.match(config, /incomingCallEnabled: false/);
  assert.match(config, /incomingCallIntervalMinutes: 360/);
  assert.match(chat, /data-chat-setting="incomingCallEnabled"/);
  assert.match(chat, /data-setting-number="incomingCallIntervalMinutes"/);
});
test('call history is stored as separate system entries, not ordinary chat bubbles', () => {
  assert.match(chat, /message\.callRecord/);
  assert.match(chat, /draft\.data\.callRecords\.push\(record\)/);
  assert.match(chat, /class="chat-call-record"/);
});
test('ring timeouts clean up the call UI and timer state before writing no-answer history', () => {
  assert.match(chat, /const CALL_RING_TIMEOUT_MS = 30_000/);
  assert.equal((chat.match(/}, CALL_RING_TIMEOUT_MS\);/g) || []).length, 1);
  assert.match(chat, /outgoingCallRingTimeoutSeconds/);
  assert.match(chat, /voiceCallDecisionTimer/);
  assert.match(chat, /clearCallTimers\(\);\s*activeCall = null; voiceCallStartedAt = 0; voiceCallMinimized = false;/);
  assert.match(chat, /未接听，等待超时/);
  assert.match(chat, /呼叫超时，未接通/);
});
test('simulated calls do not request microphone or access real telephony APIs', () => {
  assert.doesNotMatch(chat, /getUserMedia|mediaDevices|RTCPeerConnection|tel:/i);
});
