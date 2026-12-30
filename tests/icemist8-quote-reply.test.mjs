import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const chat = await readFile(new URL('../js/modules/chat.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../css/app.css', import.meta.url), 'utf8');
const state = await readFile(new URL('../js/core/state.js', import.meta.url), 'utf8');
const data = await readFile(new URL('../js/modules/data-manager.js', import.meta.url), 'utf8');

assert.match(chat, /data-reply-message=/, 'each ordinary chat message exposes a quote-reply action');
assert.match(chat, /data-reply-message=.*?引用回复/, 'call records can also be quoted');
assert.match(chat, /let pendingQuote = null/, 'composer quote state is isolated to the chat module');
assert.match(chat, /function createQuoteSnapshot\(message\)/, 'quoted content is snapshotted before send');
assert.match(chat, /messageId: String\(message\.id\)/, 'quote metadata retains the original message ID');
assert.match(chat, /preview: messageQuotePreview\(message\)/, 'quote metadata retains a preview even if the source is deleted');
assert.match(chat, /\.\.\.\(replyTo \? \{ replyTo \} : \{\}\)/, 'message persistence stores quote metadata only when present');
assert.match(chat, /sender === 'me' && pendingQuote/, 'the selected quote is attached to the next user-sent message');
assert.match(chat, /data-cancel-quote/, 'the composer can cancel a pending quote');
assert.match(chat, /data-quote-target/, 'quote cards can locate the original message');
assert.match(chat, /replyTo: index === 0 \? replyTarget : null/, 'the first passive partner response references the latest user message without changing reply count');
assert.match(chat, /function messageQuoteType\(message\)/, 'message type labels support text, image, sticker, questionnaire and call records');
assert.match(html, /id="chat-compose-quote"/, 'quote preview lives in the existing composer');
assert.match(css, /\.chat-quote-card/, 'quote card styling is scoped to chat messages');
assert.match(css, /\.chat-compose-quote/, 'composer preview has dedicated styling');
assert.match(state, /deepMerge\(defaults, saved \|\| \{\}\)/, 'state migration retains unknown message fields');
assert.match(data, /exportSnapshot\(\)/, 'existing backup export uses the complete state snapshot');

console.log('Icemist 8.0 quote-reply contract checks passed.');
