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
    'src/suggest.js',
    'src/state.js',
    'src/export.js',
    'src/render.js',
    'src/ai.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx);
  }
  return { NX: ctx.NX, localMem, ctx };
}

test('v1.1.1 P0: createRateLimiter aborts cleanly during sleep without incrementing consecutiveErrors or tripping circuit', async () => {
  const { NX } = loadStack();
  const limiter = NX.createRateLimiter({
    minIntervalMs: 300,
    maxRetries: 2,
    baseBackoffMs: 500,
    circuitThreshold: 2,
    circuitCooldownMs: 30000,
  });

  // Prime lastEndAt so the next scheduled item enters sleep(minGap)
  await limiter.schedule(async () => 'seed');

  // Issue 5 aborted calls (more than circuitThreshold=2) — NONE may trip the circuit!
  for (let i = 0; i < 5; i++) {
    const ctrl = new AbortController();
    const p = limiter.schedule(async () => 'never', { signal: ctrl.signal });
    setTimeout(() => ctrl.abort(), 15);
    await assert.rejects(() => p, err => err && err.code === 'ABORTED');
  }

  // Also test when fn() itself throws ABORTED
  const pFnAbort = limiter.schedule(async () => {
    const e = new Error('aborted inside fn');
    e.code = 'ABORTED';
    throw e;
  }, { minIntervalMs: 100 });
  await assert.rejects(() => pFnAbort, err => err && err.code === 'ABORTED');

  const stats = limiter.getStats();
  assert.equal(stats.consecutiveErrors, 0, 'ABORTED must never increment consecutiveErrors');
  assert.equal(stats.circuitOpenUntil, 0, 'ABORTED must never trip circuit breaker');

  // Subsequent normal request succeeds cleanly without CIRCUIT_OPEN
  const ok = await limiter.schedule(async () => 'healthy', { minIntervalMs: 100 });
  assert.equal(ok, 'healthy');
});

test('v1.1.1 P0: fetchCategory detects truncation on nested tcList categories even when flattened sections exceed totalCount', async () => {
  const pageCalls = [];
  const mockFetch = async (_url, init) => {
    const qs = new URLSearchParams(init.body).get('querySetting');
    const parsed = JSON.parse(qs);
    const pageNum = Number(parsed.pageNumber);
    pageCalls.push(pageNum);
    // 50 parent courses per page, 3 teaching classes per parent -> 150 sections per page!
    // totalCount = 120 parent courses -> rawPages = 3; with maxPages = 2, rawLoadedCount = 100 < 120 while all.length = 300 > 120!
    const dataList = [];
    for (let i = 0; i < 50; i++) {
      const code = `COURSE_${pageNum}_${i}`;
      dataList.push({
        courseNumber: code,
        courseName: '课程 ' + code,
        credit: '2',
        tcList: [1, 2, 3].map(s => ({
          teachingClassID: `${code}_S${s}`,
          teacherName: '教师' + s,
          campus: '1',
          classCapacity: '60',
          numberOfSelected: '10',
        })),
      });
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ code: '1', totalCount: 120, dataList }),
    };
  };

  const { NX } = loadStack({ fetch: mockFetch });
  NX.state.BASE = 'https://xkfw.xjtu.edu.cn';
  NX.state.token = 'tok';
  NX.state.studentCode = '2264110001';
  NX.state.batchCode = 'B1';
  NX.state.campusId = '1';
  NX._xjtu.limiter = NX.createRateLimiter({ minIntervalMs: 10, maxRetries: 0 });

  const rows = await NX.adapter.fetchCategory('TJKC', { maxPages: 2 });
  assert.equal(pageCalls.length, 2);
  assert.equal(rows.length, 300);
  const meta = NX.state.categoryMeta['B1:1:TJKC'];
  assert.equal(meta.totalCount, 120);
  assert.equal(meta.rawLoadedCount, 100);
  assert.equal(meta.loadedCount, 300);
  assert.equal(meta.truncated, true, 'Nested tcList exceeding maxPages MUST flag truncated=true even when expanded rows > totalCount');
});

