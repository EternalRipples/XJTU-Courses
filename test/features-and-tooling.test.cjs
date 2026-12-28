'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { compareDiagnosticReport, formatDiffReport } = require('../scripts/diff-diagnostic.cjs');

const ROOT = path.resolve(__dirname, '..');

function loadStack() {
  const ctx = vm.createContext({
    window: {},
    console,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    AbortController,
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
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx);
  }
  return ctx.NX;
}

test('XJTU 4-campus color badges and distance-aware adjacent cross-campus commute warnings', () => {
  const NX = loadStack();

  // 1. Distinct color themes for all 4 main XJTU campuses + real campus codes (4=苏州, 5=创新港校区)
  const styles = ['兴庆校区', '雁塔校区', '曲江校区', '创新港校区'].map(c => NX.campusStyleOf(c));
  const uniqueColors = new Set(styles.map(s => s.color));
  assert.equal(uniqueColors.size, 4, 'All 4 main XJTU campuses should have distinct color badges');
  assert.equal(NX.campusStyleOf('5').name, '创新港校区');
  assert.equal(NX.campusStyleOf('4').name, '苏州校区');

  // 2. Xingqing (7-8节 ends 18:00) -> iHarbor (9-10节 starts 19:10): 70 min gap < 90 min iHarbor threshold -> warned!
  const xqLateAfternoon = NX.adapter.normalizeCourse({
    teachingClassID: 'XQ78', courseName: '信号与系统', campus: '1', campusName: '兴庆校区',
    teachingPlace: '1-16周 星期二 7-8节 中2-1200',
  }, 'TJKC');
  const ihEvening = NX.adapter.normalizeCourse({
    teachingClassID: 'IH910', courseName: '智能传感实验', campus: '5', campusName: '创新港校区',
    teachingPlace: '1-16周 星期二 9-10节 涵英楼5-2010',
  }, 'TJKC');
  const ytEvening = NX.adapter.normalizeCourse({
    teachingClassID: 'YT910', courseName: '金融学导论', campus: '2', campusName: '雁塔校区',
    teachingPlace: '1-16周 星期二 9-10节 财经主楼201',
  }, 'FAWKC');
  const qjNext = NX.adapter.normalizeCourse({
    teachingClassID: 'QJ34', courseName: '航空航天概论', campus: '3', campusName: '曲江校区',
    teachingPlace: '1-16周 星期一 3-4节 曲江楼202',
  }, 'FANKC');
  const xqMorning = NX.adapter.normalizeCourse({
    teachingClassID: 'XQ12', courseName: '高等数学', campus: '1', campusName: '兴庆校区',
    teachingPlace: '1-16周 星期一 1-2节 中2-1200',
  }, 'TJKC');
  const ihNextEvenOnly = NX.adapter.normalizeCourse({
    teachingClassID: 'IH34E', courseName: '创新港双周研讨', campus: '5', campusName: '创新港校区',
    teachingPlace: '2-16周(双) 星期一 3-4节 涵英楼4-101',
  }, 'TJKC');
  const xqMorningOddOnly = NX.adapter.normalizeCourse({
    teachingClassID: 'XQ12O', courseName: '兴庆单周讨论', campus: '1', campusName: '兴庆校区',
    teachingPlace: '1-15周(单) 星期一 1-2节 主楼C-104',
  }, 'TJKC');

  const wIHarbor = NX.detectCrossCampusWarnings([xqLateAfternoon, ihEvening]);
  assert.equal(wIHarbor.length, 1);
  assert.equal(wIHarbor[0].gapMin, 70);
  assert.equal(wIHarbor[0].requiredGapMin, 90);
  assert.equal(wIHarbor[0].isAdjacentPeriod, true);

  // Urban <-> Urban (Xingqing -> Yanta) with 70 min gap >= 50 min should NOT false-alarm
  assert.equal(NX.detectCrossCampusWarnings([xqLateAfternoon, ytEvening]).length, 0);

  // Urban <-> Urban adjacent (Xingqing 1-2 -> Qujiang 3-4, 20 min gap < 50 min) MUST trigger warning
  const wUrban = NX.detectCrossCampusWarnings([xqMorning, qjNext]);
  assert.equal(wUrban.length, 1);
  assert.equal(wUrban[0].campusA, '兴庆校区');
  assert.equal(wUrban[0].campusB, '曲江校区');
  assert.equal(wUrban[0].gapMin, 20);
  assert.equal(wUrban[0].isAdjacentPeriod, true);

  // Non-overlapping odd vs even weeks across campuses must NOT trigger false warning
  assert.equal(NX.detectCrossCampusWarnings([xqMorningOddOnly, ihNextEvenOnly]).length, 0);
});

