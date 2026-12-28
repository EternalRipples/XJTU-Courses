'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

function loadStack(extraGlobals = {}) {
  const localMem = {};
  const ctx = vm.createContext({
    window: { confirm: () => true },
    localStorage: {
      getItem: k => (k in localMem ? localMem[k] : null),
      setItem: (k, v) => { localMem[k] = String(v); },
      removeItem: k => { delete localMem[k]; },
    },
    URL,
    URLSearchParams,
    AbortController,
    console,
    setTimeout,
    clearTimeout,
    ...extraGlobals,
  });
  for (const rel of [
    'src/config.js',
    'src/diagnostics.js',
    'adapters/xjtu/constants.js',
    'adapters/xjtu/parser.js',
    'adapters/xjtu/client.js',
    'adapters/xjtu/index.js',
    'src/probability.js',
    'src/state.js',
    'src/export.js',
    'src/ai.js',
    'src/update.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx);
  }
  return { NX: ctx.NX, localMem, ctx };
}

test('Firefox Promise-only browser.* API compatibility for NX.store and popup.js (strict arity check)', async () => {
  const storeMem = {};
  const firefoxBrowser = {
    storage: {
      local: {
        get(...args) {
          if (args.length > 1) throw new TypeError('Expected at most 1 arguments');
          const key = args[0];
          return Promise.resolve({ [key]: storeMem[key] });
        },
        set(...args) {
          if (args.length > 1) throw new TypeError('Expected at most 1 arguments');
          Object.assign(storeMem, args[0]);
          return Promise.resolve();
        },
        remove(...args) {
          if (args.length > 1) throw new TypeError('Expected at most 1 arguments');
          delete storeMem[args[0]];
          return Promise.resolve();
        },
      },
    },
    tabs: {
      query(...args) {
        if (args.length > 1) throw new TypeError('Expected at most 1 arguments');
        return Promise.resolve([{ id: 42, url: 'https://xkfw.xjtu.edu.cn/xsxkapp/sys/xsxkapp/*default/index.do' }]);
      },
      sendMessage(...args) {
        if (args.length > 2) throw new TypeError('Expected at most 2 arguments');
        return Promise.resolve({ ok: true });
      },
      create(...args) {
        if (args.length > 1) throw new TypeError('Expected at most 1 arguments');
        return Promise.resolve({});
      },
    },
    runtime: {
      getManifest: () => ({ version: '1.1.0' }),
      sendMessage(...args) {
        if (args.length > 1) throw new TypeError('Expected at most 1 arguments');
        return Promise.resolve({ ok: true });
      },
    },
  };

  // 1. NX.store works cleanly under strict Firefox Promise-only browser.storage.local
  const { NX } = loadStack({ browser: firefoxBrowser });
  await NX.store.set('testKey', { hello: 'firefox' });
  assert.deepEqual(JSON.parse(JSON.stringify(await NX.store.get('testKey'))), { hello: 'firefox' });
  await NX.store.remove('testKey');
  assert.equal(await NX.store.get('testKey'), undefined);

  // 2. popup.js works cleanly under strict Firefox Promise-only browser.tabs.* & tightens WebVPN detection
  const popupCtx = vm.createContext({ browser: firefoxBrowser, module: { exports: {} }, exports: {} });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'popup.js'), 'utf8'), popupCtx);
  const popup = popupCtx.module.exports;
  const tab = await popup.queryActiveTab();
  assert.equal(tab.id, 42);
  const resp = await popup.sendTabMessage(42, { action: 'xjtucourses-toggle' });
  assert.equal(resp.ok, true);

  assert.equal(popup.detectPopupTabStatus('https://xkfw.xjtu.edu.cn/xsxkapp/index.do').cls, 'ok');
  assert.equal(popup.detectPopupTabStatus('https://webvpn.xjtu.edu.cn/https/77726476706e69737468656265737421e8fc4f8b223b2653770bc7b88b5c2d32/xsxkapp/index.do').cls, 'ok');
  assert.equal(popup.detectPopupTabStatus('https://webvpn.xjtu.edu.cn/https/77726476706e69737468656265737421e8fc4f8b223b2653770bc7b88b5c2d32/library/home').cls, 'warn');
  assert.equal(popup.detectPopupTabStatus('https://example.com').cls, 'err');
});

