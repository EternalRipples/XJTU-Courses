'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadNX() {
  const mem = {};
  const ctx = vm.createContext({
    window: { confirm: () => true },
    localStorage: {
      getItem: k => (k in mem ? mem[k] : null),
      setItem: (k, v) => { mem[k] = String(v); },
      removeItem: k => { delete mem[k]; },
    },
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

test('computeDraftDiff computes exact drops, volunteer rank adjustments, and new submissions on StandardCourse', () => {
  const NX = loadNX();
  const current = [
    { id: 'A', name: '高数', selectedRank: 1 },
    { id: 'B', name: '大物', selectedRank: 2 },
    { id: 'C', name: '退掉的课', selectedRank: 3 },
  ];
  const draft = [
    { id: 'A', name: '高数', selectedRank: 1 },
    { id: 'B', name: '大物', selectedRank: 1 },
    { id: 'D', name: '新选的课', selectedRank: 2 },
  ];

  const diffPre = NX.computeDraftDiff(draft, current, true);
  assert.deepEqual(Array.from(diffPre.toDrop, x => x.id), ['C']);
  assert.deepEqual(Array.from(diffPre.toAdjust, x => [x.course.id, x.from, x.to]), [['B', 2, 1]]);
  assert.deepEqual(Array.from(diffPre.toSubmit, x => x.id), ['D']);
  assert.deepEqual(Array.from(diffPre.unchanged, x => x.id), ['A']);

  const diffReal = NX.computeDraftDiff(draft, current, false);
  assert.equal(diffReal.toAdjust.length, 0);
  assert.deepEqual(Array.from(diffReal.unchanged, x => x.id).sort(), ['A', 'B']);
});

test('stageCart, JSON export/import roundtrip, and drafts persistence work cleanly', async () => {
  const NX = loadNX();
  NX.state.isPreselectPhase = true;
  const c1 = { id: 'TC1', courseCode: 'COMP1', name: '数据结构', teacher: '张伟', credits: 4, category: 'TJKC', campusId: '1', campusName: '兴庆校区', timeText: '1-16周 星期一 1-2节' };
  const c2 = { id: 'TC2', courseCode: 'COMP1', name: '数据结构', teacher: '李敏', credits: 4, category: 'TJKC', campusId: '1', campusName: '兴庆校区', timeText: '1-16周 星期二 1-2节' };
  NX.state.allCourses = [c1, c2];
  NX.rebuildCourseMap();

  assert.equal(await NX.addToStage('TC1'), true);
  assert.equal(await NX.addToStage('TC2'), true);
  assert.equal(NX.state.stageCart[0].selectedRank, 1);
  assert.equal(NX.state.stageCart[1].selectedRank, 2);
  assert.equal(await NX.addToStage('TC1'), false);

  const exported = NX.buildExportPayload(NX.state.stageCart, '测试方案');
  assert.equal(await NX.saveDraftByName('主力方案A', NX.state.stageCart), true);
  assert.equal(NX.state.savedDrafts.length, 1);

  NX.state.stageCart = [];
  const imp = await NX.importToStage(exported);
  assert.equal(imp.ok, true);
  assert.equal(imp.added, 2);
  assert.equal(NX.state.stageCart.length, 2);
});

test('favorites persist across reload by batchCode', async () => {
  const NX = loadNX();
  NX.state.batchCode = 'B1';
  await NX.loadFavorites('B1');
  await NX.setFavorite({ id: 'TC9', courseCode: 'C9', name: '量子力学', teacher: '王老师', credits: 3 }, true);
  assert.equal(NX.state.favorites.has('TC9'), true);

  NX.state.favorites.clear();
  await NX.loadFavorites('B1');
  assert.equal(NX.state.favorites.get('TC9').name, '量子力学');
});