test('Local timetable export: RFC 5545 .ics calendar and PNG layout planner handle full, odd/even, split weeks & manual events', () => {
  const NX = loadStack();

  // Week segment decomposition
  assert.deepEqual(JSON.parse(JSON.stringify(NX.splitWeekSegments([1, 2, 3, 4]))), [{ startWeek: 1, count: 4, interval: 1 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(NX.splitWeekSegments([1, 3, 5, 7]))), [{ startWeek: 1, count: 4, interval: 2 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(NX.splitWeekSegments([1, 2, 3, 10, 11]))), [
    { startWeek: 1, count: 3, interval: 1 },
    { startWeek: 10, count: 2, interval: 1 },
  ]);

  const cFull = NX.adapter.normalizeCourse({
    teachingClassID: 'TC1', courseNumber: 'COMP2001', courseName: '数据结构与算法', teacherName: '张伟',
    credit: '4', campus: '1', campusName: '兴庆校区',
    teachingPlace: '1-16周 星期一 1-2节 中2-1200',
  }, 'TJKC');
  const cOdd = NX.adapter.normalizeCourse({
    teachingClassID: 'TC2', courseNumber: 'COMP2018', courseName: '操作系统原理', teacherName: '陈志远',
    credit: '3', campus: '5', campusName: '创新港校区',
    teachingPlace: '1-8周(单) 星期一 3-4节 涵英楼5-3012',
  }, 'FANKC');
  const cSplit = NX.adapter.normalizeCourse({
    teachingClassID: 'TC3', courseNumber: 'PHYS2009', courseName: '物理实验', teacherName: '吴迪',
    credit: '1.5', campus: '2', campusName: '雁塔校区',
    teachingPlace: '1-3,10-11周 星期四 5-6节 实验楼301',
  }, 'SYKC');

  const ics = NX.buildTimetableIcs([cFull, cOdd, cSplit], {
    label: '主力方案A',
    season: 'winter',
    termStartDate: '2026-09-07',
    manualEvents: [{ id: 'm1', name: '实验室组会', day: 5, begin: '19:00', end: '20:30', manual: true }],
  });

  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('TZID:Asia/Shanghai\r\n'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20260907T080000\r\n'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Shanghai:20260907T095000\r\n'));
  assert.ok(ics.includes('RRULE:FREQ=WEEKLY;COUNT=16\r\n'));
  assert.ok(ics.includes('RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=4\r\n'));
  assert.ok(ics.includes('RRULE:FREQ=WEEKLY;COUNT=3\r\n'));
  assert.ok(ics.includes('RRULE:FREQ=WEEKLY;COUNT=2\r\n'));
  assert.ok(ics.includes('[自定义] 实验室组会'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));

  // PNG export layout planner
  const layout = NX.planTimetableExportLayout([cFull, cOdd, cSplit], {
    season: 'winter',
    hideWeekends: true,
  });
  assert.deepEqual(Array.from(layout.daysShown), [1, 2, 3, 4, 5]);
  assert.equal(layout.blocks.length, 3);
  assert.equal(layout.campuses.length, 3);
  assert.equal(layout.campWarns.length, 1);
  assert.equal(layout.totalCredits, 8.5);
});

test('Graceful degradation isolates unexpected API schemas and component render throws without crashing', () => {
  const NX = loadStack();

  // 1. Unexpected API schema in SYKC returns [] gracefully and records degraded state
  const rows = NX.adapter.parseCatalogResponse({ code: '1', unknownPayload: { foo: 'bar' } }, 'SYKC');
  assert.deepEqual(Array.from(rows), []);
  assert.ok(NX.state.degradedModules['cat:SYKC']);
  assert.equal(NX.state.degradedModules['cat:SYKC'].kind, 'schema');

  // 2. Non-empty list with unrecognized ID keys also degrades gracefully
  const rows2 = NX.adapter.parseCatalogResponse({ code: '1', dataList: [{ weirdKey: 'abc' }] }, 'TJKC');
  assert.deepEqual(Array.from(rows2), []);
  assert.ok(NX.state.degradedModules['cat:TJKC']);

  // 3. safeRender isolates UI render exception into a calm fallback card; hides empty diagnostic button in release mode
  const fakeEl = { innerHTML: '' };
  const ret = NX.safeRender('timetable', fakeEl, () => {
    throw new Error('simulated crash with token=secret123456789');
  }, { title: '周课表预览' });
  assert.equal(ret, null);
  assert.match(fakeEl.innerHTML, /已隔离降级/);
  assert.doesNotMatch(fakeEl.innerHTML, /data-nx-open-diag="1"/, 'Release mode with DIAG_EXPORT_ENABLED=false must hide empty diagnostic export button');
  assert.match(fakeEl.innerHTML, /data-nx-collapse="1"/);
  assert.doesNotMatch(fakeEl.innerHTML, /secret123456789/);

  // When DIAG_EXPORT_ENABLED is enabled, diagnostic export button appears on degraded card
  NX.DIAG_EXPORT_ENABLED = true;
  const fakeDiagEl = { innerHTML: '' };
  NX.safeRender('timetable', fakeDiagEl, () => { throw new Error('boom'); }, { title: '周课表预览' });
  assert.match(fakeDiagEl.innerHTML, /data-nx-open-diag="1"/);
  NX.DIAG_EXPORT_ENABLED = false;
});

test('Diagnostic JSON auto-diff script accurately reports matched, missing, unknown, and type-mismatched fields', () => {
  const sampleReport = {
    meta: { app: 'XJTU Courses', version: 'v1.0.0-alpha-readonly', generatedAt: '2026-12-27T08:00:00Z' },
    pageEnvironment: {
      protocol: 'https:',
      hostname: 'webvpn.xjtu.edu.cn',
      pathTemplate: '/https/<WEBVPN_HEX_64>/xsxkapp/sys/xsxkapp/*default/index.do',
      hasWebvpnPrefix: true,
    },
    sessionStorageSchema: {
      available: true,
      token: { present: true, type: 'string', length: 64 },
      studentInfo: {
        present: true,
        schema: { code: 'string', name: 'string', campus: 'string', electiveBatch: 'string', extraStuFlag: 'boolean' },
      },
      currentBatch: { present: true, schema: { code: 'string', typeCode: 'string' } },
      currentCampus: { present: true, schema: { code: 'string', name: 'string' } },
    },
    endpoints: {
      'elective/testCourse.do#SYKC': {
        itemCount: 1,
        hasTcList: false,
        topLevelKeys: ['code', 'dataList'],
        courseItemKeys: ['teachingClassID', 'courseNumber', 'courseName', 'teacherName', 'credit', 'classCapacity', 'numberOfSelected', 'teachingPlace', 'xjtuNewLabTag'],
        tcItemKeys: [],
        samples: [{
          teachingClassID: 'LAB-01',
          courseNumber: 'PHYS101',
          courseName: '大学物理实验',
          teacherName: '李老师',
          credit: '1.5',
          classCapacity: '40',
          numberOfSelected: '20',
          teachingPlace: '3-14周 星期二 5-7节 仲英楼B-401',
          xjtuNewLabTag: 'A类实验',
        }],
      },
      'elective/publicCourse.do#XGXK': {
        itemCount: 1,
        hasTcList: false,
        topLevelKeys: ['code', 'dataList'],
        courseItemKeys: ['teachingClassID', 'courseNumber', 'courseName', 'teacherName', 'credit', 'classCapacity', 'numberOfSelected', 'teachingTimeList'],
        tcItemKeys: [],
        samples: [{
          teachingClassID: 'XG-01',
          courseNumber: 'GENE101',
          courseName: '通识课',
          teacherName: '王老师',
          credit: '2',
          classCapacity: '100',
          numberOfSelected: '80',
          teachingTimeList: 'unexpected-string-instead-of-array',
        }],
      },
      'elective/teachingclass/capacity.do': {
        itemCount: 1,
        hasTcList: false,
        topLevelKeys: ['code', 'data'],
        courseItemKeys: ['numberOfSelected', 'realSecondVolField'],
        tcItemKeys: [],
        samples: [{ numberOfSelected: '30', realSecondVolField: '12' }],
      },
    },
    errors: [],
  };

  const diff = compareDiagnosticReport(sampleReport);
  assert.equal(diff.webvpnCheck.prefixCompatible, true);

  // sessionStorage: electiveBatch was string instead of object, extraStuFlag is unknown
  assert.ok(diff.sessionDiff.typeMismatches.some(m => m.field === 'studentInfo.electiveBatch'));
  assert.ok(diff.sessionDiff.unknownKeys.includes('studentInfo.extraStuFlag'));

  // SYKC: flat hasTcList mismatch flagged, unknown field xjtuNewLabTag discovered, parser dry-run STILL succeeds
  const sykc = diff.endpointDiffs.find(e => e.endpoint === 'elective/testCourse.do#SYKC');
  assert.ok(sykc.typeMismatches.some(m => m.field === 'tcList'));
  assert.ok(sykc.unknownFields.includes('xjtuNewLabTag'));
  assert.equal(sykc.parserDryRun.ok, true);
  assert.equal(sykc.parserDryRun.parsedCourses, 1);

  // capacity.do: missing required classCapacity + unknown field realSecondVolField
  const cap = diff.endpointDiffs.find(e => e.endpoint === 'elective/teachingclass/capacity.do');
  assert.ok(cap.missingRequired.some(s => s.includes('classCapacity')));
  assert.ok(cap.unknownFields.includes('realSecondVolField'));

  // Formatted CLI report includes all 4 required categories
  const text = formatDiffReport(diff);
  assert.match(text, /匹配项/);
  assert.match(text, /缺失必填字段/);
  assert.match(text, /新增未知字段/);
  assert.match(text, /类型\/结构不符项/);
});

test('Manifest enforces least-privilege permissions and repository has zero local paths or leaked secrets', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

  // Permissions audit
  assert.deepEqual(manifest.permissions, ['activeTab', 'storage']);
  assert.equal(manifest.permissions.includes('unlimitedStorage'), false);
  assert.equal(manifest.permissions.includes('cookies'), false);
  assert.equal(manifest.permissions.includes('webRequest'), false);

  // Host permissions restricted strictly to XJTU domains
  assert.equal(manifest.host_permissions.includes('<all_urls>'), false);
  assert.equal(manifest.host_permissions.includes('https://api.github.com/*'), false);
  for (const h of manifest.host_permissions) {
    assert.match(h, /^https?:\/\/(?:xkfw|webvpn)\.xjtu\.edu\.cn\/\*$/);
  }
  assert.deepEqual(manifest.optional_host_permissions, ['https://*/*', 'http://127.0.0.1/*', 'http://localhost/*']);
  assert.equal(manifest.background?.service_worker, 'background.js');
  assert.equal(manifest.options_ui?.page, 'options.html');
  // Verify optional_host_permissions is genuinely wired to permissions.request + background proxy
  const bgSrc = fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8');
  const optSrc = fs.readFileSync(path.join(ROOT, 'options.js'), 'utf8');
  assert.match(bgSrc, /permissions\.contains/);
  assert.match(optSrc, /permissions\.request/);
  assert.match(optSrc, /permissions\.remove/);

  // web_accessible_resources must NOT expose to <all_urls>
  for (const war of manifest.web_accessible_resources || []) {
    assert.equal((war.matches || []).includes('<all_urls>'), false);
  }

  // Brand rename & Edge Store prerequisites audit
  assert.equal(manifest.name, 'XJTU Courses');
  assert.equal(manifest.short_name, 'XJTU Courses');
  const privacyTxt = fs.readFileSync(path.join(ROOT, 'PRIVACY.md'), 'utf8');
  assert.match(privacyTxt, /非官方/);
  assert.match(privacyTxt, /纯本地/);
  assert.match(privacyTxt, /API Key/);
  const noticesTxt = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  assert.match(noticesTxt, /smartThise\/NextTHUxk/);

  const readPngDims = relPath => {
    const buf = fs.readFileSync(path.join(ROOT, relPath));
    assert.equal(buf.readUInt32BE(0), 0x89504e47, `${relPath} must be valid PNG`);
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  };
  assert.deepEqual(readPngDims('docs/store/icon-300.png'), { width: 300, height: 300 });
  for (const shot of [
    'docs/screenshots/workbench-timetable.png',
    'docs/screenshots/workbench-dark-preselect.png',
    'docs/screenshots/workbench-stage-drafts.png',
  ]) {
    assert.deepEqual(readPngDims(shot), { width: 1280, height: 800 }, `${shot} must be 1280x800 PNG`);
  }

  // Repository hygiene & zero-legacy-name scan
  const scanExts = new Set(['.js', '.cjs', '.mjs', '.json', '.md', '.html', '.css', '.yml', '.yaml', '.py']);
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'dist' || e.name === 'node_modules' || e.name === '.git') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (scanExts.has(path.extname(e.name).toLowerCase()) || e.name === 'LICENSE') {
        const rel = path.relative(ROOT, full).replace(/\\/g, '/');
        if (rel === 'test/features-and-tooling.test.cjs') continue;
        const txt = fs.readFileSync(full, 'utf8');
        assert.equal(/[A-Za-z]:\\Users\\|\/Users\/|\/home\/[a-z]/i.test(txt), false, `${rel} must not contain local absolute paths`);
        assert.equal(/ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|sk-[A-Za-z0-9]{24,}/.test(txt), false, `${rel} must not contain hardcoded secrets`);
        assert.equal(/nextxjtuxk/i.test(txt), false, `${rel} must not contain legacy NextXJTUxk / nextxjtuxk naming`);
      }
    }
  };
  walk(ROOT);
});