test('MV3 background.js AI proxy enforces per-origin permissions, proxies granted origins, and blocks unsafe http origins', async () => {
  const grantedOrigins = new Set(['https://relay.example.com/*']);
  const fetchCalls = [];
  const bgCtx = vm.createContext({
    browser: {
      permissions: {
        contains: async ({ origins }) => origins.every(o => grantedOrigins.has(o)),
      },
      runtime: {
        onMessage: { addListener: () => {} },
        getURL: p => 'chrome-extension://id/' + p,
      },
      tabs: { create: async () => ({}) },
    },
    fetch: async (url, init) => {
      fetchCalls.push({ url, init });
      return { status: 200, statusText: 'OK', text: async () => JSON.stringify({ choices: [{ message: { content: '{"ok":1}' } }] }) };
    },
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    module: { exports: {} },
    exports: {},
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), bgCtx);
  const bg = bgCtx.module.exports;

  // 1. Plain remote http:// rejected; localhost/127.0.0.1 & IPv6 permitted with :port stripped (valid Match Pattern, single brackets!)
  assert.equal(bg._toOriginPattern('http://evil.example.com/v1'), null);
  assert.equal(bg._toOriginPattern('http://127.0.0.1:11434/v1/chat/completions'), 'http://127.0.0.1/*');
  assert.equal(bg._toOriginPattern('http://localhost:11434/v1'), 'http://localhost/*');
  assert.equal(bg._toOriginPattern('https://relay.example.com:8443/v1'), 'https://relay.example.com/*');
  assert.equal(bg._toOriginPattern('https://[2001:db8::1]:8443/v1'), 'https://[2001:db8::1]/*');

  // 2. Ungranted HTTPS origin returns needsPermission without issuing fetch
  const denied = await bg._dispatchMessage({ action: 'xjtucourses-ai-proxy', url: 'https://ungranted.example.com/v1/chat/completions' });
  assert.equal(denied.ok, false);
  assert.equal(denied.needsPermission, true);
  assert.equal(fetchCalls.length, 0);

  // 3. Granted HTTPS origin proxies request cleanly
  const ok = await bg._dispatchMessage({
    action: 'xjtucourses-ai-proxy',
    url: 'https://relay.example.com/v1/chat/completions',
    init: { method: 'POST', headers: { Authorization: 'Bearer test' }, body: '{}' },
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.status, 200);
  assert.equal(fetchCalls.length, 1);
});

test('dropCourse propagates studentstatus.do code=-1 rejection; selectCourse rejects full slots & flags uncertain poll errors', async () => {
  let mode = 'drop_reject';
  const mockFetch = async url => {
    const s = String(url);
    if (s.includes('deleteVolunteer.do')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: '1', msg: '已受理退选' }) };
    }
    if (s.includes('studentstatus.do')) {
      if (mode === 'drop_reject') {
        return { ok: true, status: 200, text: async () => JSON.stringify({ code: '-1', msg: '必修课禁止退选' }) };
      }
      if (mode === 'poll_throw') {
        throw new Error('network reset');
      }
    }
    if (s.includes('elective/course/volunteer.do')) {
      if (mode === 'all_used') {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            code: '1',
            dataList: [
              { grade: '1', name: '第一志愿', isUse: '1' },
              { grade: '2', name: '第二志愿', isUse: '1' },
              { grade: '3', name: '第三志愿', isUse: '1' },
              { grade: '4', name: '第四志愿', isUse: '1' },
              { grade: '5', name: '第五志愿', isUse: '1' },
            ],
          }),
        };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: '1', dataList: [{ grade: '1', name: '第一志愿', isUse: null }] }) };
    }
    if (s.includes('elective/volunteer.do')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: '1', msg: '已受理选课' }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ code: '1', dataList: [] }) };
  };

  const { NX } = loadStack({ fetch: mockFetch });
  NX.state.BASE = 'https://xkfw.xjtu.edu.cn';
  NX.state.token = 'tok';
  NX.state.studentCode = '2264110001';
  NX.state.batchCode = 'B1';
  NX.state.isPreselectPhase = true;
  NX._xjtu.limiter = NX.createRateLimiter({ minIntervalMs: 10, maxRetries: 0 });

  const course = { id: 'TC1', courseCode: 'C1', name: '高数', category: 'TJKC', campusId: '1' };

  // 1. dropCourse MUST return ok: false when studentstatus.do rejects with code='-1'
  mode = 'drop_reject';
  const dropRes = await NX.adapter.dropCourse(course);
  assert.equal(dropRes.ok, false);
  assert.equal(dropRes.rejected, true);
  assert.match(dropRes.msg, /必修课禁止退选/);

  // 2. selectCourse MUST reject locally when all 5 volunteer slots have isUse='1'
  mode = 'all_used';
  const fullRes = await NX.adapter.selectCourse(course, 1);
  assert.equal(fullRes.ok, false);
  assert.match(fullRes.msg, /全部志愿档位已占满/);

  // 3. selectCourse MUST return ok: false + uncertain: true when studentstatus.do fails with network error
  mode = 'poll_throw';
  const uncRes = await NX.adapter.selectCourse(course, 1);
  assert.equal(uncRes.ok, false);
  assert.equal(uncRes.uncertain, true);
});