test('v1.1.1 P0: deleteDraft shifts previewDraftIdx & expandedDraft when deleting earlier index', async () => {
  const { NX } = loadStack();
  NX.state.savedDrafts = [
    { id: 'd0', name: '方案0', courses: [{ id: 'A' }] },
    { id: 'd1', name: '方案1', courses: [{ id: 'B' }] },
    { id: 'd2', name: '方案2', courses: [{ id: 'C' }] },
  ];
  NX.state.previewMode = 'draft';
  NX.state.previewDraftIdx = 2;
  NX.state.expandedDraft = 2;
  NX.showXkResult = () => {};

  // Delete index 0 -> previewDraftIdx & expandedDraft must shift 2 -> 1 (still pointing to 方案2!)
  await NX.deleteDraft(0);
  assert.equal(NX.state.previewDraftIdx, 1);
  assert.equal(NX.state.expandedDraft, 1);
  assert.equal(NX.state.savedDrafts[NX.state.previewDraftIdx].name, '方案2');

  // Delete the currently previewed index (1) -> resets preview to selected & -1
  await NX.deleteDraft(1);
  assert.equal(NX.state.previewDraftIdx, -1);
  assert.equal(NX.state.expandedDraft, -1);
  assert.equal(NX.state.previewMode, 'selected');
});

test('v1.1.1 P0: volunteer dropdown hover prefetch is debounced (>=250ms) and cancelled on mouseout', async () => {
  const { NX } = loadStack();
  NX.state.isPreselectPhase = true;
  const course = { id: 'TC_HOVER', courseCode: 'C1', name: '高数', category: 'TJKC' };
  NX.state.allCourses = [course];
  NX.rebuildCourseMap();

  let prefetchCalls = 0;
  NX.ensureCourseVolunteerOptions = async () => { prefetchCalls++; return []; };

  const listeners = {};
  const fakeList = {
    dataset: {},
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
  };
  NX.bindCardDelegation(fakeList);

  const fakeSel = {
    dataset: { id: 'TC_HOVER' },
    isConnected: true,
    options: [],
    closest: sel => (sel === '.nx-card-vol-sel' ? fakeSel : null),
    contains: () => false,
  };

  // 1. Rapid scroll-past (mouseover -> mouseout after 50ms) MUST trigger ZERO prefetch calls
  for (const fn of listeners.mouseover || []) fn({ target: fakeSel });
  await new Promise(r => setTimeout(r, 50));
  for (const fn of listeners.mouseout || []) fn({ target: fakeSel, relatedTarget: null });
  await new Promise(r => setTimeout(r, 300));
  assert.equal(prefetchCalls, 0, 'Quick mouseover+mouseout scroll-past must NOT queue volunteer prefetch');

  // 2. Sustained hover >= 280ms triggers exactly 1 prefetch
  for (const fn of listeners.mouseover || []) fn({ target: fakeSel });
  await new Promise(r => setTimeout(r, 340));
  assert.equal(prefetchCalls, 1, 'Sustained hover should trigger single debounced prefetch');
});

test('v1.1.1 P1: AI Key (aiConfig) & grade are isolated by studentCode hash across accounts, persist across batches, and migrate legacy keys', async () => {
  const { NX, localMem } = loadStack();
  // Seed legacy unscoped keys from v1.1.0
  await NX.store.set('aiConfig', { api: 'https://api.deepseek.com', token: 'sk-student-a-secret-key', model: 'deepseek-chat' });
  await NX.store.set('grade', 3);

  // Student A loads & migrates legacy global keys (and deletes old global keys!)
  NX.state.studentCode = '2264110001';
  NX.state.batchCode = 'ROUND1';
  const aAi = await NX.loadStudentScoped('aiConfig', ['aiConfig']);
  const aGrade = await NX.loadStudentScoped('grade', ['grade']);
  assert.equal(aAi.token, 'sk-student-a-secret-key');
  assert.equal(aGrade, 3);
  assert.equal(await NX.store.get('aiConfig'), undefined, 'Legacy global aiConfig key must be removed');
  assert.equal(await NX.store.get('grade'), undefined, 'Legacy global grade key must be removed');

  // Raw studentCode must NEVER appear in storage keys
  assert.equal(Object.keys(localMem).join(' ').includes('2264110001'), false);

  // Same Student A switching to ROUND2 STILL keeps their AI config & grade
  NX.state.batchCode = 'ROUND2';
  assert.equal((await NX.loadStudentScoped('aiConfig', ['aiConfig'])).token, 'sk-student-a-secret-key');
  assert.equal(await NX.loadStudentScoped('grade', ['grade']), 3);

  // Student B on same browser sees ZERO of Student A's AI Key or grade!
  NX.state.studentCode = '2264119999';
  assert.equal(await NX.loadStudentScoped('aiConfig', ['aiConfig']), undefined);
  assert.equal(await NX.loadStudentScoped('grade', ['grade']), undefined);
});