test('Parser cleanly handles real XJTU double-section format like "第1节-第2节 西2东-342"', () => {
  const NX = loadStack();
  const c = NX.adapter.normalizeCourse({
    teachingClassID: '202620272COMP20082701',
    courseNumber: 'COMP200827',
    courseName: '大学计算机 - 数据分析',
    teacherName: '仇国巍',
    credit: '3',
    campus: '1',
    campusName: '兴庆校区',
    teachingPlace: '1-6周 星期二 第1节-第2节 西2东-342,7-16周 星期四 第5节-第6节 西2东-342',
  }, 'TJKC');

  assert.equal(c.location, '西2东-342');
  assert.doesNotMatch(c.location, /第2节|第6节/);
  assert.match(c.timeText, /第1节-第2节/);
  assert.match(c.timeText, /第5节-第6节/);

  const ranges = NX.scheduleRanges(c, 'winter');
  assert.equal(ranges.length, 2);
  assert.equal(ranges[0].day, 2);
  assert.equal(ranges[0].beginSec, 1);
  assert.equal(ranges[0].endSec, 2);
  assert.equal(ranges[0].end, 590);
  assert.equal(ranges[0].location, '西2东-342');
  assert.equal(ranges[1].day, 4);
  assert.equal(ranges[1].beginSec, 5);
  assert.equal(ranges[1].endSec, 6);
  assert.equal(ranges[1].location, '西2东-342');
});