test('parseWeekSet handles compound odd/even segments accurately and ignores stray building numbers; schedule supports period 13-14 and clock fallback', () => {
  const { NX } = loadStack();
  assert.deepEqual([...NX.adapter.parseWeekSet('1-8周(单),9-16周')], [1, 3, 5, 7, 9, 10, 11, 12, 13, 14, 15, 16]);
  assert.deepEqual([...NX.adapter.parseWeekSet('1-4周(单),6-12周(双)')], [1, 3, 6, 8, 10, 12]);
  assert.deepEqual([...NX.adapter.parseWeekSet('1-8(单)周')], [1, 3, 5, 7]);
  assert.deepEqual([...NX.adapter.parseWeekSet('1-3,10-11周')], [1, 2, 3, 10, 11]);
  assert.equal(NX.adapter.parseWeekSet('星期一 1-2节 中2-12'), null);

  const lateCourse = NX.adapter.normalizeCourse({
    teachingClassID: 'LATE13', courseName: '夜间研讨', campus: '1',
    teachingPlace: '1-8周 星期五 13-14节 主楼A-101',
  }, 'TJKC');
  const ranges = NX.scheduleRanges(lateCourse, 'winter');
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].beginSec, 13);
  assert.equal(ranges[0].endSec, 14);

  // Clock-format fallback and pre-populated scheduleSlots must still work when adapter.parseSchedule returns []
  const clockCourse = { id: 'CLK1', name: '专题讲座', timeText: '周三 18:30-20:00' };
  const clkRanges = NX.scheduleRanges(clockCourse, 'winter');
  assert.equal(clkRanges.length, 1);
  assert.equal(clkRanges[0].day, 3);
  assert.equal(clkRanges[0].begin, 1110);
  assert.equal(clkRanges[0].end, 1200);

  const slotCourse = { id: 'SL1', name: '预解析课', scheduleSlots: [{ day: 2, begin: 600, end: 700, slot: '10:00-11:40' }] };
  assert.equal(NX.scheduleRanges(slotCourse, 'winter').length, 1);
});

