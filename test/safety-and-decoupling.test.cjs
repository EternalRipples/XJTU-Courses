'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

function loadConfig() {
  const ctx = vm.createContext({ window: {}, console, setTimeout, clearTimeout });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/config.js'), 'utf8'), ctx);
  return ctx.NX;
}

test('Architecture decoupling: core UI files (src/* and content.js) contain ZERO XJTU API paths or raw XJTU fields', () => {
  const coreFiles = [
    ...fs.readdirSync(path.join(ROOT, 'src')).filter(f => f.endsWith('.js')).map(f => path.join('src', f)),
    'content.js',
  ];
  const forbiddenPatterns = [
    /\/xsxkapp\//,
    /xkfw\.xjtu\.edu\.cn/,
    /webvpn\.xjtu\.edu\.cn/,
    /\bteachingTimeList\b/,
    /\bteachingPlace\b/,
    /\bnumberOfFirstVolunteer\b/,
    /\bcapacitySuffix\b/,
    /\brecommendedCourse\.do\b/,
    /\bprogramCourse\.do\b/,
    /\bpublicCourse\.do\b/,
    /\bdeleteVolunteer\.do\b/,
  ];

  for (const rel of coreFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const re of forbiddenPatterns) {
      assert.equal(re.test(src), false, `${rel} must not contain school-specific pattern ${re}`);
    }
  }
});

test('Safety policy: no background auto-polling or auto-grab/auto-select exists anywhere in extension code', () => {
  const prodFiles = [
    ...fs.readdirSync(path.join(ROOT, 'src')).filter(f => f.endsWith('.js')).map(f => path.join('src', f)),
    ...fs.readdirSync(path.join(ROOT, 'adapters/xjtu')).filter(f => f.endsWith('.js')).map(f => path.join('adapters/xjtu', f)),
    'content.js',
    'popup.js',
    'background.js',
    'options.js',
  ];
  for (const rel of prodFiles) {
    const norm = rel.replace(/\\/g, '/');
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/\bwatchAutoSelect\b|\bstartWatch\b|\bautoSelectCourse\b/.test(src), false, `${norm} must not contain auto-select/watch logic`);
    assert.equal(/\bsetInterval\b/.test(src), false, `${norm} must not use setInterval background polling`);
  }
});

test('Rate limiter enforces minimum interval, exponential backoff on idempotent 429/503, never retries writes, and trips circuit on 302', async () => {
  const NX = loadConfig();
  const limiter = NX.createRateLimiter({
    minIntervalMs: 100,
    maxRetries: 2,
    baseBackoffMs: 120,
    circuitThreshold: 2,
    circuitCooldownMs: 5000,
  });

  // 1. Sequential spacing >= 100ms
  const times = [];
  await Promise.all([
    limiter.schedule(async () => { times.push(Date.now()); return 1; }),
    limiter.schedule(async () => { times.push(Date.now()); return 2; }),
  ]);
  assert.ok(times[1] - times[0] >= 85, `Expected sequential gap >= 85ms, got ${times[1] - times[0]}ms`);

  // 2. Idempotent read retries HTTP 429 and succeeds on 2nd attempt
  let readCalls = 0;
  const val = await limiter.schedule(async () => {
    readCalls++;
    if (readCalls === 1) { const e = new Error('rate limited'); e.status = 429; throw e; }
    return 'ok';
  }, { idempotent: true });
  assert.equal(val, 'ok');
  assert.equal(readCalls, 2);

  // 3. Non-idempotent write NEVER retries even on HTTP 503
  let writeCalls = 0;
  await assert.rejects(() => limiter.schedule(async () => {
    writeCalls++;
    const e = new Error('gateway err'); e.status = 503; throw e;
  }, { idempotent: false }), /gateway err/);
  assert.equal(writeCalls, 1);

  // 4. SESSION_EXPIRED trips circuit breaker immediately and blocks subsequent calls
  await assert.rejects(() => limiter.schedule(async () => {
    const e = new Error('expired'); e.code = 'SESSION_EXPIRED'; throw e;
  }), /expired/);
  await assert.rejects(() => limiter.schedule(async () => 'should-not-run'), /保护冷却/);
});