test('Plan A course grouping aggregates parallel sections, auto-expands single-section courses, supports group filters, and preserves read-only locks', () => {
  const NX = loadStack();
  NX.state.isPreselectPhase = true;
  const sSingle = NX.adapter.normalizeCourse({
    teachingClassID: 'COMP-01', courseNumber: 'COMP200827', courseName: '大学计算机 - 数据分析',
    teacherName: '仇国巍', credit: '3', campus: '1', campusName: '兴庆校区',
    teachingPlace: '1-6周 星期二 第1节-第2节 西2东-342', classCapacity: 150, numberOfSelected: 0,
  }, 'TJKC');
  sSingle.selected = true;
  NX.state.allCourses = [sSingle];
  NX.invalidatePreview();

  const euro1 = NX.adapter.normalizeCourse({
    teachingClassID: 'ENGL-01', courseNumber: 'ENGL201512', courseName: '欧洲文化渊源',
    teacherName: '邱鹏', credit: '2', campus: '1', campusName: '兴庆校区',
    teachingPlace: '1-16周 星期一 1-2节 外文楼A-601', classCapacity: 28, numberOfSelected: 0, numberOfFirstVolunteer: 26,
  }, 'TJKC');
  const euro2 = NX.adapter.normalizeCourse({
    teachingClassID: 'ENGL-02', courseNumber: 'ENGL201512', courseName: '欧洲文化渊源',
    teacherName: '李梅', credit: '2', campus: '1', campusName: '兴庆校区',
    teachingPlace: '1-16周 星期二 1-2节 外文楼B-305', classCapacity: 28, numberOfSelected: 0, numberOfFirstVolunteer: 34, // conflicts with sSingle & 1st-vol oversubscribed
  }, 'TJKC');
  const euro3 = NX.adapter.normalizeCourse({
    teachingClassID: 'ENGL-03', courseNumber: 'ENGL201512', courseName: '欧洲文化渊源',
    teacherName: '陈曦', credit: '2', campus: '1', campusName: '兴庆校区',
    teachingPlace: '1-16周 星期四 3-4节 外文楼A-402', classCapacity: 28, numberOfSelected: 0, numberOfFirstVolunteer: 14,
  }, 'TJKC');

  const ctx = { favSet: new Set(), stageSet: new Set(['ENGL-01']), pinSet: new Set() };
  const groups = NX.groupCoursesByCourse([sSingle, euro1, euro2, euro3], ctx);
  assert.equal(groups.length, 2);

  // Single-section group
  assert.equal(groups[0].singleSection, true);
  assert.equal(groups[0].sectionCount, 1);
  const singleHtml = NX.courseGroupHtml(groups[0], ctx);
  assert.match(singleHtml, /nx-sec-row/);
  assert.doesNotMatch(singleHtml, /data-toggle-group/);

  // Multi-section group (collapsed by default)
  const gEuro = groups[1];
  assert.equal(gEuro.singleSection, false);
  assert.equal(gEuro.sectionCount, 3);
  assert.equal(gEuro.availableCount, 2);
  assert.equal(gEuro.conflictCount, 1);
  assert.equal(gEuro.noConflictCount, 2);
  assert.equal(gEuro.stagedCount, 1);
  assert.deepEqual(Array.from(gEuro.days), [1, 2, 4]);

  const collapsedHtml = NX.courseGroupHtml(gEuro, ctx);
  assert.match(collapsedHtml, /展开 3 班/);
  assert.match(collapsedHtml, /2\/3 班未超容/);
  assert.doesNotMatch(collapsedHtml, /nx-sec-row/);

  // Expanded with group mini-filter hideConflict=true hides ENGL-02, shows active 填报志愿 + real 已报 count
  NX.state.expandedCourses.add(gEuro.key);
  NX.state.groupFilters[gEuro.key] = { hideConflict: true, availOnly: false };
  const expandedHtml = NX.courseGroupHtml(gEuro, ctx);
  assert.match(expandedHtml, /收起 3 班/);
  assert.match(expandedHtml, /ENGL-01/);
  assert.match(expandedHtml, /ENGL-03/);
  assert.doesNotMatch(expandedHtml, /ENGL-02/);
  assert.match(expandedHtml, /1志已报 26\/28/);
  assert.match(expandedHtml, />填报志愿<\/button>/);
  assert.doesNotMatch(expandedHtml, /填报志愿 \(只读\)/);

  // Verify READ_ONLY_MODE=true toggle still locks UI buttons cleanly
  NX.READ_ONLY_MODE = true;
  const roHtml = NX.courseGroupHtml(gEuro, ctx);
  assert.match(roHtml, /填报志愿 \(只读\)/);
  assert.match(roHtml, /disabled aria-disabled="true"/);
  NX.READ_ONLY_MODE = false;

  // Smart sort-to-flat coordination
  NX.state.listViewMode = 'grouped';
  const sw1 = NX.syncViewModeForSort('rem_desc');
  assert.equal(sw1.changed, true);
  assert.equal(NX.state.listViewMode, 'flat');
  const sw2 = NX.syncViewModeForSort('');
  assert.equal(sw2.changed, true);
  assert.equal(NX.state.listViewMode, 'grouped');

  // If user manually stays in flat mode, resetting sort should NOT force back to grouped
  NX.state.listViewMode = 'flat';
  NX.state._autoFlatFromSort = false;
  const sw3 = NX.syncViewModeForSort('');
  assert.equal(sw3.changed, false);
  assert.equal(NX.state.listViewMode, 'flat');

  // Pre-selection mode exposes compact refresh-count button in both grouped row & flat card
  assert.match(expandedHtml, /data-act="cap"/);
  assert.match(NX.cardHtml(euro1, ctx), /data-act="cap"/);
  assert.match(NX.cardHtml(euro2, ctx), /1志超容 34\/28/);
});

