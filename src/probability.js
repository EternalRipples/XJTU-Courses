// ═══════════════════════════════════════════════════════════════
// XJTU Courses — Core Probability: 标准多志愿级联概率模型与最优重排求解器
// 纯算法模块：仅消费 StandardCourse 字段 (id, courseCode, capacity, enrolled, volunteers, selectedRank)
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));

// 未公开 2–5 志愿人数时，按第1志愿热度衰减估算较低志愿竞争人数（仅作参考，前端标示 ≈）
const _VOL_DECAY_FACTORS = [1, 0.35, 0.20, 0.12, 0.08];

NX.occupancyOf = function (course) {
  const c = course || {};
  const live = NX.state?.capacityMap?.[c.id];
  const cap = Number(live?.capacity ?? c.capacity) || 0;
  const rawEnrolled = Number(live?.enrolled ?? c.enrolled) || 0;
  const rawVols = live?.volunteers || c.volunteers;

  let firstVol = null;
  let volSum = 0;
  if (Array.isArray(rawVols)) {
    if (rawVols[0] != null && Number.isFinite(Number(rawVols[0]))) {
      firstVol = Math.max(0, parseInt(rawVols[0], 10) || 0);
    }
    for (const v of rawVols) {
      if (v != null && Number.isFinite(Number(v))) {
        volSum += Math.max(0, parseInt(v, 10) || 0);
      }
    }
  }

  const isPre = Boolean(NX.state?.isPreselectPhase);
  // 第一阶段预选抽签前教务后端正式已选人数恒为 0，应以第1志愿/总志愿报名数作为热度与剩余容量估算口径
  const isVolunteerBased = isPre && firstVol !== null && (rawEnrolled === 0 || volSum > rawEnrolled);
  const applied = isVolunteerBased ? Math.max(volSum, firstVol) : rawEnrolled;
  const remaining = cap > 0 ? Math.max(0, cap - applied) : 0;
  return {
    applied,
    enrolled: rawEnrolled,
    firstVol,
    isVolunteerBased,
    cap,
    remaining,
    ratio: cap > 0 ? applied / cap : 0,
  };
};

NX.heatColor = function (course) {
  const occ = NX.occupancyOf(course);
  if (!occ.cap) return { level: 'unknown', label: '容量未知', color: '#7c8594', bg: 'rgba(124,133,148,.10)', pct: 0 };
  const r = occ.ratio;
  if (r <= 0.8) return { level: 'easy', label: '宽松', color: '#147a4b', bg: 'rgba(20,122,75,.11)', pct: Math.min(100, r * 100) };
  if (r <= 1.15) return { level: 'medium', label: '适中', color: '#9a5b08', bg: 'rgba(217,119,6,.12)', pct: Math.min(100, r * 100) };
  return { level: 'hard', label: '激烈', color: '#b42332', bg: 'rgba(180,35,50,.11)', pct: 100 };
};

NX.probResult = function (rem, applicants, estimated = false, note = '') {
  if (!Number.isFinite(rem) || !Number.isFinite(applicants)) {
    return { prob: -1, label: '无数据', percentLabel: '无数据', ratioLabel: '无数据', color: '#7c8594', estimated, note };
  }
  const remShown = Math.max(0, Math.round(rem));
  const appShown = Math.max(0, Math.round(applicants));
  if (rem <= 0) {
    const zLabel = estimated ? '≈0%' : '0%';
    return { prob: 0, label: zLabel, percentLabel: zLabel, ratioLabel: appShown + '/' + remShown, color: '#b42332', estimated, note };
  }
  const prob = applicants <= 0 ? 1 : Math.min(1, rem / applicants);
  let color = '#b42332';
  if (prob >= 0.8) color = '#147a4b';
  else if (prob >= 0.5) color = '#9a5b08';
  const pctText = (estimated ? '≈' : '') + Math.round(prob * 100) + '%';
  return {
    prob,
    label: pctText,
    percentLabel: pctText,
    ratioLabel: appShown + '/' + remShown,
    color,
    estimated,
    note,
  };
};