test('v1.1.1 P1: options.js & background.js strip :port from Match Patterns; local Ollama 403 suggests OLLAMA_ORIGINS; pack.cjs builds valid Chrome/Firefox manifests', async () => {
  const optCtx = vm.createContext({ URL, module: { exports: {} }, exports: {} });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'options.js'), 'utf8'), optCtx);
  const { normalizeOriginPattern } = optCtx.module.exports;

  assert.deepEqual({ ...normalizeOriginPattern('http://127.0.0.1:11434/v1') }, {
    origin: 'http://127.0.0.1:11434',
    pattern: 'http://127.0.0.1/*',
  });
  assert.deepEqual({ ...normalizeOriginPattern('http://localhost:11434') }, {
    origin: 'http://localhost:11434',
    pattern: 'http://localhost/*',
  });
  assert.deepEqual({ ...normalizeOriginPattern('https://relay.example.com:8443/v1') }, {
    origin: 'https://relay.example.com:8443',
    pattern: 'https://relay.example.com/*',
  });
  assert.deepEqual({ ...normalizeOriginPattern('https://[2001:db8::1]:8443/v1') }, {
    origin: 'https://[2001:db8::1]:8443',
    pattern: 'https://[2001:db8::1]/*',
  });
  assert.deepEqual({ ...normalizeOriginPattern('https://[::1]:8443/v1') }, {
    origin: 'https://[::1]:8443',
    pattern: 'https://[::1]/*',
  });
  assert.ok(normalizeOriginPattern('http://remote.example.com').error);

  // Local Ollama HTTP 403 yields clear OLLAMA_ORIGINS instruction
  const { NX } = loadStack({
    fetch: async () => ({ ok: false, status: 403, text: async () => 'Forbidden' }),
  });
  await assert.rejects(
    () => NX.requestAiJson({
      api: 'http://127.0.0.1:11434/v1',
      apiFormat: 'chat_completions',
      apiUrlMode: 'auto',
      model: 'qwen2.5:7b',
      token: '',
      userPrompt: 'test',
    }),
    /OLLAMA_ORIGINS/,
  );

  // pack.cjs generates Chrome manifest (service_worker, no gecko) and Firefox manifest (scripts, with gecko)
  const { collectFiles } = require(path.join(ROOT, 'scripts/pack.cjs'));
  const chromeManifest = JSON.parse(collectFiles('chrome').find(f => f.rel === 'manifest.json').buf.toString('utf8'));
  const firefoxManifest = JSON.parse(collectFiles('firefox').find(f => f.rel === 'manifest.json').buf.toString('utf8'));
  assert.deepEqual(chromeManifest.background, { service_worker: 'background.js' });
  assert.equal('browser_specific_settings' in chromeManifest, false);
  assert.deepEqual(firefoxManifest.background, { scripts: ['background.js'] });
  assert.ok(firefoxManifest.browser_specific_settings?.gecko?.id);
});

