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

test('calcProb computes 5-tier cascading probabilities on StandardCourse including applicant +1 and rank transfers', () => {
  const NX = loadNX();
  const c = { id: 'TC1', capacity: 100, enrolled: 160, volunteers: [80, 40, 20, 10, 10] };
  assert.equal(NX.calcProb(c, 1).prob, 1);
  // Browsing unselected course adds applicant +1 -> 20 / (40 + 1)
  assert.ok(Math.abs(NX.calcProb(c, 2).prob - 20 / 41) < 1e-12);
  // Already holding rank 2 does not double-count applicant -> 20 / 40 = 0.5
  assert.equal(NX.calcProb(c, 2, 2).prob, 0.5);
  assert.equal(NX.calcProb(c, 3).prob, 0);

  const moved = NX.calcProb(c, 2, 1);
  assert.ok(Math.abs(moved.prob - 21 / 41) < 1e-12);

  const partial = { id: 'TC2', capacity: 50, enrolled: 80, volunteers: [30, null, null, null, null] };
  assert.equal(NX.calcProb(partial, 1).prob, 1);
  const t2 = NX.calcProb(partial, 2);
  assert.equal(t2.estimated, true);
  assert.ok(Math.abs(t2.prob - 20 / 51) < 1e-12);
});

test('volunteerPlan maximizes multi-section admission probability, respects shared XGXK pool & volunteerLocks', () => {
  const NX = loadNX();
  const secA = { id: 'A', courseCode: 'COMP2001', category: 'TJKC', name: '数据结构', teacher: '张伟', capacity: 40, enrolled: 80, volunteers: [40, 40, 0, 0, 0], selectedRank: 2 };
  const secB = { id: 'B', courseCode: 'COMP2001', category: 'TJKC', name: '数据结构', teacher: '李敏', capacity: 40, enrolled: 80, volunteers: [60, 20, 0, 0, 0], selectedRank: 1 };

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
  const preAssigned = { id: 'PRE', courseCode: 'MARX1001', category: 'TJKC', name: '置入必修', capacity: 120, enrolled: 0, volunteers: [0, 0, 0, 0, 0], selectedRank: null };
  const mixedPlan = NX.volunteerPlan([secA, secB, preAssigned]);
  assert.equal(mixedPlan.missing.length, 1);
  assert.ok(mixedPlan.best > mixedPlan.current + 0.25);
  assert.equal(mixedPlan.changes.length, 2);

  // Shared volunteer category (XGXK): 3 DIFFERENT general-ed courses share ranks 1..5, must NEVER all be assigned rank 1!
  NX.state.isPreselectPhase = true;
  const g1 = { id: 'G1', courseCode: 'CORE1001', category: 'XGXK', name: '宽松通识A', teacher: '甲', capacity: 120, enrolled: 0, volunteers: [20, null, null, null, null], selected: true, selectedRank: 1 };
  const g2 = { id: 'G2', courseCode: 'CORE1002', category: 'XGXK', name: '热门通识B', teacher: '乙', capacity: 30, enrolled: 0, volunteers: [35, null, null, null, null], selected: true, selectedRank: 2 };
  const g3 = { id: 'G3', courseCode: 'CORE1003', category: 'XGXK', name: '宽松通识C', teacher: '丙', capacity: 100, enrolled: 0, volunteers: [25, null, null, null, null], selected: true, selectedRank: 3 };
  const xgxkPlan = NX.volunteerPlan([g1, g2, g3], { sharedCategories: ['XGXK'] });
  assert.equal(xgxkPlan.groups.length, 1, 'All XGXK courses must be solved inside a single shared-rank pool');
  assert.equal(xgxkPlan.groups[0].isSharedPool, true);
  assert.equal(xgxkPlan.hasEstimated, true, 'Must mark hasEstimated=true when 2-5 volunteer estimates are used');

  // Resulting ranks across G1/G2/G3 must be strictly unique, and hot course G2 should move to Rank 1!
  const finalRank = { G1: g1.selectedRank, G2: g2.selectedRank, G3: g3.selectedRank };
  for (const ch of xgxkPlan.changes) finalRank[ch.id] = ch.to;
  assert.equal(new Set(Object.values(finalRank)).size, 3, 'Distinct XGXK courses must occupy strictly distinct ranks');
  assert.equal(finalRank.G2, 1, 'Oversubscribed XGXK course should be prioritized to Rank 1');
});

test('Real XJTU Round 1 pre-selection: occupancyOf & calcProb include applicant +1 on unselected full courses', () => {
  const NX = loadNX();
  NX.state.isPreselectPhase = true;

  // 1. Loose course (cap 120, enrolled 0, v1 19 -> with applicant +1 = 20 <= 120 -> 100%)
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

  // 2. Full-at-capacity unselected courses (30/30 and 1/1) must NOT falsely claim 100%!
  const atCap30 = { id: 'FULL30', capacity: 30, enrolled: 0, volunteers: [30, null, null, null, null] };
  const pFull30 = NX.calcProb(atCap30, 1);
  assert.ok(pFull30.prob < 1, '30/30 unselected course must include applicant +1 (30/31)');
  assert.equal(pFull30.label, '97%');

  const atCap1 = { id: 'FULL1', capacity: 1, enrolled: 0, volunteers: [1, null, null, null, null] };
  assert.equal(NX.calcProb(atCap1, 1).label, '50%');

  // 3. Tight course: cap 28, v1 26 -> with applicant +1 = 27 <= 28 -> 100%; 2nd vol stays cautious
  const tight = { id: 'ENGL20151201', capacity: 28, enrolled: 0, volunteers: [26, null, null, null, null] };
  assert.equal(NX.calcProb(tight, 1).label, '100%');
  const pTight2 = NX.calcProb(tight, 2);
  assert.equal(pTight2.estimated, true);
  assert.ok(pTight2.prob > 0 && pTight2.prob < 0.5);
  assert.equal(pTight2.label, '偏紧');

  // 4. Oversubscribed course: cap 28, v1 34
  // Unselected -> 28/(34+1) = 80%; already selected at Rank 1 -> 28/34 = 82%; 2nd vol -> exact 0%
  const hot = { id: 'ENGL20151202', capacity: 28, enrolled: 0, volunteers: [34, null, null, null, null] };
  assert.equal(NX.calcProb(hot, 1).label, '80%');
  assert.equal(NX.calcProb(hot, 1, 1).label, '82%');
  const pHot2 = NX.calcProb(hot, 2);
  assert.equal(pHot2.prob, 0);
  assert.equal(pHot2.estimated, false);
  assert.equal(pHot2.label, '0%');
});