test('RFC 5545 .ics folding enforces <=75 UTF-8 octets, emits VALARM, and aligns Monday dates; slot-accurate conflict highlighting', () => {
  const { NX } = loadStack();
  const cLong = NX.adapter.normalizeCourse({
    teachingClassID: 'LONG1',
    courseNumber: 'COMP9999',
    courseName: '超长中文课程名称用于严格验证国际日历规范七十五字节折行机制与多字节字符边界保护',
    teacherName: '张教授、李教授、王教授',
    credit: '3',
    campus: '1',
    campusName: '兴庆校区',
    teachingPlace: '1-16周 星期一 1-2节 中二楼超长教室名称一二三四五六七八九十室,1-16周 星期三 1-2节 中二楼1200',
  }, 'TJKC');
  const cMonOnly = NX.adapter.normalizeCourse({
    teachingClassID: 'MON1',
    courseNumber: 'PHYS1001',
    courseName: '大学物理',
    teacherName: '赵老师',
    credit: '4',
    campus: '1',
    campusName: '兴庆校区',
    teachingPlace: '1-16周 星期一 1-2节 教二-1400',
  }, 'TJKC');

  const ics = NX.buildTimetableIcs([cLong], {
    label: '测试课表',
    season: 'winter',
    termStartDate: '2026-09-07',
    alarmMinutes: 15,
  });
  for (const line of ics.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `ICS line exceeds 75 UTF-8 octets (${Buffer.byteLength(line, 'utf8')}): ${line}`);
  }
  assert.ok(ics.includes('BEGIN:VALARM\r\nACTION:DISPLAY\r\n'));
  assert.ok(ics.includes('TRIGGER:-PT15M\r\n'));
  assert.equal(NX.alignToMondayYmd('2026-09-09'), '2026-09-07');

  // Slot-accurate conflict highlighting: cLong meets Mon & Wed, only conflicts with cMonOnly on Mon -> Wed block MUST NOT be marked conflict!
  const layout = NX.planTimetableExportLayout([cLong, cMonOnly], { season: 'winter' });
  const monLong = layout.blocks.find(b => b.course.id === 'LONG1' && b.day === 1);
  const wedLong = layout.blocks.find(b => b.course.id === 'LONG1' && b.day === 3);
  assert.equal(monLong.isConflict, true);
  assert.equal(wedLong.isConflict, false, 'Wednesday non-conflicting block of same course must NOT turn red');
});

test('Scoped storage isolates different students/batches with hashed keys and migrates legacy v1.0 keys cleanly', async () => {
  const { NX, localMem } = loadStack();
  // Seed legacy unscoped v1.0 draft & localStorage theme
  await NX.store.set('drafts', [{ id: 'old', name: '旧方案', courses: [] }]);
  localMem['xjtu-courses:theme'] = 'dark';

  NX.state.studentCode = '2264110001';
  NX.state.batchCode = '2026-2027-1';
  const migrated = await NX.loadScoped('drafts', ['drafts']);
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].name, '旧方案');
  // Legacy global key must be removed so student B never inherits student A's drafts!
  assert.equal(await NX.store.get('drafts'), undefined);

  // Key names must NEVER contain raw studentCode
  const allKeys = Object.keys(localMem).join(' ');
  assert.equal(allKeys.includes('2264110001'), false, 'Storage keys must use non-reversible hash, never raw studentCode');

  // Student B in same browser starts clean
  NX.state.studentCode = '2264119999';
  assert.equal(await NX.loadScoped('drafts', ['drafts']), undefined);

  // Different batch for student A also isolated
  NX.state.studentCode = '2264110001';
  NX.state.batchCode = '2026-2027-2';
  assert.equal(await NX.loadScoped('drafts', ['drafts']), undefined);

  // Page localStorage preference migrates to NX.store and removes old page key
  const theme = await NX.migrateLocalPref('theme', 'xjtu-courses:theme', 'light');
  assert.equal(theme, 'dark');
  assert.equal(localMem['xjtu-courses:theme'], undefined);
  assert.equal(await NX.store.get('theme'), 'dark');
});

test('checkUpdate honestly reports HTTP 403 rate limits and network errors instead of claiming up-to-date', async () => {
  const { NX: nx403 } = loadStack({
    fetch: async () => ({ ok: false, status: 403, json: async () => ({}) }),
  });
  const r403 = await nx403.checkUpdate(true);
  assert.equal(r403.status, 'rate_limited');
  assert.match(r403.msg, /403/);

  const { NX: nxNet } = loadStack({
    fetch: async () => { throw new Error('offline'); },
  });
  const rNet = await nxNet.checkUpdate(true);
  assert.equal(rNet.status, 'error');

  const { NX: nxOk } = loadStack({
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ tag_name: 'v1.1.1', body: '' }) }),
  });
  const rOk = await nxOk.checkUpdate(true);
  assert.equal(rOk.status, 'up_to_date');
});

