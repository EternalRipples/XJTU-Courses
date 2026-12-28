'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadAi() {
  const ctx = vm.createContext({ window: {}, URL, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/ai.js'), 'utf8'), ctx);
  return ctx.NX;
}

test('resolveAiEndpoint handles auto and exact modes across all 3 protocols', () => {
  const NX = loadAi();
  assert.equal(NX.resolveAiEndpoint('https://api.openai.com', 'chat_completions', 'auto'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(NX.resolveAiEndpoint('https://api.deepseek.com/v1/', 'chat_completions', 'auto'), 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(NX.resolveAiEndpoint('https://api.openai.com/v1', 'responses', 'auto'), 'https://api.openai.com/v1/responses');
  assert.equal(NX.resolveAiEndpoint('https://api.anthropic.com', 'anthropic_messages', 'auto'), 'https://api.anthropic.com/v1/messages');

  const custom = 'https://gateway.example.edu.cn/custom/chat?api-version=2025-01';
  assert.equal(NX.resolveAiEndpoint(custom, 'chat_completions', 'exact'), custom);
});

test('buildAiRequest and extractAiText support Chat Completions, Responses, and Anthropic Messages', () => {
  const NX = loadAi();
  const r1 = NX.buildAiRequest({ api: 'https://api.openai.com', format: 'chat_completions', urlMode: 'auto', model: 'gpt-4o-mini', token: 'k1', systemPrompt: 'S', userPrompt: 'U' });
  assert.equal(r1.init.headers.Authorization, 'Bearer k1');
  assert.equal(JSON.parse(r1.init.body).messages.length, 2);

  const r2 = NX.buildAiRequest({ api: 'https://api.openai.com/v1', format: 'responses', urlMode: 'auto', model: 'gpt-5-mini', token: 'k2', systemPrompt: 'S', userPrompt: 'U' });
  assert.equal(JSON.parse(r2.init.body).instructions, 'S');
  assert.equal(JSON.parse(r2.init.body).input, 'U');

  const r3 = NX.buildAiRequest({ api: 'https://api.anthropic.com', format: 'anthropic_messages', urlMode: 'auto', model: 'claude-sonnet-4-5', token: 'k3', systemPrompt: 'S', userPrompt: 'U' });
  assert.equal(r3.init.headers['x-api-key'], 'k3');
  assert.equal(r3.init.headers['anthropic-dangerous-direct-browser-access'], 'true');

  assert.equal(NX.extractAiText({ choices: [{ message: { content: '{"a":1}' } }] }, 'chat_completions'), '{"a":1}');
  assert.equal(NX.extractAiText({ output_text: '{"a":2}' }, 'responses'), '{"a":2}');
  assert.equal(NX.extractAiText({ content: [{ type: 'text', text: '{"a":3}' }] }, 'anthropic_messages'), '{"a":3}');
  assert.equal(JSON.stringify(NX.parseAiJson('结果如下：\n```json\n{"courses":[{"id":"1"}]}\n```')), JSON.stringify({ courses: [{ id: '1' }] }));
});