NX.resolveVolunteerVector = function (course, maxTiers = 5) {
  const c = course || {};
  const live = NX.state?.capacityMap?.[c.id];
  const raw = live?.volunteers || c.volunteers;
  const occ = NX.occupancyOf(c);
  if (!occ.cap) return null;

  if (Array.isArray(raw) && raw.some(v => v !== null && v !== undefined)) {
    const vec = Array.from({ length: maxTiers }, (_, i) => (raw[i] != null ? Math.max(0, parseInt(raw[i], 10) || 0) : null));
    const knownCount = vec.filter(v => v !== null).length;
    if (knownCount >= 2) {
      return { counts: vec.map(v => v ?? 0), estimated: vec.some(v => v === null), knownTiers: knownCount, mode: 'multi' };
    }
    const v1 = vec[0] ?? 0;
    // 若后端额外返回了高于第1志愿的总报名人数（enrolled > v1），将差额归入后续志愿
    if (occ.enrolled > v1) {
      const rest = occ.enrolled - v1;
      return { counts: [v1, rest, 0, 0, 0].slice(0, maxTiers), estimated: true, knownTiers: 1, mode: 'total_minus_v1' };
    }
    // 真实预选期：教务后端仅公开第1志愿人数（enrolled 为 0），按 1 志热度衰减估算 2~5 志愿竞争人数
    const estCounts = Array.from({ length: maxTiers }, (_, idx) => {
      if (idx === 0) return v1;
      if (v1 <= 0) return 0;
      const factor = _VOL_DECAY_FACTORS[idx] ?? 0.05;
      return Math.max(1, Math.round(v1 * factor));
    });
    return { counts: estCounts, estimated: true, knownTiers: 1, mode: 'first_vol_only' };
  }
  return null;
};