test('computeDraftDiff skips canDelete=false courses and scheduleRanges caches repeated calls', () => {
  const { NX } = loadStack();
  const cur = [
    { id: 'LOCKED', name: '置入政治课', canDelete: false },
    { id: 'FREE', name: '普通选修课', canDelete: true },
  ];
  const diff = NX.computeDraftDiff([], cur, true);
  assert.deepEqual(Array.from(diff.toDrop, x => x.id), ['FREE']);
  assert.deepEqual(Array.from(diff.skippedLockedDrops, x => x.id), ['LOCKED']);

  const c = NX.adapter.normalizeCourse({
    teachingClassID: 'CACHE1', courseName: '数据结构', campus: '1',
    teachingPlace: '1-16周 星期一 1-2节 中2-1200',
  }, 'TJKC');
  const r1 = NX.scheduleRanges(c, 'winter');
  const r2 = NX.scheduleRanges(c, 'winter');
  assert.strictEqual(r1, r2, 'Repeated scheduleRanges() calls should return cached array');
  c.timeText = '1-16周 星期二 3-4节 中2-1200';
  c._adapterMeta.teachingPlace = c.timeText;
  const r3 = NX.scheduleRanges(c, 'winter');
  assert.notStrictEqual(r1, r3);
  assert.equal(r3[0].day, 2);
});

test('Local Ollama allows empty token without bogus Authorization header & XGXK write invalidates categoryLoadedAt cache', async () => {
  const { NX } = loadStack({
    fetch: async url => {
      const s = String(url);
      if (s.includes('elective/course/volunteer.do')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ code: '1', dataList: [{ grade: '1', name: '第一志愿', isUse: null }] }) };
      }
      if (s.includes('elective/volunteer.do')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ code: '1', sync: true, msg: '添加选课志愿成功' }) };
      }
      if (s.includes('elective/deleteVolunteer.do')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ code: '1', sync: true, msg: '删除选课志愿成功' }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: '1', dataList: [] }) };
    },
  });
  assert.equal(NX._isLocalAiUrl('http://127.0.0.1:11434/v1'), true);
  assert.equal(NX._isLocalAiUrl('http://localhost:11434/v1'), true);
  assert.equal(NX._isLocalAiUrl('https://api.openai.com/v1'), false);

  const reqLocal = NX.buildAiRequest({
    api: 'http://127.0.0.1:11434/v1',
    format: 'chat_completions',
    urlMode: 'auto',
    model: 'qwen2.5:7b',
    token: '',
    systemPrompt: 'sys',
    userPrompt: 'hi',
  });
  assert.equal('Authorization' in reqLocal.init.headers, false, 'Empty token for local Ollama must omit Authorization header');

  // Verify XGXK selectCourse & dropCourse both invalidate state.categoryLoadedAt cache key!
  NX.state.BASE = 'https://xkfw.xjtu.edu.cn';
  NX.state.token = 'tok';
  NX.state.studentCode = '2264110001';
  NX.state.batchCode = 'B1';
  NX.state.campusId = '1';
  NX.state.isPreselectPhase = true;
  NX._xjtu.limiter = NX.createRateLimiter({ minIntervalMs: 10, maxRetries: 0 });
  const xgxkCourse = { id: 'XG1', courseCode: 'CORE1001', name: '通识测试课', category: 'XGXK', campusId: '1' };
  const cacheKey = 'B1:1:XGXK';

  NX.state.categoryLoadedAt[cacheKey] = Date.now();
  const selRes = await NX.adapter.selectCourse(xgxkCourse, 1);
  assert.equal(selRes.ok, true);
  assert.equal(cacheKey in NX.state.categoryLoadedAt, false, 'selectCourse on XGXK must invalidate categoryLoadedAt cache');

  NX.state.categoryLoadedAt[cacheKey] = Date.now();
  const dropRes = await NX.adapter.dropCourse(xgxkCourse);
  assert.equal(dropRes.ok, true);
  assert.equal(cacheKey in NX.state.categoryLoadedAt, false, 'dropCourse on XGXK must invalidate categoryLoadedAt cache');
});
