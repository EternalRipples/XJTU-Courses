'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createMockServer } = require('../scripts/mock-server.cjs');
const { collectFiles, buildZip, isReadOnlyBuild, suffix } = require('../scripts/pack.cjs');

function createSandbox(baseUrl, token) {
  const localMem = {};
  const sessMem = {
    token,
    studentInfo: JSON.stringify({ code: '2234110001', name: '交小仙', campus: '1', grade: '2024', electiveBatch: { code: '2026-2027-1-ROUND2', typeCode: '02' } }),
    currentBatch: JSON.stringify({ code: '2026-2027-1-ROUND2', typeCode: '02' }),
    currentCampus: JSON.stringify({ code: '1', name: '兴庆校区' }),
    teachingClassType: 'TJKC',
  };
  const ctx = vm.createContext({
    window: { confirm: () => true, __XJTU_COURSES_MOCK__: true },
    location: { protocol: 'http:', origin: baseUrl, hostname: '127.0.0.1', pathname: '/xsxkapp/sys/xsxkapp/*default/index.do', search: '?autolaunch=1' },
    sessionStorage: {
      get length() { return Object.keys(sessMem).length; },
      key: i => Object.keys(sessMem)[i] || null,
      getItem: k => (k in sessMem ? sessMem[k] : null),
      setItem: (k, v) => { sessMem[k] = String(v); },
    },
    localStorage: {
      getItem: k => (k in localMem ? localMem[k] : null),
      setItem: (k, v) => { localMem[k] = String(v); },
      removeItem: k => { delete localMem[k]; },
    },
    fetch,
    URL,
    URLSearchParams,
    AbortController,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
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
    'src/ai.js',
    'src/update.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), ctx);
  }
  ctx.NX.state.BASE = baseUrl;
  ctx.NX._xjtu.limiter = ctx.NX.createRateLimiter({ minIntervalMs: 100, maxRetries: 1, baseBackoffMs: 100 });
  return ctx.NX;
}

test('End-to-End Mock Server: release direct select/drop workflow + Round 1 pre-selection + READ_ONLY_MODE firewall', async () => {
  const { server, db } = createMockServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Invalid token triggers SESSION_EXPIRED & trips circuit breaker
    const unauthNX = createSandbox(baseUrl, 'wrong-token');
    unauthNX.state.token = 'wrong-token';
    await assert.rejects(() => unauthNX.adapter.fetchBatches('2234110001'), /登录信息/);
    await assert.rejects(() => unauthNX.adapter.fetchBatches('2234110001'), /保护冷却/);

    // 2. Release build defaults to direct select/drop enabled (READ_ONLY_MODE = false) & changeVolunteer hard-locked
    const NX = createSandbox(baseUrl, db.token);
    assert.equal(NX.isReadOnly(), false);
    assert.equal(NX.canChangeVolunteer(), false);

    const sess = NX.adapter.readSession();
    NX.state.token = sess.token;
    NX.state.studentCode = sess.studentCode;
    NX.state.campusId = sess.campusId;

    const batches = await NX.adapter.fetchBatches();
    assert.equal(batches.length, 2);
    NX.setBatchContext(batches[0].code, batches[0].typeCode, batches[0].name);
    await NX.adapter.fetchCampuses();
    await NX.adapter.fetchVolunteerSlots();

    const selected = await NX.adapter.fetchSelected();
    assert.equal(selected.length, 5);
    NX.mergeCoursesIntoPool(selected, { markSelected: true });

    for (const cat of NX.adapter.categories) {
      const rows = await NX.adapter.fetchCategory(cat.code);
      assert.ok(rows.length >= 1, `category ${cat.code} should return items`);
      NX.mergeCoursesIntoPool(rows);
    }

    const peCourse = NX.getCourseById('20261-PE1003-01');
    const capBefore = await NX.checkSingleCourseCapacity(peCourse);
    assert.equal(capBefore.remaining, 4);
    assert.equal(Object.keys(NX.diag.buildReport().endpoints).length, 0, 'Production mode (READ_ONLY_MODE=false, DIAG_EXPORT_ENABLED=false) must skip diagnostic response caching');

    // 3. Verify optional READ_ONLY_MODE firewall blocks writes cleanly when toggled on
    NX.READ_ONLY_MODE = true;
    const blockedSel = await NX.adapter.selectCourse(peCourse);
    assert.equal(blockedSel.ok, false);
    assert.equal(blockedSel.code, 'READ_ONLY');
    assert.equal((await NX.checkSingleCourseCapacity(peCourse)).remaining, 4);
    NX.READ_ONLY_MODE = false;

    // 4. Verify enabling DIAG_EXPORT_ENABLED captures all 11 core read endpoints with ZERO PII
    NX.diag.clearDiagnostics();
    NX.DIAG_EXPORT_ENABLED = true;
    await NX.adapter.fetchBatches();
    await NX.adapter.fetchCampuses();
    await NX.adapter.fetchVolunteerSlots();
    await NX.adapter.fetchSelected();
    for (const cat of NX.adapter.categories) await NX.adapter.fetchCategory(cat.code);
    await NX.checkSingleCourseCapacity(peCourse);
    const report = NX.diag.buildReport();
    NX.DIAG_EXPORT_ENABLED = false;
    assert.equal(report.coverageSummary.unvisitedEndpoints.length, 0);
    assert.equal(report.endpoints['elective/testCourse.do#SYKC'].hasTcList, true);
    assert.equal(report.endpoints['elective/publicCourse.do#XGXK'].hasTcList, false);
    const reportStr = JSON.stringify(report);
    assert.equal(reportStr.includes(db.token), false);
    assert.equal(reportStr.includes('2234110001'), false);
    assert.equal(reportStr.includes('交小仙'), false);

    // 5. Manual pinned capacity check detects released seat, enforces cooldown, NEVER auto-submits
    const fullCourse = NX.getCourseById('20261-COMP2001-02');
    await NX.pinCourseForCheck(fullCourse);
    const check1 = await NX.manualRefreshPinned();
    assert.equal(check1.foundCount, 0);
    assert.equal((await NX.manualRefreshPinned()).throttled, true);

    await fetch(`${baseUrl}/mock/release-seat?tcid=20261-COMP2001-02`);
    const check2 = await NX.manualRefreshPinned({ bypassCooldown: true });
    assert.equal(check2.foundCount, 1);

    // 6. Direct select & drop in release mode works end-to-end (including studentstatus.do confirmation)
    const selRes = await NX.adapter.selectCourse(peCourse);
    assert.equal(selRes.ok, true);
    assert.equal((await NX.checkSingleCourseCapacity(peCourse)).remaining, 3);
    const dropRes = await NX.adapter.dropCourse(peCourse);
    assert.equal(dropRes.ok, true);
    assert.equal((await NX.checkSingleCourseCapacity(peCourse)).remaining, 4);

    // Round 1 pre-selection: courseResult.do omits XGXK, publicCourse.do syncs selected XGXK, shared XGXK queue enforced, direct select/drop works
    NX.setBatchContext('2026-2027-1-ROUND1', '01', '第一轮预选');
    await NX.adapter.enterBatch('2026-2027-1-ROUND1', '01');
    const r1Selected = await NX.adapter.fetchSelected();
    assert.equal(r1Selected.some(c => c.category === 'XGXK'), false, 'Mock Round 1 courseResult.do mirrors real XJTU omitting XGXK');
    const r1XgxkRows = await NX.adapter.fetchCategory('XGXK');
    const selXgxk = r1XgxkRows.find(c => c.id === '20261-GENE1021-01');
    assert.equal(selXgxk?.selected, true, 'publicCourse.do carries selected=true for chosen XGXK');
    assert.equal(selXgxk?.selectedRank, 1);
    NX.state.allCourses = [];
    NX.mergeCoursesIntoPool(r1Selected, { markSelected: true });
    NX.mergeCoursesIntoPool(r1XgxkRows, { selectedIds: new Set(r1Selected.map(c => c.id)) });
    assert.equal(NX.getCourseById('20261-GENE1021-01').selected, true, 'mergeCoursesIntoPool must preserve XGXK selected state');
    const xgxkOtherSlots = await NX.adapter.fetchCourseVolunteerSlots(NX.getCourseById('20261-GENE2044-01'), { force: true });
    assert.equal(xgxkOtherSlots.find(s => s.grade === '1')?.isUse, '1', 'Shared XGXK pool marks rank 1 used across different XGXK courses');

    const r1Tjkc = await NX.adapter.fetchCategory('TJKC');
    NX.mergeCoursesIntoPool(r1Tjkc, { selectedIds: new Set(r1Selected.map(c => c.id)) });
    const mathCourse = NX.getCourseById('20261-MATH1008-01');
    // Temporarily toggle optional diagnostic writeProbe recording to verify probe telemetry
    NX.DIAG_EXPORT_ENABLED = true;
    const r1Sel = await NX.adapter.selectCourse(mathCourse, 2);
    assert.equal(r1Sel.ok, true);
    assert.equal(r1Sel.msg, '添加选课志愿成功');
    const postProbeReport = NX.diag.buildReport();
    const rank2Probe = postProbeReport.writeProbes.find(p => p.action === 'select' && p.rank === '2');
    assert.ok(rank2Probe, 'Should record writeProbe for 2nd-volunteer selection');
    assert.equal(rank2Probe.inferredCountScope, 'first_volunteer_only');
    assert.deepEqual(Array.from(rank2Probe.allowedSlotGrades), ['1', '2', '3', '4', '5']);
    const r1Drop = await NX.adapter.dropCourse(mathCourse);
    assert.equal(r1Drop.ok, true);
    assert.equal(r1Drop.msg, '删除选课志愿成功');
    NX.DIAG_EXPORT_ENABLED = false;

    // Draft diff submission (drop + add; explicit unlock for changeVolunteer test)
    NX.CHANGE_VOLUNTEER_ENABLED = true;
    await NX.saveDraftByName('预选冲刺方案', [
      { ...r1Selected[0], selectedRank: 1 },
      mathCourse,
    ]);
    const promo = await NX.promoteDraft(0);
    assert.equal(promo.ok, true);
    const afterPromo = await NX.adapter.fetchSelected();
    assert.deepEqual(Array.from(afterPromo, c => c.id).sort(), ['20261-COMP2001-01', '20261-MATH1008-01']);

    // 7. Mock AI endpoint check
    const aiOut = await NX.requestAiJson({
      api: `${baseUrl}/mock/ai/v1`,
      apiFormat: 'chat_completions',
      apiUrlMode: 'auto',
      model: 'mock-gpt',
      token: 'sk-mock',
      systemPrompt: 'sys',
      userPrompt: '请推荐不冲突课程',
    });
    assert.ok(Array.isArray(aiOut.recommendations));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('Packager builds clean production Chrome/Edge (no gecko) & Firefox (with gecko) releases without native-observer.js', () => {
  assert.equal(isReadOnlyBuild, false);
  assert.equal(suffix, '');
  const chromeFiles = collectFiles('chrome');
  const firefoxFiles = collectFiles('firefox');
  const rels = chromeFiles.map(f => f.rel);
  assert.ok(rels.includes('manifest.json'));
  assert.ok(rels.includes('background.js'));
  assert.ok(rels.includes('options.html'));
  assert.ok(rels.includes('options.js'));
  assert.ok(rels.includes('PRIVACY.md'));
  assert.ok(rels.includes('src/diagnostics.js'));
  assert.ok(rels.includes('src/export.js'));
  assert.ok(rels.includes('THIRD_PARTY_NOTICES.md'));
  assert.ok(rels.includes('adapters/xjtu/client.js'));
  assert.equal(rels.includes('adapters/xjtu/native-observer.js'), false, 'Release zip must exclude debug native-observer.js');
  assert.ok(!rels.includes('src/data.js'));

  const chromeManifest = JSON.parse(chromeFiles.find(f => f.rel === 'manifest.json').buf.toString('utf8'));
  const firefoxManifest = JSON.parse(firefoxFiles.find(f => f.rel === 'manifest.json').buf.toString('utf8'));
  assert.equal(chromeManifest.browser_specific_settings, undefined, 'Chrome/Edge zip must strip Firefox gecko settings');
  assert.equal(chromeManifest.background?.service_worker, 'background.js', 'Chrome/Edge zip must use MV3 service_worker');
  assert.ok(firefoxManifest.browser_specific_settings?.gecko?.id, 'Firefox xpi must preserve gecko settings');
  assert.deepEqual(firefoxManifest.background, { scripts: ['background.js'] }, 'Firefox xpi must adapt background.scripts');

  const buf = buildZip(chromeFiles);
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  assert.equal(buf.readUInt32LE(buf.length - 22), 0x06054b50);
});