NX.calcProb = function (course, rank, currentRank) {
  const r = parseInt(rank, 10);
  const unavailable = { prob: -1, label: '无数据', percentLabel: '无数据', ratioLabel: '无数据', color: '#7c8594', estimated: false, note: '' };
  const occ = NX.occupancyOf(course);
  const maxTiers = Math.max(5, (NX.state?.volunteerTiers || []).length || 5);
  if (!occ.cap || !Number.isInteger(r) || r < 1 || r > maxTiers) return unavailable;

  const curRaw = currentRank !== undefined
    ? currentRank
    : (course?.selected && course?.selectedRank != null ? course.selectedRank : null);
  const cur = curRaw != null ? parseInt(curRaw, 10) : null;

  const resolved = NX.resolveVolunteerVector(course, maxTiers);
  if (!resolved) {
    if (occ.applied >= 0 && occ.cap > 0) {
      return NX.probResult(occ.cap, Math.max(occ.applied, cur == null ? occ.applied + 1 : occ.applied), true);
    }
    return unavailable;
  }

  const counts = resolved.counts.slice();
  if (cur == null) {
    // 浏览未选课程时，计入申请人自己 (+1)，避免满容课程 (如 30/30 或 1/1) 误报 100% 稳中
    counts[r - 1] += 1;
  } else if (cur >= 1 && cur <= maxTiers && cur !== r) {
    counts[cur - 1] = Math.max(0, counts[cur - 1] - 1);
    counts[r - 1] += 1;
  }

  // 仅公开第 1 志愿人数（未分段公布 2–5 志愿人数）时的诚实展示口径：
  // - 第 1 志愿：含本人在内未超容为 100%，超容按课容/第1志愿总人数展示精确中签率
  // - 第 2–5 志愿：若第 1 志愿已满/超容则明确为 0%；未满时内部计算估算概率用于排序，界面展示风险等级（较稳 / 中等 / 偏紧 / 极低）
  if (resolved.mode === 'first_vol_only') {
    const v1 = counts[0] || 0;
    if (r === 1) {
      if (v1 <= occ.cap) {
        return NX.probResult(occ.cap, v1, false, '当前第 1 志愿人数（含本人）未超课容，第 1 志愿稳中');
      }
      return NX.probResult(occ.cap, v1, false, '按教务公开的第 1 志愿人数（含本人）计算的精确中签率');
    }

    if (v1 >= occ.cap) {
      return NX.probResult(0, counts[r - 1], false, '第 1 志愿人数已满课容，2–5 志愿无余位');
    }

    let rem = occ.cap;
    for (let i = 0; i < r - 1; i++) rem -= counts[i];
    const estProb = rem <= 0 ? 0 : (counts[r - 1] <= 0 ? 1 : Math.min(1, rem / counts[r - 1]));
    let riskLabel = '极低';
    let color = '#b42332';
    if (estProb >= 0.85 && occ.ratio <= 0.65) { riskLabel = '较稳'; color = '#147a4b'; }
    else if (estProb >= 0.5) { riskLabel = '中等'; color = '#9a5b08'; }
    else if (estProb >= 0.15) { riskLabel = '偏紧'; color = '#9a5b08'; }
    return {
      prob: estProb,
      label: riskLabel,
      percentLabel: riskLabel,
      ratioLabel: v1 + '/' + occ.cap,
      color,
      estimated: true,
      note: '教务仅公开第 1 志愿人数，此处按 1 志愿剩余名额与热度 (' + v1 + '/' + occ.cap + ') 给出风险等级参考',
    };
  }

  // 若仅凭已精确公开的前置志愿（如第1志愿）就已占满全部容量，则后续志愿 100% 为 0%（无需估算符号 ≈）
  let exactKnownRem = occ.cap;
  const knownBefore = Math.min(r - 1, resolved.knownTiers);
  for (let i = 0; i < knownBefore; i++) exactKnownRem -= counts[i];
  if (r > resolved.knownTiers && exactKnownRem <= 0) {
    return NX.probResult(0, counts[r - 1], false, '前序已公布志愿人数已超过课容量');
  }

  let rem = occ.cap;
  for (let i = 0; i < r - 1; i++) rem -= counts[i];
  const isEst = resolved.estimated && r > resolved.knownTiers;
  return NX.probResult(rem, counts[r - 1], isEst, '');
};

NX.formatProbBand = function (p) {
  if (p == null || !Number.isFinite(p) || p < 0) return '无数据';
  if (p >= 0.85) return '较稳';
  if (p >= 0.55) return '中等';
  if (p >= 0.25) return '偏紧';
  return '风险较高';
};

NX.formatJointProb = function (p) {
  if (p == null || !Number.isFinite(p)) return '—';
  if (p <= 0) return '0%';
  if (p > 0 && p < 0.0001) return '<0.01%';
  if (p < 1 && p > 0.9999) return '>99.99%';
  return Number((p * 100).toFixed(2)) + '%';
};

NX.probToneCls = function (prob) {
  if (prob < 0) return 'is-muted';
  if (prob >= 0.8) return 'is-hi';
  if (prob >= 0.5) return 'is-mid';
  return 'is-low';
};

NX.fullProbGrid = function (course, activeRank) {
  const tiers = (NX.state?.volunteerTiers && NX.state.volunteerTiers.length)
    ? NX.state.volunteerTiers.slice(0, 5)
    : (NX.adapter?.defaultVolunteerTiers || [{ grade: '1' }, { grade: '2' }, { grade: '3' }, { grade: '4' }, { grade: '5' }]);
  const heads = tiers.map(s => '<span class="nx-pm-h">' + NX.esc(s.grade + '志愿') + '</span>');
  const vals = tiers.map(s => {
    const r = parseInt(s.grade, 10);
    const p = NX.calcProb(course, r);
    const cls = NX.probToneCls(p.prob);
    const isCur = Number(activeRank) === r;
    const tip = (isCur ? '当前 · ' : '') + '第' + r + '志愿 · ' + p.label +
      (p.ratioLabel !== '无数据' ? ' (' + p.ratioLabel + ')' : '') +
      (p.note ? ' · ' + p.note : '');
    return '<span class="nx-pm-val ' + cls + '" title="' + NX.esc(tip) + '"' + (isCur ? ' aria-current="true"' : '') + '>' +
      (p.prob >= 0 ? NX.esc(p.label) : '—') +
      (isCur ? '<small class="nx-pm-marker">当前</small>' : '') +
      '</span>';
  });
  return '<div class="nx-prob-matrix" style="grid-template-columns:repeat(' + tiers.length + ',minmax(0,1fr))">' +
    heads.join('') + vals.join('') + '</div>';
};