test('v1.1.1 P1: callAI checks saveDraftByName return value & syncAiConfigUi debounces/orders permission checks', async () => {
  const elements = {};
  const makeEl = (id, init = {}) => {
    const el = {
      id, value: '', textContent: '', innerHTML: '', className: '', disabled: false,
      style: {}, isConnected: true,
      classList: {
        _s: new Set(),
        add(c) { this._s.add(c); },
        remove(c) { this._s.delete(c); },
        contains(c) { return this._s.has(c); },
      },
      querySelector: () => null,
      ...init,
    };
    elements[id] = el;
    return el;
  };
  makeEl('xjtucourses-api', { value: 'http://127.0.0.1:11434/v1' });
  makeEl('xjtucourses-ai-format', { value: 'chat_completions' });
  makeEl('xjtucourses-ai-url-mode', { value: 'auto' });
  makeEl('xjtucourses-model', { value: 'qwen2.5' });
  makeEl('xjtucourses-token', { value: '' });
  makeEl('xjtucourses-pref', { value: '' });
  makeEl('xjtucourses-ai-st');
  makeEl('xjtucourses-ai');
  makeEl('xjtucourses-ai-url-preview');
  makeEl('xjtucourses-ai-auth-btn');

  const { NX } = loadStack({
    fetch: async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ courses: [{ id: 'C1', selectedRank: 1 }], summary: 'ok' }) } }],
      }),
    }),
  });
  NX.state.$ = id => elements[id] || null;
  NX.state.allCourses = [{ id: 'C1', courseCode: 'CS1', name: '数据结构', credits: 4, category: 'TJKC' }];
  NX.rebuildCourseMap();
  NX.state.stageCart = [{ id: 'EXISTING', courseCode: 'EX1', name: '已有课', credits: 2 }];
  NX.confirmModal = async () => 'extra'; // "仅存为草稿（保留暂存箱）"
  NX.saveDraftByName = async () => false; // User cancelled 5-slot replacement!

  await NX.callAI();
  assert.match(elements['xjtucourses-ai-st'].textContent, /已取消保存草稿/);
  assert.equal(NX.state.stageCart.length, 1);
  assert.equal(NX.state.stageCart[0].id, 'EXISTING');

  // Verify debounced + ordered permission checks in syncAiConfigUi
  const sentUrls = [];
  let resolvers = [];
  NX.browser = { runtime: { sendMessage: () => {} } };
  NX.sendRuntimeMessage = msg => {
    sentUrls.push(msg.url);
    return new Promise(resolve => resolvers.push({ url: msg.url, resolve }));
  };
  elements['xjtucourses-api'].value = 'https://a.example.com/v1';
  NX.syncAiConfigUi();
  elements['xjtucourses-api'].value = 'https://b.example.com/v1';
  NX.syncAiConfigUi();
  // Before 250ms debounce elapses, zero messages sent
  assert.equal(sentUrls.length, 0);
  await new Promise(r => setTimeout(r, 300));
  assert.equal(sentUrls.length, 1);
  assert.match(sentUrls[0], /b\.example\.com/);

  // Trigger a second check, then resolve the OLDER one after the NEWER one -> older response MUST be ignored
  elements['xjtucourses-api'].value = 'https://c.example.com/v1';
  NX.syncAiConfigUi();
  await new Promise(r => setTimeout(r, 300));
  assert.equal(resolvers.length, 2);
  resolvers[1].resolve({ granted: false }); // newer -> ungranted
  await new Promise(r => setTimeout(r, 10));
  resolvers[0].resolve({ granted: true });  // stale older -> MUST NOT overwrite button!
  await new Promise(r => setTimeout(r, 10));
  assert.equal(elements['xjtucourses-ai-auth-btn'].classList.contains('is-open'), false);
});

test('v1.1.1 P1: volunteerPlan & renderVolunteerList display expected admitted count for shared XGXK pool without 100% -> 92% contradiction', () => {
  const { NX } = loadStack();
  NX.state.isPreselectPhase = true;
  // Full 5-tier counts so hasEstimated is false:
  // G1 (rank 1): 100% at rank 1, 60% at rank 2
  // G2 (rank 2): 80% at rank 1, 0% at rank 2
  // Current: curExp = 1.0, curAny = 100%; Swapped: bestExp = 1.4, bestAny = 92%
  const g1 = { id: 'G1', courseCode: 'CORE1', category: 'XGXK', name: '通识A', teacher: '甲', capacity: 100, enrolled: 0, volunteers: [40, 100, 0, 0, 0], selected: true, selectedRank: 1 };
  const g2 = { id: 'G2', courseCode: 'CORE2', category: 'XGXK', name: '通识B', teacher: '乙', capacity: 40, enrolled: 0, volunteers: [50, 10, 0, 0, 0], selected: true, selectedRank: 2 };
  NX.state.allCourses = [g1, g2];

  const plan = NX.volunteerPlan([g1, g2], { sharedCategories: ['XGXK'] });
  assert.equal(plan.hasSharedPool, true);
  assert.ok(plan.sharedSummary);
  assert.ok(plan.sharedSummary.bestExp > plan.sharedSummary.curExp + 0.3);
  assert.equal(plan.changes.length, 2);

  // Render volunteer panel and verify it reports expected admitted courses, NOT "当前全中概率 100% / 最优配比 92%"
  const listEl = { innerHTML: '', querySelectorAll: () => [] };
  NX.state.$ = id => (id === 'nx-volunteer-list' ? listEl : null);
  NX.renderVolunteerList();
  assert.match(listEl.innerHTML, /共用队列期望中签/);
  assert.match(listEl.innerHTML, /调整后约/);
  assert.doesNotMatch(listEl.innerHTML, /当前全中概率 100%/);
});