test('Real XJTU diagnostic calibrations: isChoose, extInfo/showContents, display* flags, dataList:null, building dedup, and student profile PII scrub', () => {
  const NX = loadStack();

  // 1. dataList: null (closed FANKC/FAWKC) returns [] cleanly without setting degraded error
  const emptyRows = NX.adapter.parseCatalogResponse({ code: '1', dataList: null, totalCount: null, msg: 'success' }, 'FANKC');
  assert.deepEqual(Array.from(emptyRows), []);
  assert.equal(NX.state.degradedModules['cat:FANKC'], undefined);

  // 2. Closed SYKC returning { code: '0', logId, msg } marks unavailable rather than schema crash
  const sykcRows = NX.adapter.parseCatalogResponse({ code: '0', logId: 'abc', msg: '未开放实验选课' }, 'SYKC');
  assert.deepEqual(Array.from(sykcRows), []);
  assert.equal(NX.state.degradedModules['cat:SYKC'].kind, 'unavailable');

  // 3. Real TJKC/TYKC/XGXK fields: isChoose, extInfo, showContents, courseSection, limitGender, duplicate building name
  const euro = NX.adapter.normalizeCourse({
    teachingClassID: '202620272ENGL20151201',
    courseNumber: 'ENGL201512',
    courseName: '欧洲文化渊源',
    teacherName: '邱鹄',
    teachingPlace: '1-16周 星期一 1-2节外文楼A 外文楼A-601',
    isChoose: '1',
    campus: '1',
    campusName: '兴庆校区',
  }, 'TJKC');
  assert.equal(euro.selected, true);
  assert.equal(euro.location, '外文楼A-601');

  const pe = NX.adapter.normalizeCourse({
    teachingClassID: '202620272PHED10915033',
    courseNumber: 'PHED109150',
    courseName: '体育-2',
    sportName: '校运动队Ⅱ',
    extInfo: '本课程是为校运动队开设，普通学生请勿选课。',
    limitGender: '1',
    campus: '1',
  }, 'TYKC');
  assert.equal(pe.name, '体育-2-校运动队Ⅱ');
  assert.match(pe.remark, /校运动队开设/);
  assert.match(pe.remark, /限性别选课/);

  const xgxk = NX.adapter.normalizeCourse({
    teachingClassID: '202620272CORE10010101',
    courseName: '制造与社会发展',
    showContents: '扩容电话：029-82668858',
    courseSection: '科学探索与技术创新',
    examTypeName: '考查',
    campus: '1',
  }, 'XGXK');
  assert.match(xgxk.remark, /扩容电话/);
  assert.match(xgxk.remark, /科学探索与技术创新/);

  // 4. Batch display* switches extracted properly
  const enabled = NX._xjtu.extractEnabledCategories({
    displayTJKC: '1', displayFANKC: '0', displayFAWKC: '0', displayXGXK: '1', displayTYKC: '1', displaySYKC: '0',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(enabled)), {
    TJKC: true, FANKC: false, FAWKC: false, XGXK: true, TYKC: true, SYKC: false,
  });

  // 5. student/{studentCode}.do diagnostic sample strips schoolClassName / departmentName / collegeName
  NX.diag.clearDiagnostics();
  NX.diag.recordApiResponse('student/{studentCode}.do', {
    code: '1',
    data: {
      code: '2264110001',
      name: '张同学',
      schoolClassName: '材料国卓2601',
      departmentName: '0209材料科学与工程（国卓班）',
      collegeName: '材料科学与工程学院',
      majorTrainingCode: 'abc123',
      campus: '1',
      electiveBatchList: [{ code: 'b1', typeCode: '01', canSelect: '1', name: '第一轮' }],
    },
  });
  const repStr = JSON.stringify(NX.diag.buildReport());
  assert.equal(repStr.includes('材料国卓2601'), false);
  assert.equal(repStr.includes('0209材料科学与工程'), false);
  assert.equal(repStr.includes('材料科学与工程学院'), false);
  assert.equal(repStr.includes('abc123'), false);
});