function optimizeCourseGroup(rows, maxRank) {
  const lockedRanks = new Set();
  const unlocked = [];
  for (const r of rows) {
    if (r.locked) lockedRanks.add(r.from);
    else unlocked.push(r);
  }
  const availRanks = [];
  for (let rk = 1; rk <= maxRank; rk++) {
    if (!lockedRanks.has(rk)) availRanks.push(rk);
  }

  let bestFailProb = Infinity;
  let bestChanges = Infinity;
  let bestAssign = null;

  let lockedFail = 1;
  for (const r of rows) {
    if (r.locked) {
      const p = r.probs[r.from];
      if (!(p >= 0)) return null;
      lockedFail *= (1 - p);
    }
  }

  const used = new Array(availRanks.length).fill(false);
  const assign = new Array(unlocked.length);

  function dfs(idx, failProd, changes) {
    if (idx === unlocked.length) {
      const better = failProd < bestFailProb - 1e-12 ||
        (Math.abs(failProd - bestFailProb) <= 1e-12 && changes < bestChanges);
      if (better) {
        bestFailProb = failProd;
        bestChanges = changes;
        bestAssign = assign.slice();
      }
      return;
    }
    const row = unlocked[idx];
    for (let i = 0; i < availRanks.length; i++) {
      if (used[i]) continue;
      const to = availRanks[i];
      const p = row.probs[to];
      if (!(p >= 0)) continue;
      used[i] = true;
      assign[idx] = to;
      dfs(idx + 1, failProd * (1 - p), changes + (to === row.from ? 0 : 1));
      used[i] = false;
    }
  }

  dfs(0, lockedFail, 0);
  if (!bestAssign) return null;

  const changes = [];
  for (let i = 0; i < unlocked.length; i++) {
    if (bestAssign[i] !== unlocked[i].from) {
      changes.push({ ...unlocked[i], to: bestAssign[i] });
    }
  }
  return { anyProb: 1 - bestFailProb, changes };
}

