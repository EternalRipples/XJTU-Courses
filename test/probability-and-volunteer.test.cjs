'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadNX() {
  const ctx = vm.createContext({ window: {}, console, setTimeout, clearTimeout });
  for (const rel of ['src/config.js', 'src/probability.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), ctx);
  }
  return ctx.NX;
}

test('calcProb computes 5-tier cascading probabilities on StandardCourse including applicant rank transfers', () => {
  const NX = loadNX();
  const c = { id: 'TC1', capacity: 100, enrolled: 160, volunteers: [80, 40, 20, 10, 10] };
  assert.equal(NX.calcProb(c, 1).prob, 1);
  assert.equal(NX.calcProb(c, 2).prob, 0.5);
  assert.equal(NX.calcProb(c, 3).prob, 0);

  const moved = NX.calcProb(c, 2, 1);
  assert.ok(Math.abs(moved.prob - 21 / 41) < 1e-12);

  const partial = { id: 'TC2', capacity: 50, enrolled: 80, volunteers: [30, null, null, null, null] };
  assert.equal(NX.calcProb(partial, 1).prob, 1);
  const t2 = NX.calcProb(partial, 2);
  assert.equal(t2.estimated, true);
  assert.ok(Math.abs(t2.prob - 20 / 50) < 1e-12);
});

test('volunteerPlan maximizes multi-section admission probability and respects volunteerLocks', () => {
  const NX = loadNX();
  const secA = { id: 'A', courseCode: 'COMP2001', name: '数据结构', teacher: '张伟', capacity: 40, enrolled: 80, volunteers: [40, 40, 0, 0, 0], selectedRank: 2 };
  const secB = { id: 'B', courseCode: 'COMP2001', name: '数据结构', teacher: '李敏', capacity: 40, enrolled: 80, volunteers: [60, 20, 0, 0, 0], selectedRank: 1 };

  const plan = NX.volunteerPlan([secA, secB]);
  assert.ok(plan.best > plan.current + 0.25);
  assert.equal(plan.changes.length, 2);
  const toMap = Object.fromEntries(plan.changes.map(c => [c.id, c.to]));
  assert.equal(toMap.A, 1);
  assert.equal(toMap.B, 2);

  const lockedPlan = NX.volunteerPlan([secA, secB], { locks: new Set(['B']) });
  assert.equal(lockedPlan.changes.length, 0);
  assert.ok(Math.abs(lockedPlan.best - lockedPlan.current) < 1e-12);

  // Pre-assigned course with selectedRank=null must NOT abort optimizer for other eligible courses
  const preAssigned = { id: 'PRE', courseCode: 'MARX1001', name: '置入必修', capacity: 120, enrolled: 0, volunteers: [0, 0, 0, 0, 0], selectedRank: null };
  const mixedPlan = NX.volunteerPlan([secA, secB, preAssigned]);
  assert.equal(mixedPlan.missing.length, 1);
  assert.ok(mixedPlan.best > mixedPlan.current + 0.25);
  assert.equal(mixedPlan.changes.length, 2);
});

test('Real XJTU Round 1 pre-selection: occupancyOf & calcProb handle numberOfSelected=0 with first-volunteer-only data accurately', () => {
  const NX = loadNX();
  NX.state.isPreselectPhase = true;

  // 1. Real course: 制造与社会发展 (cap 120, enrolled 0, v1 19) -> NOT bogus 120/120!
  const loose = { id: 'CORE10010101', capacity: 120, enrolled: 0, volunteers: [19, null, null, null, null] };
  const occLoose = NX.occupancyOf(loose);
  assert.equal(occLoose.isVolunteerBased, true);
  assert.equal(occLoose.applied, 19);
  assert.equal(occLoose.remaining, 101);
  assert.equal(NX.heatColor(loose).level, 'easy');
  const pLoose1 = NX.calcProb(loose, 1);
  assert.equal(pLoose1.prob, 1);
  assert.equal(pLoose1.estimated, false);
  assert.equal(pLoose1.label, '100%');
  assert.equal(NX.calcProb(loose, 2).label, '较稳');

  // 2. Real tight course: 欧洲文化渊源 01班 (cap 28, enrolled 0, v1 26 -> only 2 seats left for 2nd vol!)
  const tight = { id: 'ENGL20151201', capacity: 28, enrolled: 0, volunteers: [26, null, null, null, null] };
  const occTight = NX.occupancyOf(tight);
  assert.equal(occTight.applied, 26);
  assert.equal(occTight.remaining, 2);
  assert.equal(NX.calcProb(tight, 1).label, '100%');
  const pTight2 = NX.calcProb(tight, 2);
  assert.equal(pTight2.estimated, true);
  assert.ok(pTight2.prob > 0 && pTight2.prob < 0.5, `Expected cautious 2nd-vol estimate < 50% when only 2 seats left, got ${pTight2.prob}`);
  assert.equal(pTight2.label, '偏紧');
  assert.equal(NX.calcProb(tight, 3).label, '极低');

  // 3. Real oversubscribed course: 欧洲文化渊源 02班 (cap 28, enrolled 0, v1 34 -> exact 1st vol 82%, 2nd-5th exact 0%!)
  const hot = { id: 'ENGL20151202', capacity: 28, enrolled: 0, volunteers: [34, null, null, null, null] };
  const occHot = NX.occupancyOf(hot);
  assert.equal(occHot.applied, 34);
  assert.equal(occHot.remaining, 0);
  assert.equal(NX.heatColor(hot).level, 'hard');
  const pHot1 = NX.calcProb(hot, 1);
  assert.equal(pHot1.estimated, false);
  assert.equal(pHot1.label, '82%');
  const pHot2 = NX.calcProb(hot, 2);
  assert.equal(pHot2.prob, 0);
  assert.equal(pHot2.estimated, false);
  assert.equal(pHot2.label, '0%');
});