test('Gap #1-4 enhancements: dead review links removed, rich XJTU metadata badges, credit/section analytics, and per-course volunteer isUse dimming', () => {
  const NX = loadStack();
  NX.state.isPreselectPhase = true;
  NX.state.creditProfile = { totalRequired: 155, earned: 84, remaining: 71 };

  // 1. Enriched XJTU course metadata parsing (examTime, examType, language, prerequisites, genderQuota, waitlist, section, serverConflict)
  const richCourse = NX.adapter.normalizeCourse({
    teachingClassID: '202620272CORE10010101',
    courseNumber: 'CORE100101',
    courseName: '制造与社会发展',
    teacherName: '李兵',
    credit: '2',
    campus: '1',
    campusName: '兴庆校区',
    courseSection: '科学探索与技术创新',
    examTypeName: '考查',
    examTime: '第17周 周三 14:00-16:00',
    courselanguage: '双语教学',
    teachingMethod: '面授讲课',
    preCourseName: '工程图学',
    preCourseMustPass: '1',
    limitGender: '1',
    capacityOfMale: '30',
    numberOfMale: '12',
    capacityOfFemale: '30',
    numberOfFemale: '18',
    isCanAlternate: '1',
    alternateCapacity: '10',
    classCapacity: '120',
    numberOfSelected: '0',
    numberOfFirstVolunteer: '19',
    teachingPlace: '1-8周 星期一 9-10节 主楼C-206',
  }, 'XGXK');

  assert.equal(richCourse.section, '科学探索与技术创新');
  assert.equal(richCourse.examType, '考查');
  assert.equal(richCourse.examTime, '第17周 周三 14:00-16:00');
  assert.equal(richCourse.language, '双语教学');
  assert.deepEqual(Array.from(richCourse.prerequisites), ['工程图学（需通过）']);
  assert.equal(richCourse.genderQuota.limited, true);
  assert.equal(richCourse.genderQuota.maleCap, 30);
  assert.equal(richCourse.waitlist.enabled, true);
  assert.equal(richCourse.waitlist.capacity, 10);

  // Card HTML displays rich badges and ZERO dead 评课社区 links
  const ctx = { favSet: new Set(), stageSet: new Set(), pinSet: new Set() };
  const cardHtml = NX.cardHtml(richCourse, ctx);
  assert.match(cardHtml, /科学探索与技术创新/);
  assert.match(cardHtml, /双语教学/);
  assert.match(cardHtml, /先修：工程图学（需通过）/);
  assert.match(cardHtml, /限性别/);
  assert.match(cardHtml, /可候补\(10席\)/);
  assert.doesNotMatch(cardHtml, /评课社区|xjtu\.app/);

  // 2. Credit & General-Education section analytics
  const selReq = NX.adapter.normalizeCourse({
    teachingClassID: 'COMP-01', courseNumber: 'COMP2001', courseName: '数据结构',
    credit: '4', campus: '1', classCapacity: '100', numberOfSelected: '0', numberOfFirstVolunteer: '40',
    isChoose: '1', chooseVolunteer: '1',
  }, 'TJKC');
  const stageXgxk = { ...richCourse, selected: false };
  NX.state.allCourses = [selReq, stageXgxk];
  NX.state.stageCart = [NX.snapshotCourseForStage(stageXgxk, 1)];
  const an = NX.computeCreditAnalytics();
  assert.equal(an.selectedTotal, 4);
  assert.equal(an.stageExtraTotal, 2);
  assert.equal(an.previewTotal, 6);
  assert.equal(an.creditProfile.totalRequired, 155);
  assert.equal(an.sections.length, 1);
  assert.equal(an.sections[0].name, '科学探索与技术创新');
  assert.equal(an.sections[0].stageExtraCredits, 2);

  // 3. Per-course volunteer dropdown dims locally-used sibling rank AND server isUse/disallowed ranks
  const siblingSec2 = NX.adapter.normalizeCourse({
    teachingClassID: 'COMP-02', courseNumber: 'COMP2001', courseName: '数据结构',
    credit: '4', campus: '1', classCapacity: '100', numberOfSelected: '0', numberOfFirstVolunteer: '55',
  }, 'TJKC');
  NX.state.allCourses.push(siblingSec2);
  // Server says only grades 1..3 are allowed and grade 2 is marked isUse='1'
  NX.state.courseVolunteerCache['COMP-02'] = {
    ts: Date.now(),
    slots: [
      { grade: '1', name: '第一志愿', isUse: null },
      { grade: '2', name: '第二志愿', isUse: '1' },
      { grade: '3', name: '第三志愿', isUse: null },
    ],
  };
  const volOpts = NX.getCourseVolunteerOptions(siblingSec2);
  assert.equal(volOpts[0].disabled, true, 'Rank 1 used locally by COMP-01 must be disabled');
  assert.equal(volOpts[1].disabled, true, 'Rank 2 marked isUse=1 by server must be disabled');
  assert.equal(volOpts[2].disabled, false, 'Rank 3 must remain selectable');
  assert.equal(volOpts[3].disabled, true, 'Rank 4 absent from server allowed list must be disabled');

  const selHtml = NX.buildVolunteerSelectHtml(siblingSec2);
  assert.match(selHtml, /value="1" disabled>第一志愿 \(已占用\)/);
  assert.match(selHtml, /value="2" disabled>第二志愿 \(已占用\)/);
  assert.match(selHtml, /value="3" selected>第三志愿<\/option>/);
  assert.match(selHtml, /value="4" disabled>第四志愿 \(本课不可选\)/);
});