// 共用志愿队列分类（如西交校选通识 XGXK 全分类共用第 1–5 志愿）求解器：
// 强制不同课程占用互异志愿序号，优先最大化期望中签门数 sum(p_i)，其次最大化至少中签 1 门概率并最少化改动次数
function optimizeSharedCategoryGroup(rows, maxRank) {
  const lockedRanks = new Set();
  const unlocked = [];
  for (const r of rows) {
    if (r.locked) lockedRanks.add(r.from);
    else unlocked.push(r);
  }
  const availRanks = [];
  for (let rk = 1; rk <= maxRank; rk++) {
    if (!lockedRanks.has(rk)) availRanks.push(rk);
  }
  if (unlocked.length > availRanks.length) return null;

  let lockedExp = 0;
  let lockedFail = 1;
  for (const r of rows) {
    if (r.locked) {
      const p = r.probs[r.from];
      if (!(p >= 0)) return null;
      lockedExp += p;
      lockedFail *= (1 - p);
    }
  }

  let bestExp = -1;
  let bestFailProb = Infinity;
  let bestChanges = Infinity;
  let bestAssign = null;
  const used = new Array(availRanks.length).fill(false);
  const assign = new Array(unlocked.length);

  function dfs(idx, expSum, failProd, changes) {
    if (idx === unlocked.length) {
      const better = expSum > bestExp + 1e-12 ||
        (Math.abs(expSum - bestExp) <= 1e-12 && failProd < bestFailProb - 1e-12) ||
        (Math.abs(expSum - bestExp) <= 1e-12 && Math.abs(failProd - bestFailProb) <= 1e-12 && changes < bestChanges);
      if (better) {
        bestExp = expSum;
        bestFailProb = failProd;
        bestChanges = changes;
        bestAssign = assign.slice();
      }
      return;
    }
    const row = unlocked[idx];
    for (let i = 0; i < availRanks.length; i++) {
      if (used[i]) continue;
      const to = availRanks[i];
      const p = row.probs[to];
      if (!(p >= 0)) continue;
      used[i] = true;
      assign[idx] = to;
      dfs(idx + 1, expSum + p, failProd * (1 - p), changes + (to === row.from ? 0 : 1));
      used[i] = false;
    }
  }

  dfs(0, lockedExp, lockedFail, 0);
  if (!bestAssign) return null;

  const changes = [];
  for (let i = 0; i < unlocked.length; i++) {
    if (bestAssign[i] !== unlocked[i].from) {
      changes.push({ ...unlocked[i], to: bestAssign[i] });
    }
  }
  return { anyProb: 1 - bestFailProb, expectedWins: bestExp, changes };
}

