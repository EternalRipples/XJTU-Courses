'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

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
    'adapters/xjtu/constants.js',
    'adapters/xjtu/parser.js',
    'adapters/xjtu/client.js',
    'adapters/xjtu/index.js',
    'src/probability.js',
    'src/state.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), ctx);
  }
  return ctx.NX;
}

test('parseWeekSet distinguishes odd/even weeks and split ranges accurately', () => {
  const NX = loadStack();
  const odd = NX.adapter.parseWeekSet('1-8周(单)');
  const even = NX.adapter.parseWeekSet('2-16周(双)');
  const firstHalf = NX.adapter.parseWeekSet('1-8周');
  const secondHalf = NX.adapter.parseWeekSet('9-16周');
  const split = NX.adapter.parseWeekSet('1-3,10-11周');

  assert.deepEqual([...odd], [1, 3, 5, 7]);
  assert.deepEqual([...even], [2, 4, 6, 8, 10, 12, 14, 16]);
  assert.equal(NX.weeksOverlap(odd, even), false);
  assert.equal(NX.weeksOverlap(firstHalf, secondHalf), false);
  assert.equal(NX.weeksOverlap(firstHalf, odd), true);
  assert.deepEqual([...split], [1, 2, 3, 10, 11]);
  assert.equal(NX.weeksOverlap(split, secondHalf), true);
});

test('scheduleRanges parses XJTU teachingPlace and teachingTimeList across winter/summer seasons via adapter', () => {
  const NX = loadStack();
  const courseA = NX.adapter.normalizeCourse({
    teachingClassID: 'A',
    courseName: '数据结构与算法',
    campus: '1',
    campusName: '兴庆校区',
    teachingPlace: '1-16周 星期一 1-2节 中2-1200,1-16周 星期三 5-6节 中2-1200',
  }, 'TJKC');

  const winterRanges = NX.scheduleRanges(courseA, 'winter');
  const summerRanges = NX.scheduleRanges(courseA, 'summer');
  assert.equal(winterRanges.length, 2);
  assert.equal(winterRanges[0].day, 1);
  assert.equal(winterRanges[0].begin, 480);
  assert.equal(winterRanges[0].end, 590);
  assert.equal(winterRanges[1].day, 3);
  assert.equal(winterRanges[1].begin, 840);
  assert.equal(summerRanges[1].begin, 870);

  const xgxk = NX.adapter.normalizeCourse({
    teachingClassID: 'G1',
    courseName: '西迁精神与交大校史',
    campus: '1',
    campusName: '兴庆校区',
    teachingTimeList: [{ weekName: '1-16周', dayOfWeek: '4', beginSection: '9', endSection: '10', teachingPlace: '宪梓堂102' }],
  }, 'XGXK');
  const gRanges = NX.scheduleRanges(xgxk, 'winter');
  assert.equal(gRanges.length, 1);
  assert.equal(gRanges[0].day, 4);
  assert.equal(gRanges[0].slot, '9-10节');
  assert.equal(gRanges[0].location, '宪梓堂102');
});

test('detectConflicts respects week parity and detects true overlaps + custom manual events', () => {
  const NX = loadStack();
  const osCourse = NX.adapter.normalizeCourse({ teachingClassID: 'OS', courseName: '操作系统', campus: '1', campusName: '兴庆校区', teachingPlace: '1-8周(单) 星期三 5-6节 主楼D-206' }, 'FANKC');
  const dbCourse = NX.adapter.normalizeCourse({ teachingClassID: 'DB', courseName: '数据库', campus: '1', campusName: '兴庆校区', teachingPlace: '2-16周(双) 星期三 5-6节 主楼B-102' }, 'FANKC');
  const conflictCourse = NX.adapter.normalizeCourse({ teachingClassID: 'CF', courseName: '编译原理', campus: '1', campusName: '兴庆校区', teachingPlace: '1-16周 星期三 5-6节 中2-1200' }, 'FANKC');

  assert.equal(NX.detectConflicts([osCourse, dbCourse]).length, 0);
  const conf = NX.detectConflicts([osCourse, conflictCourse]);
  assert.equal(conf.length, 1);
  assert.equal(conf[0].day, '周三');

  NX.state.manualEvents = [{ id: 'm1', name: '实验室组会', day: 3, begin: '14:30', end: '16:00', manual: true }];
  assert.equal(NX.detectConflicts([osCourse]).length, 1);
});

test('detectCrossCampusWarnings flags tight Xingqing <-> iHarbor commutes but ignores same campus or large gaps', () => {
  const NX = loadStack();
  const xqMorning = NX.adapter.normalizeCourse({ teachingClassID: 'C1', courseName: '数据结构', campus: '1', campusName: '兴庆校区', teachingPlace: '1-16周 星期一 1-2节 中2-1200' }, 'TJKC');
  const ihNext = NX.adapter.normalizeCourse({ teachingClassID: 'C2', courseName: '智能机器人导论', campus: '5', campusName: '创新港校区', teachingPlace: '1-16周 星期一 3-4节 涵英楼5-3012' }, 'TJKC');
  const xqNext = NX.adapter.normalizeCourse({ teachingClassID: 'C3', courseName: '大学物理', campus: '1', campusName: '兴庆校区', teachingPlace: '1-16周 星期一 3-4节 教二-1400' }, 'TJKC');
  const ihAfternoon = NX.adapter.normalizeCourse({ teachingClassID: 'C4', courseName: '机器人实验', campus: '5', campusName: '创新港校区', teachingPlace: '1-16周 星期一 5-6节 涵英楼5-3012' }, 'TJKC');

  const warnings = NX.detectCrossCampusWarnings([xqMorning, ihNext]);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].gapMin, 20);
  assert.equal(warnings[0].campusA, '兴庆校区');
  assert.equal(warnings[0].campusB, '创新港校区');

  assert.equal(NX.detectCrossCampusWarnings([xqMorning, xqNext]).length, 0);
  assert.equal(NX.detectCrossCampusWarnings([xqMorning, ihAfternoon]).length, 0);
});