test('Live Round 1 fixes: XGXK isChoose preserved, shared XGXK volunteer pool, same-course credit dedup, zero self-conflicts & primary-only timetable', async () => {
  const NX = loadStack();
  NX.state.isPreselectPhase = true;

  // 1. Selected XGXK courses returned by publicCourse.do with isChoose="1" must NOT be wiped by courseResult.do selectedIds!
  const xgxk1 = NX.adapter.normalizeCourse({
    teachingClassID: '202620272CORE10010101',
    courseNumber: 'CORE100101',
    courseName: '制造与社会发展',
    teacherName: '李兵',
    credit: '2',
    campus: '1',
    campusName: '兴庆校区',
    isChoose: '1',
    chooseVolunteer: '1',
    classCapacity: '120',
    numberOfSelected: '0',
    numberOfFirstVolunteer: '38',
    teachingPlace: '1-8周 星期一 9-10节 主楼C-206',
  }, 'XGXK');
  const xgxk2 = NX.adapter.normalizeCourse({
    teachingClassID: '202620272GNED10026002',
    courseNumber: 'GNED100260',
    courseName: '科学视野中的科幻小说《三体》导读',
    teacherName: '侯高阳',
    credit: '1',
    campus: '1',
    campusName: '兴庆校区',
    chooseVolunteer: '2',
    classCapacity: '60',
    numberOfSelected: '0',
    numberOfFirstVolunteer: '28',
    teachingPlace: '9-16周 星期一 7-8节 主楼A-402',
  }, 'XGXK');
  const xgxk3 = NX.adapter.normalizeCourse({
    teachingClassID: '202620272CORE10010201',
    courseNumber: 'CORE100102',
    courseName: '3D打印.材料之光',
    teacherName: '孙琨',
    credit: '2',
    campus: '1',
    campusName: '兴庆校区',
    isChoose: null,
    chooseVolunteer: null,
    classCapacity: '50',
    numberOfSelected: '0',
    numberOfFirstVolunteer: '15',
    teachingPlace: '1-8周 星期二 9-10节 西2西-317',
  }, 'XGXK');

  // Simulate courseResult.do only returning TJKC IDs (empty set for XGXK)
  NX.mergeCoursesIntoPool([xgxk1, xgxk2, xgxk3], { selectedIds: new Set(['TJKC-OTHER']) });
  assert.equal(NX.getCourseById('202620272CORE10010101').selected, true);
  assert.equal(NX.getCourseById('202620272CORE10010101').selectedRank, 1);
  assert.equal(NX.getCourseById('202620272GNED10026002').selected, true);
  assert.equal(NX.getCourseById('202620272GNED10026002').selectedRank, 2);
  assert.equal(NX.getCourseById('202620272CORE10010201').selected, false);

  // 2. Shared XGXK volunteer queue: 3D打印 (different courseCode!) sees ranks 1 & 2 disabled with occupying course names
  const xgxk3Opts = NX.getCourseVolunteerOptions(NX.getCourseById('202620272CORE10010201'));
  assert.equal(xgxk3Opts[0].disabled, true);
  assert.match(xgxk3Opts[0].reason, /制造与社会发展/);
  assert.equal(xgxk3Opts[1].disabled, true);
  assert.match(xgxk3Opts[1].reason, /科学视野/);
  assert.equal(xgxk3Opts[2].disabled, false);
  const xgxk3Html = NX.buildVolunteerSelectHtml(NX.getCourseById('202620272CORE10010201'));
  assert.match(xgxk3Html, /value="3" selected>第三志愿<\/option>/);

  // 3. Same-course multi-volunteer sections (e.g. 高等数学 5 volunteers) must NOT double-count credits or self-conflict
  const mathV1 = NX.adapter.normalizeCourse({
    teachingClassID: 'MATH-01', courseNumber: 'MATH1001', courseName: '高等数学', teacherName: '王老师',
    credit: '5', campus: '1', campusName: '兴庆校区', teachingPlace: '1-16周 星期一 3-4节 中2-1200',
    isChoose: '1', chooseVolunteer: '1',
  }, 'TJKC');
  const mathV2 = NX.adapter.normalizeCourse({
    teachingClassID: 'MATH-02', courseNumber: 'MATH1001', courseName: '高等数学', teacherName: '李老师',
    credit: '5', campus: '1', campusName: '兴庆校区', teachingPlace: '1-16周 星期一 3-4节 中2-1201',
    isChoose: '1', chooseVolunteer: '2',
  }, 'TJKC');
  const mathV3 = NX.adapter.normalizeCourse({
    teachingClassID: 'MATH-03', courseNumber: 'MATH1001', courseName: '高等数学', teacherName: '赵老师',
    credit: '5', campus: '5', campusName: '创新港校区', teachingPlace: '1-16周 星期一 5-6节 涵英楼5-201',
    isChoose: '1', chooseVolunteer: '3',
  }, 'TJKC');
  NX.mergeCoursesIntoPool([mathV1, mathV2, mathV3], { markSelected: true });
  const selAll = NX.syncSelectedFromPool();

  // Credit dedup: MATH1001 (5) + CORE100101 (2) + GNED100260 (1) = 8 credits (NOT 18!), 3 unique courses (5 sections)
  const load = NX.summarizeCourseLoad(selAll);
  assert.equal(load.uniqueCourseCount, 3);
  assert.equal(load.sectionCount, 5);
  assert.equal(load.credits, 8);
  assert.equal(NX.formatCourseLoadText(selAll, '已选'), '已选 3 门课 (5 志愿) · 8 学分');

  // computeCreditAnalytics also deduplicates credits by courseCode
  const an = NX.computeCreditAnalytics(selAll, [], NX.state.allCourses);
  assert.equal(an.selectedTotal, 8);

  // Zero self-conflicts and zero self cross-campus warnings among sibling sections of MATH1001
  assert.equal(NX.detectConflicts([mathV1, mathV2, mathV3]).length, 0);
  assert.equal(NX.detectCrossCampusWarnings([mathV1, mathV3]).length, 0);

  // Primary-only timetable collapses 3 MATH1001 volunteers into 1 block (Rank 1) with _backupCount=2
  NX.state.ttPrimaryOnly = true;
  const dispPrimary = NX.getTimetableDisplayCourses(selAll);
  assert.equal(dispPrimary.hasMultiVol, true);
  assert.equal(dispPrimary.isPrimaryOnly, true);
  assert.equal(dispPrimary.courses.length, 3);
  const mathPrimary = dispPrimary.courses.find(c => c.courseCode === 'MATH1001');
  assert.equal(mathPrimary.id, 'MATH-01');
  assert.equal(mathPrimary._backupCount, 2);

  // Candidate course on Mon 5-6 does NOT conflict in primary-only mode (mathV3 is backup), DOES conflict in all-volunteers mode
  const otherMon56 = NX.adapter.normalizeCourse({
    teachingClassID: 'OTHER-01', courseNumber: 'PHYS1001', courseName: '大学物理', teacherName: '周老师',
    credit: '4', campus: '1', campusName: '兴庆校区', teachingPlace: '1-16周 星期一 5-6节 中3-1300',
  }, 'TJKC');
  NX.invalidatePreview();
  assert.equal(NX.findPreviewConflicts(otherMon56).length, 0);
  NX.state.ttPrimaryOnly = false;
  NX.invalidatePreview();
  assert.equal(NX.findPreviewConflicts(otherMon56).length, 1);

  // 4. Read-after-write protection: refreshSelected keeps justSelected XGXK / lagged TJKC on timetable & drops justDroppedId cleanly
  NX.adapter.fetchSelected = async () => [mathV1]; // simulates courseResult.do omitting XGXK and lagging on newly selected course
  const justAddedXgxk = NX.getCourseById('202620272CORE10010201');
  justAddedXgxk.selected = true;
  justAddedXgxk.selectedRank = 3;
  const afterSel = await NX.refreshSelected({ justSelected: { id: justAddedXgxk.id, rank: 3 } });
  assert.ok(afterSel.some(c => c.id === justAddedXgxk.id), 'Newly selected XGXK course must stay visible on timetable after refreshSelected');
  assert.ok(afterSel.some(c => c.id === '202620272CORE10010101'), 'Existing selected XGXK course must not be wiped');

  justAddedXgxk.selected = false;
  justAddedXgxk.selectedRank = null;
  const afterDrop = await NX.refreshSelected({ justDroppedId: justAddedXgxk.id });
  assert.equal(afterDrop.some(c => c.id === justAddedXgxk.id), false, 'Dropped XGXK course must disappear from timetable');
});