NX.volunteerPlan = function (courses, opts = {}) {
  const maxRank = opts.maxRank || Math.max(5, (NX.state?.volunteerTiers || []).length || 5);
  const locks = opts.locks || NX.state?.volunteerLocks || new Set();
  const sharedCats = new Set(opts.sharedCategories || NX.adapter?.sharedVolunteerCategories || []);
  const isSharedCat = cat => {
    const k = String(cat || '').toUpperCase();
    return Boolean(k && (sharedCats.has(k) || NX.isSharedVolunteerCategory?.(k)));
  };

  const rows = (courses || []).map(c => {
    const from = c.selectedRank != null ? parseInt(c.selectedRank, 10) : null;
    const locked = locks.has(c.id);
    const probs = {};
    const estByRank = {};
    if (from != null && from >= 1 && from <= maxRank) {
      for (let r = 1; r <= maxRank; r++) {
        const res = NX.calcProb(c, r, from);
        probs[r] = res.prob;
        estByRank[r] = Boolean(res.estimated);
      }
    }
    return {
      id: c.id,
      courseCode: c.courseCode || c.id,
      category: c.category || '',
      name: c.name || c.courseCode,
      teacher: c.teacher || '',
      from,
      locked,
      probs,
      estByRank,
      course: c,
    };
  });

  const missing = rows.filter(r => r.from == null || !(r.probs[r.from] >= 0));
  const eligible = rows.filter(r => r.from != null && r.probs[r.from] >= 0);
  if (!eligible.length) {
    return {
      rows,
      missing,
      groups: [],
      hasSharedPool: false,
      sharedSummary: null,
      nonSharedCurrent: null,
      nonSharedBest: null,
      current: null,
      best: null,
      changes: [],
      hasEstimated: false,
    };
  }

  const byGroup = new Map();
  for (const r of eligible) {
    const shared = isSharedCat(r.category);
    const key = shared ? ('__SHARED_CAT__' + String(r.category).toUpperCase()) : r.courseCode;
    if (!byGroup.has(key)) {
      byGroup.set(key, {
        key,
        isSharedPool: shared,
        category: r.category,
        courseCode: shared ? String(r.category).toUpperCase() : r.courseCode,
        name: shared ? ((NX.categoryMetaOf ? NX.categoryMetaOf(r.category).label : r.category) + '（共用志愿队列）') : r.name,
        rows: [],
      });
    }
    byGroup.get(key).rows.push(r);
  }

  let currentAll = 1;
  let bestAll = 1;
  let nonSharedCurAll = 1;
  let nonSharedBestAll = 1;
  let nonSharedGroupCount = 0;
  let hasSharedPool = false;
  let sharedCurExp = 0;
  let sharedBestExp = 0;
  let sharedCount = 0;
  let hasEstimated = false;
  const allChanges = [];
  const groups = [];

  for (const grp of byGroup.values()) {
    const groupRows = grp.rows;
    const curFail = groupRows.reduce((acc, r) => acc * (1 - r.probs[r.from]), 1);
    const curAny = 1 - curFail;
    const curExp = groupRows.reduce((acc, r) => acc + r.probs[r.from], 0);
    currentAll *= curAny;
    if (groupRows.some(r => r.estByRank[r.from])) hasEstimated = true;

    if (grp.isSharedPool) {
      hasSharedPool = true;
      const opt = optimizeSharedCategoryGroup(groupRows, Math.max(maxRank, groupRows.length));
      const bestAny = opt ? opt.anyProb : curAny;
      const bestExp = opt ? opt.expectedWins : curExp;
      bestAll *= bestAny;
      sharedCurExp += curExp;
      sharedBestExp += bestExp;
      sharedCount += groupRows.length;
      const gChanges = opt ? opt.changes : [];
      for (const ch of gChanges) {
        if (ch.estByRank?.[ch.to]) hasEstimated = true;
      }
      if (gChanges.length) allChanges.push(...gChanges);
      groups.push({
        courseCode: grp.courseCode,
        category: grp.category,
        isSharedPool: true,
        name: grp.name,
        rows: groupRows,
        curAny,
        bestAny,
        curExp,
        bestExp,
        changes: gChanges,
      });
    } else if (groupRows.length === 1) {
      nonSharedGroupCount++;
      nonSharedCurAll *= curAny;
      const only = groupRows[0];
      let bestSingle = curAny;
      let bestTo = only.from;
      if (!only.locked) {
        for (let r = 1; r <= maxRank; r++) {
          const p = only.probs[r];
          if (p > bestSingle + 1e-12) { bestSingle = p; bestTo = r; }
        }
      }
      bestAll *= bestSingle;
      nonSharedBestAll *= bestSingle;
      if (only.estByRank[bestTo]) hasEstimated = true;
      const gChanges = bestTo !== only.from ? [{ ...only, to: bestTo }] : [];
      allChanges.push(...gChanges);
      groups.push({
        courseCode: grp.courseCode,
        isSharedPool: false,
        name: only.name,
        rows: groupRows,
        curAny,
        bestAny: bestSingle,
        changes: gChanges,
      });
    } else {
      nonSharedGroupCount++;
      nonSharedCurAll *= curAny;
      const opt = optimizeCourseGroup(groupRows, Math.max(maxRank, groupRows.length));
      const bestAny = opt ? opt.anyProb : curAny;
      bestAll *= bestAny;
      nonSharedBestAll *= bestAny;
      const gChanges = opt ? opt.changes : [];
      for (const ch of gChanges) {
        if (ch.estByRank?.[ch.to]) hasEstimated = true;
      }
      if (gChanges.length) allChanges.push(...gChanges);
      groups.push({
        courseCode: grp.courseCode,
        isSharedPool: false,
        name: groupRows[0].name,
        rows: groupRows,
        curAny,
        bestAny,
        changes: gChanges,
      });
    }
  }

  return {
    rows,
    missing,
    groups,
    hasSharedPool,
    sharedSummary: hasSharedPool ? { curExp: sharedCurExp, bestExp: sharedBestExp, count: sharedCount } : null,
    nonSharedCurrent: nonSharedGroupCount ? nonSharedCurAll : null,
    nonSharedBest: nonSharedGroupCount ? nonSharedBestAll : null,
    current: nonSharedGroupCount ? nonSharedCurAll : currentAll,
    best: nonSharedGroupCount ? (allChanges.length ? nonSharedBestAll : nonSharedCurAll) : (allChanges.length ? bestAll : currentAll),
    changes: allChanges,
    hasEstimated,
  };
};