test('v1.1.1 P1: parseWeekSet & parseSchedule handle 第1周-第16周 and 1-8(单),9-16周; slot-accurate cross-campus warning; 75-byte folding on X-WR-CALNAME & UID', () => {
  const { NX } = loadStack();

  // 1. Week parsing edge cases
  assert.deepEqual([...NX.adapter.parseWeekSet('第1周-第16周')], Array.from({ length: 16 }, (_, i) => i + 1));
  assert.deepEqual([...NX.adapter.parseWeekSet('第1周-第8周(单),第9周-第16周')], [1, 3, 5, 7, 9, 10, 11, 12, 13, 14, 15, 16]);
  assert.deepEqual([...NX.adapter.parseWeekSet('1-8(单),9-16周')], [1, 3, 5, 7, 9, 10, 11, 12, 13, 14, 15, 16]);
  assert.deepEqual([...NX.adapter.parseWeekSet('1-4(单),6-12(双)周')], [1, 3, 6, 8, 10, 12]);

  const cSpec = NX.adapter.normalizeCourse({
    teachingClassID: 'W_SPEC',
    courseName: '复合周次课',
    campus: '1',
    teachingPlace: '1-8(单),9-16周 星期二 1-2节 中2-1200,第1周-第16周 星期四 3-4节 中2-1200',
  }, 'TJKC');
  const specRanges = NX.scheduleRanges(cSpec, 'winter');
  assert.equal(specRanges.length, 2);
  assert.deepEqual([...specRanges[0].weeks], [1, 3, 5, 7, 9, 10, 11, 12, 13, 14, 15, 16]);
  assert.deepEqual([...specRanges[1].weeks], Array.from({ length: 16 }, (_, i) => i + 1));

  // 2. Slot-accurate cross-campus yellow border: Mon 1-2 tight with iHarbor Mon 3-4; Wed 1-2 has NO cross-campus neighbor!
  const xqMonWed = NX.adapter.normalizeCourse({
    teachingClassID: 'XQ_MW',
    courseName: '高等数学',
    campus: '1',
    campusName: '兴庆校区',
    teachingPlace: '1-16周 星期一 1-2节 中2-1200,1-16周 星期三 1-2节 中2-1200',
  }, 'TJKC');
  const ihMonOnly = NX.adapter.normalizeCourse({
    teachingClassID: 'IH_MON',
    courseName: '创新港研讨',
    campus: '5',
    campusName: '创新港校区',
    teachingPlace: '1-16周 星期一 3-4节 涵英楼5-201',
  }, 'TJKC');
  const layout = NX.planTimetableExportLayout([xqMonWed, ihMonOnly], { season: 'winter' });
  const monXqBlock = layout.blocks.find(b => b.course.id === 'XQ_MW' && b.day === 1);
  const wedXqBlock = layout.blocks.find(b => b.course.id === 'XQ_MW' && b.day === 3);
  assert.equal(monXqBlock.isCampusWarn, true, 'Monday tight cross-campus slot MUST be flagged');
  assert.equal(wedXqBlock.isCampusWarn, false, 'Wednesday slot of same course with no cross-campus neighbor MUST NOT get yellow dashed border');

  // 2b. Two separate same-gap tight transitions on the SAME day between the SAME pair of courses MUST BOTH be warned!
  const xqTwiceMon = NX.adapter.normalizeCourse({
    teachingClassID: 'XQ_2X',
    courseName: '电路实验',
    campus: '1',
    campusName: '兴庆校区',
    teachingPlace: '1-16周 星期一 1-2节 中2-1200,1-16周 星期一 5-6节 中2-1200',
  }, 'TJKC');
  const ihTwiceMon = NX.adapter.normalizeCourse({
    teachingClassID: 'IH_2X',
    courseName: '创新港实训',
    campus: '5',
    campusName: '创新港校区',
    teachingPlace: '1-16周 星期一 3-4节 涵英楼5-201,1-16周 星期一 7-8节 涵英楼5-201',
  }, 'TJKC');
  const twoSameDayWarns = NX.detectCrossCampusWarnings([xqTwiceMon, ihTwiceMon], { season: 'winter' });
  assert.equal(twoSameDayWarns.length, 2, 'Two distinct same-day same-gap transitions must not collide on dedup key');
  const twoLayout = NX.planTimetableExportLayout([xqTwiceMon, ihTwiceMon], { season: 'winter' });
  assert.equal(twoLayout.blocks.filter(b => b.isCampusWarn).length, 4);

  // 3. RFC 5545 75-octet folding applies to long Chinese X-WR-CALNAME and ultra-long UID too
  const cLongId = NX.adapter.normalizeCourse({
    teachingClassID: '202620272SUPERLONGTEACHINGCLASSIDENTIFIERABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890',
    courseName: '测试课程',
    campus: '1',
    teachingPlace: '1-16周 星期一 1-2节 中2-1200',
  }, 'TJKC');
  const ics = NX.buildTimetableIcs([cLongId], {
    label: '西安交通大学二零二六学年秋季学期超长个人排课方案导出日历名称用于严格测试七十五字节折行',
    season: 'winter',
    termStartDate: '2026-09-07',
  });
  for (const line of ics.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `Line exceeded 75 UTF-8 octets (${Buffer.byteLength(line, 'utf8')}): ${line}`);
  }
});

test('v1.1.1 Section 2: Official XJTU 50-minute winter/summer timetable & non-preselect draft batch submit safety lock', async () => {
  const { NX } = loadStack();

  // Official XJTU 50-min periods: Winter & Summer exact start/end
  const w = NX._xjtu.SEASONS.winter.periods;
  const s = NX._xjtu.SEASONS.summer.periods;
  assert.deepEqual(Array.from(w[0]), [480, 530]);   // 08:00-08:50
  assert.deepEqual(Array.from(w[1]), [540, 590]);   // 09:00-09:50
  assert.deepEqual(Array.from(w[2]), [610, 660]);   // 10:10-11:00
  assert.deepEqual(Array.from(w[3]), [670, 720]);   // 11:10-12:00
  assert.deepEqual(Array.from(w[4]), [840, 890]);   // 14:00-14:50
  assert.deepEqual(Array.from(w[7]), [1030, 1080]); // 17:10-18:00
  assert.deepEqual(Array.from(w[8]), [1150, 1200]); // 19:10-20:00
  assert.deepEqual(Array.from(w[10]), [1270, 1320]); // 21:10-22:00
  assert.deepEqual(Array.from(s[4]), [870, 920]);   // 14:30-15:20
  assert.deepEqual(Array.from(s[7]), [1060, 1110]); // 17:40-18:30
  assert.deepEqual(Array.from(s[8]), [1180, 1230]); // 19:40-20:30

  // Non-preselect Round 2/3 locks promoteDraft cleanly by default
  assert.equal(NX.REALTIME_DRAFT_PROMOTE_ENABLED, false);
  NX.state.isPreselectPhase = false;
  assert.equal(NX.canPromoteDraft(), false);
  NX.state.savedDrafts = [{ id: 'd1', name: '正选草稿', courses: [{ id: 'C1', name: '高数' }] }];
  NX.showXkResult = () => {};
  const blocked = await NX.promoteDraft(0);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.code, 'REALTIME_DRAFT_LOCKED');

  // Preselect Round 1 allows promoteDraft
  NX.state.isPreselectPhase = true;
  assert.equal(NX.canPromoteDraft(), true);
});
