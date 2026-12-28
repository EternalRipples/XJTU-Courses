// ═══════════════════════════════════════════════════════════════
// XJTU Courses — Core State: 冲突与跨校区引擎、暂存箱、草稿差量、人工关注清单
// 纯标准模型模块：不直接引用具体高校接口路径或原始字段名，全部经 NX.adapter 通信
// 安全约束：无自动轮询、无自动刷课/抢课，全部查询与选退操作均由人工点击触发
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));

const _DAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

NX.dayLabel = function (dayNum) {
  return _DAY_NAMES[(parseInt(dayNum, 10) || 1) - 1] || ('周' + dayNum);
};

NX.pvToMin = function (hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return NaN;
  const h = parseInt(m[1], 10), min = parseInt(m[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return NaN;
  return h * 60 + min;
};

NX.formatClock = function (m) {
  const v = Math.max(0, Math.round(m));
  return String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0');
};

NX.weeksOverlap = function (a, b) {
  if (!a || !b || a.size === 0 || b.size === 0) return true;
  for (const w of a) if (b.has(w)) return true;
  return false;
};

NX.parseClockRanges = function (raw) {
  const dayMap = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };
  const s = String(raw || '').replace(/星期/g, '周').replace(/[—–~～]/g, '-');
  if (!s.trim()) return [];
  const out = [];
  const re = /周([一二三四五六日天])\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const day = dayMap[m[1]];
    const begin = parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
    const end = parseInt(m[4], 10) * 60 + parseInt(m[5], 10);
    if (day && end > begin) {
      out.push({
        day, begin, end, beginSec: null, endSec: null,
        slot: NX.formatClock(begin) + '-' + NX.formatClock(end),
        weekText: '',
        weeks: NX.adapter?.parseWeekSet ? NX.adapter.parseWeekSet(s) : null,
        location: '', campusId: '', campusName: '',
      });
    }
  }
  return out;
};

// ─── Unified Schedule Slot Resolver (带 WeakMap 缓存避免重复正则解析) ──
const _SCHED_CACHE = new WeakMap();

NX.scheduleRanges = function (course, season) {
  if (!course) return [];
  const curSeason = season || NX.state?.season || 'winter';

  const sig = curSeason + '|' +
    (course.timeText || '') + '|' +
    (course.location || '') + '|' +
    (course.remark || '') + '|' +
    (course.campusId || '') + '|' +
    (course.campusName || '') + '|' +
    (Array.isArray(course.scheduleSlots) ? course.scheduleSlots.length : '') + '|' +
    (NX.adapter?.scheduleSig ? NX.adapter.scheduleSig(course) : '') + '|' +
    (course.manual ? [course.day, course.begin, course.end, course.weekText].join(':') : '');

  if (typeof course === 'object') {
    const cached = _SCHED_CACHE.get(course);
    if (cached && cached.sig === sig) return cached.ranges;
  }

  let ranges = [];
  if (course.manual && course.begin && course.end) {
    const day = parseInt(course.day, 10);
    const begin = NX.pvToMin(course.begin);
    const end = NX.pvToMin(course.end);
    if (day >= 1 && day <= 7 && Number.isFinite(begin) && Number.isFinite(end) && end > begin) {
      ranges = [{
        day, begin, end, beginSec: null, endSec: null,
        slot: course.begin + '-' + course.end,
        weekText: course.weekText || '',
        weeks: NX.adapter?.parseWeekSet ? NX.adapter.parseWeekSet(course.weekText || '') : null,
        location: course.location || '',
        campusId: '', campusName: '',
      }];
    }
  } else {
    if (NX.adapter?.parseSchedule) {
      const parsed = NX.adapter.parseSchedule(course, curSeason);
      if (parsed && parsed.length) ranges = parsed;
    }
    if (!ranges.length && Array.isArray(course.scheduleSlots) && course.scheduleSlots.length) {
      ranges = course.scheduleSlots;
    }
    if (!ranges.length) {
      ranges = NX.parseClockRanges(course.timeText || course.remark || '');
    }
  }

  if (typeof course === 'object') {
    _SCHED_CACHE.set(course, { sig, ranges });
  }
  return ranges;
};

NX.rangesOverlap = function (a, b) {
  return a.day === b.day && a.begin < b.end && b.begin < a.end && NX.weeksOverlap(a.weeks, b.weeks);
};

// ─── Course Pool Indexing (StandardCourse) ────────────────────
NX.rebuildCourseMap = function () {
  const map = new Map();
  for (const c of NX.state.allCourses || []) {
    if (c.id) map.set(c.id, c);
  }
  NX.state.courseMap = map;
  return map;
};

NX.getCourseById = function (id) {
  return NX.state.courseMap?.get(id) ||
    (NX.state.allCourses || []).find(c => c.id === id) || null;
};

NX.mergeCoursesIntoPool = function (rows, opts = {}) {
  const { state } = NX;
  const markSelected = Boolean(opts.markSelected);
  const selectedIds = opts.selectedIds || null;
  const map = NX.rebuildCourseMap();
  let changed = false;

  for (const row of rows || []) {
    if (!row?.id) continue;
    const prev = map.get(row.id);
    if (!prev) {
      const copy = { ...row };
      if (markSelected) copy.selected = true;
      else if (selectedIds) copy.selected = Boolean(copy.selected || selectedIds.has(copy.id));
      state.allCourses.push(copy);
      map.set(copy.id, copy);
      changed = true;
    } else {
      if (row.courseCode && prev.courseCode === prev.id) prev.courseCode = row.courseCode;
      if (row.name && (!prev.name || prev.name === prev.id)) prev.name = row.name;
      if (row.teacher && (!prev.teacher || prev.teacher === '待定')) prev.teacher = row.teacher;
      if (row.department && !prev.department) prev.department = row.department;
      if (row.credits > 0 && !prev.credits) prev.credits = row.credits;
      if (row.timeText && !prev.timeText) prev.timeText = row.timeText;
      if (row.location && !prev.location) prev.location = row.location;
      if (row.capacity > 0) {
        prev.capacity = row.capacity;
        prev.enrolled = row.enrolled;
        prev.remaining = row.remaining;
        prev.isFull = row.isFull;
        prev.available = row.available;
      }
      if (row.volunteers) prev.volunteers = row.volunteers;
      if (row.canDelete !== undefined) prev.canDelete = row.canDelete;
      if (row.section && !prev.section) prev.section = row.section;
      if (row.examType && !prev.examType) prev.examType = row.examType;
      if (row.examTime && !prev.examTime) prev.examTime = row.examTime;
      if (row.language && !prev.language) prev.language = row.language;
      if (row.teachingMethod && !prev.teachingMethod) prev.teachingMethod = row.teachingMethod;
      if (Array.isArray(row.prerequisites) && row.prerequisites.length && !(prev.prerequisites?.length)) prev.prerequisites = row.prerequisites;
      if (row.genderQuota && !prev.genderQuota) prev.genderQuota = row.genderQuota;
      if (row.waitlist && !prev.waitlist) prev.waitlist = row.waitlist;
      if (row.serverConflict && !prev.serverConflict) prev.serverConflict = row.serverConflict;
      if (row.hasTextbook) prev.hasTextbook = true;
      if (row.remark && !prev.remark) prev.remark = row.remark;
      if (row.courseNature && !prev.courseNature) prev.courseNature = row.courseNature;
      if (row.categoryLabel && prev.categoryLabel === prev.category) prev.categoryLabel = row.categoryLabel;
      if (row._adapterMeta) prev._adapterMeta = { ...prev._adapterMeta, ...row._adapterMeta };
      if (markSelected || row.selected) {
        prev.selected = true;
        if (row.selectedRank != null) prev.selectedRank = row.selectedRank;
      }
      changed = true;
    }
  }
  if (changed) state.poolVersion = (state.poolVersion || 0) + 1;
  return changed;
};

NX.syncSelectedFromPool = function () {
  const seen = new Set();
  const out = [];
  for (const c of NX.state?.allCourses || []) {
    if (c && c.selected && c.id && !seen.has(c.id)) {
      seen.add(c.id);
      out.push(c);
    }
  }
  if (NX.state) NX.state.selectedCourses = out;
  return out;
};

// 判断两个教学班是否属于同一门课程的不同平行班次（同课多志愿最终至多中签其一，互不构成冲突或跨校区赶课）
NX.isSameCourseSibling = function (a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.manual || b.manual) return false;
  if (a.id && b.id && a.id === b.id) return true;
  const codeA = String(a.courseCode || '').trim();
  const codeB = String(b.courseCode || '').trim();
  return Boolean(codeA && codeB && codeA === codeB);
};

// 按课程号去重汇总真实门数、班次（志愿）数与真实学分（避免同课多志愿重复累加学分）
NX.summarizeCourseLoad = function (courses) {
  const list = Array.isArray(courses) ? courses : [];
  const byCode = new Map();
  let sectionCount = 0;
  for (const c of list) {
    if (!c || c.manual) continue;
    sectionCount++;
    const key = String(c.courseCode || c.id || '').trim();
    if (!key) continue;
    const cr = Number(c.credits) || 0;
    if (!byCode.has(key) || cr > byCode.get(key)) {
      byCode.set(key, cr);
    }
  }
  let credits = 0;
  for (const cr of byCode.values()) credits += cr;
  return {
    uniqueCourseCount: byCode.size,
    sectionCount,
    credits: Number(credits.toFixed(2)),
  };
};

NX.formatCourseLoadText = function (courses, prefix = '') {
  const s = NX.summarizeCourseLoad(courses);
  const hasMultiVol = s.sectionCount > s.uniqueCourseCount;
  const countPart = hasMultiVol
    ? (s.uniqueCourseCount + ' 门课 (' + s.sectionCount + ' 志愿)')
    : (s.uniqueCourseCount + ' 门');
  return (prefix ? prefix + ' ' : '') + countPart + ' · ' + s.credits + ' 学分';
};

// 预选期同课多志愿归并：每门课保留志愿序号最靠前的主志愿教学班，并附带备选计数供课表提示
NX.pickPrimaryVolunteerCourses = function (courses) {
  const list = Array.isArray(courses) ? courses : [];
  const groups = new Map();
  const order = [];
  for (const c of list) {
    if (!c) continue;
    const key = c.manual ? ('__manual_' + c.id) : String(c.courseCode || c.id || '');
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key).push(c);
  }
  const out = [];
  for (const key of order) {
    const items = groups.get(key);
    if (items.length === 1) {
      out.push(items[0]);
      continue;
    }
    const sorted = items.slice().sort((a, b) => {
      const ra = a.selectedRank != null ? Number(a.selectedRank) : 99;
      const rb = b.selectedRank != null ? Number(b.selectedRank) : 99;
      return ra - rb;
    });
    const primary = { ...sorted[0] };
    primary._backupCount = sorted.length - 1;
    primary._backupRanks = sorted.slice(1).map(x => x.selectedRank).filter(Boolean);
    primary._allSections = sorted;
    out.push(primary);
  }
  return out;
};

NX.getTimetableDisplayCourses = function (courses) {
  const raw = Array.isArray(courses) ? courses : NX.getPreviewCourses();
  const load = NX.summarizeCourseLoad(raw);
  const hasMultiVol = Boolean(NX.state?.isPreselectPhase && load.sectionCount > load.uniqueCourseCount);
  const isPrimaryOnly = hasMultiVol && NX.state?.ttPrimaryOnly !== false;
  return {
    courses: isPrimaryOnly ? NX.pickPrimaryVolunteerCourses(raw) : raw,
    rawCourses: raw,
    load,
    hasMultiVol,
    isPrimaryOnly,
  };
};

// ─── Conflict & Cross-Campus Commute Detection ────────────────
NX.detectConflicts = function (courses, opts = {}) {
  const includeManual = opts.includeManual !== false;
  const season = opts.season || NX.state?.season || 'winter';
  const all = includeManual ? (courses || []).concat(NX.state?.manualEvents || []) : (courses || []);
  const spans = [];
  const conflicts = [];
  const seen = new Set();

  for (const c of all) {
    for (const r of NX.scheduleRanges(c, season)) {
      for (const prev of spans) {
        if (NX.isSameCourseSibling(prev.course, c)) continue;
        if (NX.rangesOverlap(prev, r)) {
          const ids = [String(prev.course.id || prev.course.name || ''), String(c.id || c.name || '')].sort();
          const overlapStart = Math.max(prev.begin, r.begin);
          const overlapEnd = Math.min(prev.end, r.end);
          const key = r.day + '|' + overlapStart + '|' + overlapEnd + '|' + ids.join('::');
          if (!seen.has(key)) {
            seen.add(key);
            conflicts.push({
              dayNum: r.day,
              day: NX.dayLabel(r.day),
              begin: overlapStart,
              end: overlapEnd,
              slot: r.slot || (NX.formatClock(r.begin) + '-' + NX.formatClock(r.end)),
              idA: prev.course.id || '',
              idB: c.id || '',
              a: prev.course.name || prev.course.courseCode,
              b: c.name || c.courseCode,
            });
          }
        }
      }
      spans.push({ ...r, course: c });
    }
  }
  return conflicts;
};

NX._resolveCrossCampusRule = function (campusA, campusB, overrideBufferMin) {
  if (!campusA || !campusB || campusA === campusB) return null;
  if (overrideBufferMin != null && Number.isFinite(Number(overrideBufferMin))) {
    const minGap = Number(overrideBufferMin);
    return {
      minGapMin: minGap,
      estCommuteMin: Math.round(minGap * 0.6),
      level: 'medium',
      routeLabel: '跨校区通勤（建议预留 ≥' + minGap + ' 分钟）',
    };
  }
  if (typeof NX.adapter?.getCrossCampusRule === 'function') {
    return NX.adapter.getCrossCampusRule(campusA, campusB);
  }
  const fallback = NX.adapter?.crossCampusBufferMin ?? 50;
  return {
    minGapMin: fallback,
    estCommuteMin: Math.round(fallback * 0.6),
    level: 'medium',
    routeLabel: '跨校区通勤',
  };
};

NX.detectCrossCampusWarnings = function (courses, opts = {}) {
  const season = opts.season || NX.state?.season || 'winter';
  const spans = [];
  for (const c of courses || []) {
    if (c.manual) continue;
    for (const r of NX.scheduleRanges(c, season)) {
      const campus = r.campusName || c.campusName || NX.campusNameOf(r.campusId || c.campusId);
      if (campus) spans.push({ ...r, campusName: campus, course: c });
    }
  }
  const warnings = [];
  const seen = new Set();
  for (let i = 0; i < spans.length; i++) {
    for (let j = i + 1; j < spans.length; j++) {
      const a = spans[i], b = spans[j];
      if (a.day !== b.day || NX.isSameCourseSibling(a.course, b.course)) continue;
      if (a.campusName === b.campusName) continue;
      if (!NX.weeksOverlap(a.weeks, b.weeks) || NX.rangesOverlap(a, b)) continue;
      const earlier = a.end <= b.begin ? a : b;
      const later = earlier === a ? b : a;
      const rule = NX._resolveCrossCampusRule(earlier.campusName, later.campusName, opts.bufferMin);
      if (!rule) continue;
      const gap = later.begin - earlier.end;
      const isAdjacentPeriod = earlier.endSec != null && later.beginSec != null && (later.beginSec - earlier.endSec) <= 1;
      if (gap >= 0 && gap < rule.minGapMin) {
        const key = a.day + '|' + earlier.course.id + '|' + earlier.begin + '|' + later.course.id + '|' + later.begin;
        if (!seen.has(key)) {
          seen.add(key);
          warnings.push({
            dayNum: a.day,
            day: NX.dayLabel(a.day),
            a: earlier.course.name,
            b: later.course.name,
            idA: earlier.course.id,
            idB: later.course.id,
            beginA: earlier.begin,
            endA: earlier.end,
            beginB: later.begin,
            endB: later.end,
            slotA: earlier.slot || (NX.formatClock(earlier.begin) + '-' + NX.formatClock(earlier.end)),
            slotB: later.slot || (NX.formatClock(later.begin) + '-' + NX.formatClock(later.end)),
            campusA: earlier.campusName,
            campusB: later.campusName,
            gapMin: gap,
            requiredGapMin: rule.minGapMin,
            estCommuteMin: rule.estCommuteMin,
            isAdjacentPeriod,
            severity: gap < rule.estCommuteMin ? 'high' : rule.level,
            routeLabel: rule.routeLabel,
          });
        }
      }
    }
  }
  warnings.sort((x, y) => (x.dayNum - y.dayNum) || (x.gapMin - y.gapMin));
  return warnings;
};

// 精准判定某一课表色块是否命中同日跨校区紧邻预警（按课程 ID + 星期 + 具体时段匹配，避免非紧邻日误标黄框）
NX.isBlockCrossCampusWarn = function (courseObj, blk, campWarns) {
  if (!courseObj || courseObj.manual || !blk || !Array.isArray(campWarns) || !campWarns.length) return false;
  return campWarns.some(w => {
    if (w.dayNum != null && w.dayNum !== blk.day) return false;
    if (w.idA === courseObj.id) {
      if (w.beginA != null && w.endA != null) return blk.begin === w.beginA && blk.end === w.endA;
      return true;
    }
    if (w.idB === courseObj.id) {
      if (w.beginB != null && w.endB != null) return blk.begin === w.beginB && blk.end === w.endB;
      return true;
    }
    return false;
  });
};

// ─── Preview Source & Fast Slot Index ─────────────────────────
NX.getPreviewCourses = function () {
  const { allCourses, stageCart, savedDrafts, previewMode, previewDraftIdx } = NX.state;
  if (previewMode === 'stage') return stageCart || [];
  if (previewMode === 'draft' && previewDraftIdx >= 0 && savedDrafts[previewDraftIdx]) {
    return savedDrafts[previewDraftIdx].courses || [];
  }
  return (allCourses || []).filter(c => c.selected);
};

NX._pvSig = '';
NX._pvIdx = null;
NX.invalidatePreview = function () { NX._pvSig = ''; NX._pvIdx = null; };

NX.previewSlotIndex = function () {
  const displayInfo = NX.getTimetableDisplayCourses(NX.getPreviewCourses());
  const previewCourses = displayInfo.courses;
  const manualEvents = NX.state.manualEvents || [];
  const season = NX.state.season || 'winter';
  const sig = season + '|' + (displayInfo.isPrimaryOnly ? '1' : '0') + '|' +
    previewCourses.map(c => c.id + ':' + (c.timeText || '')).join(',') +
    '|' + manualEvents.map(e => [e.id, e.day, e.begin, e.end].join(':')).join(',');
  if (NX._pvSig !== sig || !NX._pvIdx) {
    const idx = new Map();
    for (const pc of previewCourses.concat(manualEvents)) {
      for (const r of NX.scheduleRanges(pc, season)) {
        if (!idx.has(r.day)) idx.set(r.day, []);
        idx.get(r.day).push({ ...r, course: pc });
      }
    }
    NX._pvSig = sig;
    NX._pvIdx = idx;
  }
  return NX._pvIdx;
};

NX.findPreviewConflicts = function (course) {
  const idx = NX.previewSlotIndex();
  if (!idx.size || !course) return [];
  const season = NX.state.season || 'winter';
  const conflicts = [];
  const seen = new Set();

  for (const r of NX.scheduleRanges(course, season)) {
    for (const h of idx.get(r.day) || []) {
      if (!NX.rangesOverlap(r, h)) continue;
      const other = h.course;
      if (NX.isSameCourseSibling(other, course)) continue;
      const name = other.name || other.courseCode || other.id;
      const day = NX.dayLabel(r.day);
      const slot = r.slot || (NX.formatClock(r.begin) + '-' + NX.formatClock(r.end));
      const key = name + '|' + day + '|' + slot;
      if (seen.has(key)) continue;
      seen.add(key);
      conflicts.push({ name, day, slot });
    }
  }
  return conflicts;
};

NX.findPreviewCampusWarnings = function (course) {
  const idx = NX.previewSlotIndex();
  if (!idx.size || !course || course.manual) return [];
  const season = NX.state.season || 'winter';
  const warnings = [];
  const seen = new Set();

  for (const r of NX.scheduleRanges(course, season)) {
    const campusR = r.campusName || course.campusName || NX.campusNameOf(r.campusId || course.campusId);
    if (!campusR) continue;
    for (const h of idx.get(r.day) || []) {
      const other = h.course;
      const campusH = h.campusName || other.campusName || NX.campusNameOf(h.campusId || other.campusId);
      if (other.manual || !campusH || NX.isSameCourseSibling(other, course)) continue;
      if (campusH === campusR) continue;
      if (!NX.weeksOverlap(r.weeks, h.weeks) || NX.rangesOverlap(r, h)) continue;
      const rule = NX._resolveCrossCampusRule(campusR, campusH);
      if (!rule) continue;
      const earlier = r.end <= h.begin ? r : h;
      const later = earlier === r ? h : r;
      const gap = later.begin - earlier.end;
      const isAdjacentPeriod = earlier.endSec != null && later.beginSec != null && (later.beginSec - earlier.endSec) <= 1;
      if (gap >= 0 && gap < rule.minGapMin) {
        const key = r.day + '|' + other.id + '|' + gap;
        if (!seen.has(key)) {
          seen.add(key);
          warnings.push({
            day: NX.dayLabel(r.day),
            otherName: other.name,
            campusA: campusR,
            campusB: campusH,
            slotA: r.slot || (NX.formatClock(r.begin) + '-' + NX.formatClock(r.end)),
            slotB: h.slot || (NX.formatClock(h.begin) + '-' + NX.formatClock(h.end)),
            gapMin: gap,
            requiredGapMin: rule.minGapMin,
            isAdjacentPeriod,
            severity: gap < rule.estCommuteMin ? 'high' : rule.level,
            routeLabel: rule.routeLabel,
          });
        }
      }
    }
  }
  return warnings;
};

// ─── Favorites & Volunteer Locks (按学号哈希 + 轮次隔离) ───────
NX.loadFavorites = async function (batchCode) {
  const bc = batchCode || NX.state?.batchCode || 'default';
  const saved = (await NX.loadScoped('favorites', ['favorites_' + bc], { batchCode: bc })) || {};
  NX.state.favorites = new Map(Object.entries(saved));
  NX.state.favoritesBatch = bc;
};

NX.setFavorite = async function (course, save) {
  if (!course?.id) return;
  if (save) {
    NX.state.favorites.set(course.id, NX.snapshotCourseForStage(course, course.selectedRank));
  } else {
    NX.state.favorites.delete(course.id);
  }
  const bc = NX.state.favoritesBatch || NX.state.batchCode || 'default';
  await NX.saveScoped('favorites', Object.fromEntries(NX.state.favorites.entries()), { batchCode: bc });
};

NX.loadVolunteerLocks = async function (batchCode) {
  const bc = batchCode || NX.state?.batchCode || 'default';
  const arr = (await NX.loadScoped('volLocks', ['volLocks_' + bc], { batchCode: bc })) || [];
  NX.state.volunteerLocks = new Set(Array.isArray(arr) ? arr : []);
};

NX.setVolunteerLock = async function (id, locked) {
  if (!id) return;
  if (locked) NX.state.volunteerLocks.add(id);
  else NX.state.volunteerLocks.delete(id);
  const bc = NX.state.batchCode || 'default';
  await NX.saveScoped('volLocks', Array.from(NX.state.volunteerLocks), { batchCode: bc });
};

// ─── Stage Cart & Drafts Management ───────────────────────────
NX.snapshotCourseForStage = function (course, selectedRank) {
  const sharedCats = new Set(NX.adapter?.sharedVolunteerCategories || []);
  const isShared = Boolean(course?.category && sharedCats.has(course.category));
  const existingRanks = (NX.state.stageCart || [])
    .filter(s => s.id !== course.id && (isShared ? s.category === course.category : (s.courseCode && s.courseCode === course.courseCode)))
    .map(s => Number(s.selectedRank) || 0);
  if (isShared && NX.state.isPreselectPhase) {
    for (const c of NX.state.allCourses || []) {
      if (c.selected && c.id !== course.id && c.category === course.category && c.selectedRank != null) {
        existingRanks.push(Number(c.selectedRank));
      }
    }
  }
  let rank = selectedRank != null ? parseInt(selectedRank, 10) : (course.selectedRank != null ? parseInt(course.selectedRank, 10) : 1);
  if (NX.state.isPreselectPhase) {
    while (existingRanks.includes(rank) && rank < 5) rank++;
    rank = Math.max(1, Math.min(5, rank || 1));
  }
  return {
    id: course.id,
    courseCode: course.courseCode || course.id,
    name: course.name || '',
    teacher: course.teacher || '',
    department: course.department || '',
    credits: Number(course.credits) || 0,
    category: course.category || '',
    categoryLabel: course.categoryLabel || NX.categoryMetaOf(course.category).label,
    section: course.section || '',
    campusId: course.campusId || NX.state.campusId || '1',
    campusName: course.campusName || NX.campusNameOf(course.campusId || NX.state.campusId || '1'),
    timeText: course.timeText || '',
    location: course.location || '',
    capacity: Number(course.capacity) || 0,
    enrolled: Number(course.enrolled) || 0,
    remaining: Number(course.remaining) || 0,
    volunteers: course.volunteers || null,
    selectedRank: rank,
    _adapterMeta: course._adapterMeta ? { ...course._adapterMeta } : {},
  };
};

NX.addToStage = async function (courseOrId, selectedRank) {
  const course = typeof courseOrId === 'string' ? NX.getCourseById(courseOrId) : courseOrId;
  if (!course?.id) return false;
  if (NX.state.stageCart.some(s => s.id === course.id)) {
    NX.showXkResult({ ok: false, msg: '「' + course.name + '」已在暂存箱中' });
    return false;
  }
  NX.state.stageCart.push(NX.snapshotCourseForStage(course, selectedRank));
  await NX.saveScoped('stageCart', NX.state.stageCart);
  NX.invalidatePreview();
  NX.renderStageCart?.();
  NX.updateStudioStats?.();
  if (NX.state.previewMode === 'stage') NX.renderPreviewTT?.(NX.state.stageCart, '暂存箱预览');
  NX.filterCourses?.();
  NX.showXkResult({ ok: true, msg: '已加入暂存箱：' + course.name + '（' + course.teacher + '）' });
  return true;
};

NX.removeFromStage = async function (id) {
  const before = NX.state.stageCart.length;
  NX.state.stageCart = NX.state.stageCart.filter(s => s.id !== id);
  if (NX.state.stageCart.length === before) return;
  await NX.saveScoped('stageCart', NX.state.stageCart);
  NX.invalidatePreview();
  NX.renderStageCart?.();
  NX.updateStudioStats?.();
  if (NX.state.previewMode === 'stage') NX.renderPreviewTT?.(NX.state.stageCart, '暂存箱预览');
  NX.filterCourses?.();
};

NX.updateStageVolunteer = async function (id, rank) {
  const item = NX.state.stageCart.find(s => s.id === id);
  if (!item) return;
  item.selectedRank = Math.max(1, Math.min(5, parseInt(rank, 10) || 1));
  await NX.saveScoped('stageCart', NX.state.stageCart);
  NX.renderStageCart?.();
  if (NX.state.previewMode === 'stage') NX.renderPreviewTT?.(NX.state.stageCart, '暂存箱预览');
};

NX.saveDraftByName = async function (name, courses) {
  const list = (courses || []).map(c => ({ ...c }));
  if (!list.length) { NX.showXkResult({ ok: false, msg: '没有可保存的课程' }); return false; }
  const drafts = NX.state.savedDrafts || [];
  const draftName = String(name || '').trim() || ('方案 ' + (drafts.length + 1));
  const existIdx = drafts.findIndex(d => d.name === draftName);
  if (existIdx >= 0) {
    drafts[existIdx] = { id: drafts[existIdx].id, name: draftName, courses: list, updatedAt: Date.now() };
  } else if (drafts.length >= 5) {
    const replaceName = await NX.promptModal({
      title: '草稿槽位已满（最多 5 份）',
      message: '请输入要替换的草稿编号 (1-5)：\n' +
        drafts.map((d, i) => (i + 1) + '. ' + d.name + ' (' + d.courses.length + '门)').join('\n'),
      defaultValue: '5',
      placeholder: '1 - 5',
    });
    const rIdx = parseInt(replaceName, 10) - 1;
    if (!Number.isInteger(rIdx) || rIdx < 0 || rIdx >= drafts.length) return false;
    drafts[rIdx] = { id: 'draft_' + Date.now(), name: draftName, courses: list, updatedAt: Date.now() };
  } else {
    drafts.push({ id: 'draft_' + Date.now(), name: draftName, courses: list, updatedAt: Date.now() });
  }
  NX.state.savedDrafts = drafts;
  await NX.saveScoped('drafts', drafts);
  NX.renderDrafts?.();
  NX.updateStudioStats?.();
  NX.showXkResult({ ok: true, msg: '已保存草稿「' + draftName + '」（' + list.length + '门）' });
  return true;
};

NX.saveDraft = async function () {
  const nameInput = NX.state.$?.('xjtucourses-draft-name');
  const name = nameInput?.value?.trim() || ('方案 ' + ((NX.state.savedDrafts || []).length + 1));
  const ok = await NX.saveDraftByName(name, NX.state.stageCart);
  if (ok && nameInput) nameInput.value = '';
  return ok;
};

NX.saveSelectedAsDraft = async function () {
  const sel = (NX.state.allCourses || []).filter(c => c.selected).map(c => NX.snapshotCourseForStage(c, c.selectedRank));
  if (!sel.length) { NX.showXkResult({ ok: false, msg: '当前没有已选课程可保存' }); return false; }
  return NX.saveDraftByName('当前已选 ' + NX.fmtTime(Date.now()), sel);
};

NX.deleteDraft = async function (idx) {
  const drafts = NX.state.savedDrafts || [];
  if (idx < 0 || idx >= drafts.length) return;
  const removed = drafts.splice(idx, 1)[0];
  await NX.saveScoped('drafts', drafts);
  if (NX.state.previewDraftIdx === idx) {
    NX.state.previewDraftIdx = -1;
    if (NX.state.previewMode === 'draft') {
      NX.state.previewMode = 'selected';
      NX.invalidatePreview();
      NX.renderPreviewTT?.(NX.getPreviewCourses(), '当前已选');
    }
  } else if (idx < NX.state.previewDraftIdx) {
    NX.state.previewDraftIdx -= 1;
  }
  if (NX.state.expandedDraft === idx) {
    NX.state.expandedDraft = -1;
  } else if (idx < NX.state.expandedDraft) {
    NX.state.expandedDraft -= 1;
  }
  NX.renderDrafts?.();
  NX.updateStudioStats?.();
  NX.showXkResult({ ok: true, msg: '已删除草稿「' + removed.name + '」' });
};

NX.loadDraftToStage = async function (idx) {
  const draft = (NX.state.savedDrafts || [])[idx];
  if (!draft) return;
  NX.state.stageCart = (draft.courses || []).map(c => ({ ...c }));
  await NX.saveScoped('stageCart', NX.state.stageCart);
  NX.invalidatePreview();
  NX.renderStageCart?.();
  NX.updateStudioStats?.();
  NX.switchRightTab?.('stage');
  NX.showXkResult({ ok: true, msg: '已载入草稿「' + draft.name + '」到暂存箱' });
};

// ─── JSON Export & Import (StandardCourse Schema) ─────────────
NX.buildExportPayload = function (courses, name) {
  return JSON.stringify({
    app: 'XJTU Courses',
    adapter: NX.adapter?.id || 'xjtu',
    version: NX.CUR_VER,
    batchCode: NX.state.batchCode || '',
    campusId: NX.state.campusId || '1',
    name: name || '暂存课表',
    exportedAt: new Date().toISOString(),
    courses: (courses || []).map(c => ({
      id: c.id,
      courseCode: c.courseCode || '',
      name: c.name || '',
      teacher: c.teacher || '',
      credits: Number(c.credits) || 0,
      category: c.category || '',
      categoryLabel: c.categoryLabel || '',
      campusId: c.campusId || '1',
      campusName: c.campusName || '',
      timeText: c.timeText || '',
      location: c.location || '',
      selectedRank: c.selectedRank || 1,
      _adapterMeta: c._adapterMeta || {},
    })),
  }, null, 2);
};

NX.copyTextSafe = async function (text) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
};

NX.exportCoursesJson = async function (courses, label) {
  if (!courses || !courses.length) { NX.showXkResult({ ok: false, msg: '没有可导出的课程' }); return ''; }
  const json = NX.buildExportPayload(courses, label);
  const copied = await NX.copyTextSafe(json);
  if (copied) NX.showXkResult({ ok: true, msg: '已复制 ' + courses.length + ' 门课程的 JSON 方案到剪贴板' });
  else NX.showJsonExportModal?.(json, label);
  return json;
};

NX.importToStage = async function (rawText) {
  let parsed;
  try { parsed = JSON.parse(String(rawText || '').trim()); }
  catch (e) { NX.showXkResult({ ok: false, msg: 'JSON 格式解析失败，请核对粘贴内容' }); return { ok: false, added: 0 }; }
  const items = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.courses) ? parsed.courses : null);
  if (!items || !items.length) { NX.showXkResult({ ok: false, msg: '未在 JSON 中找到有效的 courses 数组' }); return { ok: false, added: 0 }; }

  const existingIds = new Set(NX.state.stageCart.map(s => s.id));
  let added = 0;
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const normalized = NX.adapter?.normalizeCourse ? NX.adapter.normalizeCourse(raw, raw.category || raw.classType) : raw;
    const id = String(normalized.id || '').trim();
    if (!id || existingIds.has(id)) continue;
    const live = NX.getCourseById(id);
    const snap = NX.snapshotCourseForStage(live || normalized, raw.selectedRank ?? raw.chooseVolunteer);
    NX.state.stageCart.push(snap);
    existingIds.add(id);
    added++;
  }
  await NX.saveScoped('stageCart', NX.state.stageCart);
  NX.invalidatePreview();
  NX.renderStageCart?.();
  NX.updateStudioStats?.();
  if (NX.state.previewMode === 'stage') NX.renderPreviewTT?.(NX.state.stageCart, '暂存箱预览');
  NX.showXkResult({ ok: added > 0, msg: added > 0 ? ('已导入 ' + added + ' 门课程到暂存箱') : '没有新增课程（可能已全部存在于暂存箱）' });
  return { ok: added > 0, added };
};

// ─── Diff Submission (人工二次确认后顺序低速提交，兼容预选公选课补齐与不可退选保护) ──
NX.computeDraftDiff = function (draftCourses, currentSelected, isPreselect) {
  const curMap = new Map((currentSelected || []).map(c => [c.id, c]));
  const draftMap = new Map((draftCourses || []).map(c => [c.id, c]));
  const toDrop = [], skippedLockedDrops = [], toAdjust = [], toSubmit = [], unchanged = [];

  for (const [id, cur] of curMap.entries()) {
    if (!draftMap.has(id)) {
      if (cur.canDelete === false) skippedLockedDrops.push(cur);
      else toDrop.push(cur);
    } else {
      const target = draftMap.get(id);
      if (isPreselect && target.selectedRank != null && cur.selectedRank != null &&
          Number(target.selectedRank) !== Number(cur.selectedRank)) {
        toAdjust.push({ course: cur, from: Number(cur.selectedRank), to: Number(target.selectedRank) });
      } else {
        unchanged.push(cur);
      }
    }
  }
  for (const [id, item] of draftMap.entries()) {
    if (!curMap.has(id)) toSubmit.push(item);
  }
  return { toDrop, skippedLockedDrops, toAdjust, toSubmit, unchanged };
};

NX.promoteDraft = async function (idx) {
  if (NX.isReadOnly()) {
    NX.showXkResult({ ok: false, msg: NX.READ_ONLY_MSG });
    return { ok: false, blocked: true, code: 'READ_ONLY', msg: NX.READ_ONLY_MSG };
  }
  if (!NX.canPromoteDraft()) {
    NX.showXkResult({ ok: false, msg: NX.REALTIME_DRAFT_LOCK_MSG });
    return { ok: false, blocked: true, code: 'REALTIME_DRAFT_LOCKED', msg: NX.REALTIME_DRAFT_LOCK_MSG };
  }
  const adapter = NX.getAdapter();
  const draft = (NX.state.savedDrafts || [])[idx];
  if (!draft || !draft.courses?.length) return { ok: false, msg: '草稿为空' };

  // 走统一 refreshSelected（含预选期公选课 XGXK 补齐，且强制绕过旧缓存获取最新服务端状态）
  const currentSelected = await NX.refreshSelected({ forceFallbackSync: true, bypassCache: true })
    .catch(() => NX.state.allCourses.filter(c => c.selected));
  const diff = NX.computeDraftDiff(draft.courses, currentSelected, NX.state.isPreselectPhase);
  if (diff.toAdjust.length && !NX.canChangeVolunteer()) {
    const msg = '草稿中包含 ' + diff.toAdjust.length + ' 项志愿修改；' + NX.CHANGE_VOL_LOCK_MSG;
    NX.showXkResult({ ok: false, msg });
    return { ok: false, blocked: true, code: 'HIGH_RISK_DISABLED', msg };
  }
  if (!diff.toDrop.length && !diff.toAdjust.length && !diff.toSubmit.length) {
    const extra = diff.skippedLockedDrops.length ? ('（另有 ' + diff.skippedLockedDrops.length + ' 门不可退选课程已自动保留）') : '';
    NX.showXkResult({ ok: true, msg: '当前已选课表已与草稿「' + draft.name + '」一致，无需提交' + extra });
    return { ok: true, diff };
  }

  // 在即选即得（正选/补退选）阶段：将不与待退课程冲突的新选课排在退选之前，避免先退热门课而新课没抢到
  const isRealtime = !NX.state.isPreselectPhase;
  const submitBeforeDrop = [];
  const submitAfterDrop = [];
  if (isRealtime && diff.toDrop.length && diff.toSubmit.length) {
    for (const cand of diff.toSubmit) {
      const conflictsWithDrop = diff.toDrop.some(d => {
        if (NX.isSameCourseSibling(cand, d)) return true;
        const rA = NX.scheduleRanges(cand);
        const rB = NX.scheduleRanges(d);
        return rA.some(a => rB.some(b => NX.rangesOverlap(a, b)));
      });
      if (conflictsWithDrop) submitAfterDrop.push(cand);
      else submitBeforeDrop.push(cand);
    }
  } else {
    submitAfterDrop.push(...diff.toSubmit);
  }

  const lines = ['即将按差量提交草稿「' + draft.name + '」：'];
  if (submitBeforeDrop.length) {
    lines.push('\n【优先新选 ' + submitBeforeDrop.length + ' 门（与待退课无冲突，先占座更安全）】\n' +
      submitBeforeDrop.map(c => '  + ' + c.name + ' (' + c.teacher + ')').join('\n'));
  }
  if (diff.toDrop.length) {
    lines.push('\n【退选 ' + diff.toDrop.length + ' 门】\n' +
      diff.toDrop.map(c => '  - ' + c.name + ' (' + c.teacher + ')').join('\n'));
  }
  if (diff.skippedLockedDrops.length) {
    lines.push('\n【已自动跳过 ' + diff.skippedLockedDrops.length + ' 门不可退选课程】\n' +
      diff.skippedLockedDrops.map(c => '  🔒 ' + c.name + ' (' + c.teacher + ')').join('\n'));
  }
  if (diff.toAdjust.length) {
    lines.push('\n【调整志愿 ' + diff.toAdjust.length + ' 门】\n' +
      diff.toAdjust.map(x => '  - ' + x.course.name + '：第' + x.from + '志愿 → 第' + x.to + '志愿').join('\n'));
  }
  if (submitAfterDrop.length) {
    lines.push('\n【新选 ' + submitAfterDrop.length + ' 门】\n' +
      submitAfterDrop.map(c => '  + ' + c.name + ' (' + c.teacher + (NX.state.isPreselectPhase ? (' · 第' + (c.selectedRank || 1) + '志愿') : '') + ')').join('\n'));
  }
  if (isRealtime && diff.toDrop.length) {
    lines.push('\n⚠ 特别提醒：当前为正选/补退选即选即得阶段，退选热门课后名额可能立刻被他人选走，中途如被拒不会自动回滚！');
  } else {
    lines.push('\n注意：将逐条礼貌提交至教务系统，中途如被拒不会自动回滚。确认执行？');
  }

  const confirmed = await NX.confirmModal({
    title: '确认差量提交草稿',
    message: lines.join('\n'),
    okText: '确认逐条提交',
    cancelText: '取消',
    danger: isRealtime && diff.toDrop.length > 0,
  });
  if (!confirmed || confirmed === 'cancel') return { ok: false, cancelled: true };

  let okCount = 0;
  const failures = [];
  const pause = () => new Promise(r => setTimeout(r, 1000));

  for (const c of submitBeforeDrop) {
    NX.showXkResult({ ok: true, msg: '正在优先新选：' + c.name + '…' });
    const r = await adapter.selectCourse(c, c.selectedRank);
    if (r.ok) okCount++; else failures.push('选课 ' + c.name + ': ' + r.msg);
    await pause();
  }
  for (const c of diff.toDrop) {
    NX.showXkResult({ ok: true, msg: '正在退选：' + c.name + '…' });
    const r = await adapter.dropCourse(c);
    if (r.ok) okCount++; else failures.push('退选 ' + c.name + ': ' + r.msg);
    await pause();
  }
  for (const adj of diff.toAdjust) {
    NX.showXkResult({ ok: true, msg: '正在调整志愿：' + adj.course.name + ' → 第' + adj.to + '志愿…' });
    const r = await adapter.changeVolunteer(adj.course, adj.to);
    if (r.ok) okCount++; else failures.push('调志愿 ' + adj.course.name + ': ' + r.msg);
    await pause();
  }
  for (const c of submitAfterDrop) {
    NX.showXkResult({ ok: true, msg: '正在选课：' + c.name + '…' });
    const r = await adapter.selectCourse(c, c.selectedRank);
    if (r.ok) okCount++; else failures.push('选课 ' + c.name + ': ' + r.msg);
    await pause();
  }

  await NX.refreshSelected?.({ forceFallbackSync: true, bypassCache: true });
  if (failures.length) {
    NX.showXkResult({ ok: false, msg: '部分完成（成功 ' + okCount + ' 项，失败 ' + failures.length + ' 项）：' + failures[0] });
    return { ok: false, okCount, failures };
  }
  NX.showXkResult({ ok: true, msg: '草稿「' + draft.name + '」差量提交全部成功（' + okCount + ' 项）' });
  return { ok: true, okCount, failures: [] };
};

// ─── Refresh Selected State ───────────────────────────────────
NX.refreshSelected = async function (opts = {}) {
  const adapter = NX.getAdapter();
  const selected = (await adapter.fetchSelected()).slice();
  const fallbackCats = new Set(NX.state.isPreselectPhase ? (adapter.catalogSelectedFallbackCategories || []) : []);
  const preservedCats = new Set();

  for (const cat of fallbackCats) {
    if (selected.some(s => s.category === cat)) continue;
    if (opts.forceFallbackSync && (!NX.state.enabledCategories || NX.state.enabledCategories[cat] !== false)) {
      const cacheKey = NX.state.batchCode + ':' + NX.state.campusId + ':' + cat;
      const loadedAt = NX.state.categoryLoadedAt?.[cacheKey] || 0;
      const useCache = !opts.bypassCache && (Date.now() - loadedAt < 5000) && Array.isArray(NX.state.categoryCache?.[cacheKey]);
      const catRows = useCache
        ? NX.state.categoryCache[cacheKey]
        : await adapter.fetchCategory(cat, { campusId: NX.state.campusId }).catch(() => null);
      if (Array.isArray(catRows)) {
        NX.state.categoryCache[cacheKey] = catRows;
        if (!useCache) NX.state.categoryLoadedAt[cacheKey] = Date.now();
        NX.mergeCoursesIntoPool(catRows);
        for (const r of catRows) {
          if (r.selected) selected.push(r);
        }
        continue;
      }
    }
    // 预选期结果接口未返回该分类已选记录时，保留本地池内该分类的已选状态，避免把刚选好的课程清空
    preservedCats.add(cat);
  }

  const selMap = new Map(selected.map(s => [s.id, s]));
  // 防止教务选退课后 courseResult.do 短暂读延迟把刚确认成功的选/退课状态回滚
  if (opts.justSelected?.id && !selMap.has(opts.justSelected.id)) {
    const existing = NX.getCourseById(opts.justSelected.id);
    if (existing) {
      existing.selected = true;
      if (opts.justSelected.rank != null) existing.selectedRank = opts.justSelected.rank;
      selMap.set(existing.id, existing);
    }
  }
  if (opts.justDroppedId && selMap.has(opts.justDroppedId)) {
    selMap.delete(opts.justDroppedId);
  }
  for (const c of NX.state.allCourses) {
    const hit = selMap.get(c.id);
    if (hit) {
      c.selected = true;
      c.selectedRank = hit.selectedRank;
      if (hit.canDelete !== undefined) c.canDelete = hit.canDelete;
    } else if (!preservedCats.has(c.category)) {
      c.selected = false;
      c.selectedRank = null;
      c.canDelete = true;
    }
  }
  const toMerge = opts.justDroppedId ? selected.filter(s => s.id !== opts.justDroppedId) : selected;
  NX.mergeCoursesIntoPool(toMerge, { markSelected: true });
  const mergedSelected = NX.syncSelectedFromPool();
  NX.state.selVersion = (NX.state.selVersion || 0) + 1;
  NX.invalidatePreview();
  NX.filterCourses?.();
  NX.renderPreviewTT?.(NX.getPreviewCourses(), NX.state.previewMode === 'selected' ? '当前已选' : undefined);
  NX.renderVolunteerList?.();
  NX.renderStageCart?.();
  NX.renderDrafts?.();
  NX.updateStudioStats?.();
  return mergedSelected;
};

NX.isSharedVolunteerCategory = function (categoryCode) {
  const cat = String(categoryCode || '').toUpperCase();
  if (!cat) return false;
  return (NX.adapter?.sharedVolunteerCategories || []).includes(cat);
};

NX.getSharedVolunteerOccupancy = function (categoryCode) {
  const cat = String(categoryCode || '').toUpperCase();
  if (!NX.isSharedVolunteerCategory(cat)) return [];
  const items = [];
  for (const c of NX.state?.allCourses || []) {
    if (c.selected && c.category === cat && c.selectedRank != null) {
      items.push({ rank: Number(c.selectedRank), id: c.id, name: c.name || c.courseCode || c.id });
    }
  }
  items.sort((a, b) => a.rank - b.rank);
  return items;
};

// ─── Per-Course Volunteer Tier Availability (本地同课/共用队列占用 + 教务 isUse 联动) ──
NX.getCourseVolunteerOptions = function (course) {
  const state = NX.state || {};
  const baseTiers = (state.volunteerTiers && state.volunteerTiers.length)
    ? state.volunteerTiers.slice(0, 5)
    : (NX.adapter?.defaultVolunteerTiers || [
        { grade: '1', name: '第一志愿' },
        { grade: '2', name: '第二志愿' },
        { grade: '3', name: '第三志愿' },
        { grade: '4', name: '第四志愿' },
        { grade: '5', name: '第五志愿' },
      ]);

  const cachedEntry = course?.id ? state.courseVolunteerCache?.[course.id] : null;
  const serverSlots = Array.isArray(cachedEntry?.slots) && cachedEntry.slots.length ? cachedEntry.slots : null;
  const serverMap = serverSlots ? new Map(serverSlots.map(s => [String(s.grade), s])) : null;

  const isSharedPool = NX.isSharedVolunteerCategory(course?.category);
  // 本地同步检测同课程号（或共用志愿队列分类）的其他已选班次所占用的志愿档位
  const localUsedBy = new Map();
  if (isSharedPool) {
    for (const c of state.allCourses || []) {
      if (c.selected && c.id !== course.id && c.category === course.category && c.selectedRank != null) {
        const g = String(c.selectedRank);
        if (!localUsedBy.has(g)) localUsedBy.set(g, c.name || c.courseCode || '');
      }
    }
  } else if (course?.courseCode) {
    for (const c of state.allCourses || []) {
      if (c.selected && c.id !== course.id && c.courseCode === course.courseCode && c.selectedRank != null) {
        const g = String(c.selectedRank);
        if (!localUsedBy.has(g)) localUsedBy.set(g, c.teacher || c.name || '');
      }
    }
  }

  return baseTiers.map(t => {
    const grade = String(t.grade);
    const name = String(t.name || ('第' + grade + '志愿'));
    const srv = serverMap ? serverMap.get(grade) : null;
    const disallowedByServer = Boolean(serverMap && !srv);
    const usedByServer = Boolean(srv && (srv.isUse === '1' || srv.isUse === 1 || srv.isUse === true));
    const localHolder = localUsedBy.get(grade) || '';
    const usedLocally = localUsedBy.has(grade);
    const used = usedByServer || usedLocally;
    const disabled = used || disallowedByServer;
    let reason = '';
    if (usedLocally && isSharedPool && localHolder) {
      const shortHolder = localHolder.length > 9 ? (localHolder.slice(0, 8) + '…') : localHolder;
      reason = '已选：' + shortHolder;
    } else if (used) {
      reason = '已占用';
    } else if (disallowedByServer) {
      reason = isSharedPool ? '已被同批通识占用' : '本课不可选';
    }
    return { grade, name, used, disallowed: disallowedByServer, disabled, reason, holder: localHolder };
  });
};

NX.ensureCourseVolunteerOptions = async function (course) {
  if (!course?.id || !NX.state?.isPreselectPhase) return NX.getCourseVolunteerOptions(course);
  const adapter = NX.adapter;
  if (adapter?.fetchCourseVolunteerSlots) {
    await adapter.fetchCourseVolunteerSlots(course).catch(() => null);
  }
  return NX.getCourseVolunteerOptions(course);
};

// ─── Credit & General-Education Section Analytics ─────────────
NX.computeCreditAnalytics = function (selectedInput, stageInput, allInput) {
  const state = NX.state || {};
  const selected = Array.isArray(selectedInput) ? selectedInput : (state.allCourses || []).filter(c => c.selected);
  const stage = Array.isArray(stageInput) ? stageInput : (state.stageCart || []);
  const all = Array.isArray(allInput) ? allInput : (state.allCourses || []);

  const cats = (NX.adapter?.categories || []).map(c => ({ code: c.code, label: c.label }));
  const byCategory = {};
  for (const cat of cats) byCategory[cat.code] = { code: cat.code, label: cat.label, selectedCredits: 0, stageExtraCredits: 0, count: 0 };

  const selectedIds = new Set(selected.map(c => c.id));
  const selectedCourseCodes = new Set(selected.map(c => c.courseCode || c.id));
  let selectedTotal = 0;
  let stageExtraTotal = 0;

  const sectionMap = new Map();
  const ensureSec = name => {
    if (!sectionMap.has(name)) {
      sectionMap.set(name, { name, selectedCredits: 0, stageExtraCredits: 0, selectedCount: 0, stageCount: 0, catalogCount: 0 });
    }
    return sectionMap.get(name);
  };

  for (const c of all) {
    if (c.section) ensureSec(c.section).catalogCount++;
  }

  const seenSelectedCodes = new Set();
  for (const c of selected) {
    const code = String(c.courseCode || c.id || '').trim();
    if (!code || seenSelectedCodes.has(code)) continue;
    seenSelectedCodes.add(code);
    const cr = Number(c.credits) || 0;
    selectedTotal += cr;
    if (byCategory[c.category]) {
      byCategory[c.category].selectedCredits += cr;
      byCategory[c.category].count++;
    }
    if (c.section) {
      const s = ensureSec(c.section);
      s.selectedCredits += cr;
      s.selectedCount++;
    }
  }

  const seenStageCodes = new Set();
  for (const sItem of stage) {
    const live = NX.getCourseById?.(sItem.id) || sItem;
    const code = live.courseCode || live.id;
    if (selectedIds.has(live.id) || selectedCourseCodes.has(code) || seenStageCodes.has(code)) continue;
    seenStageCodes.add(code);
    const cr = Number(live.credits) || 0;
    stageExtraTotal += cr;
    if (byCategory[live.category]) {
      byCategory[live.category].stageExtraCredits += cr;
    }
    const secName = live.section || sItem.section || '';
    if (secName) {
      const sec = ensureSec(secName);
      sec.stageExtraCredits += cr;
      sec.stageCount++;
    }
  }

  const sections = Array.from(sectionMap.values()).sort((a, b) =>
    (b.selectedCredits + b.stageExtraCredits) - (a.selectedCredits + a.stageExtraCredits) ||
    b.catalogCount - a.catalogCount ||
    a.name.localeCompare(b.name, 'zh-CN')
  );

  return {
    selectedTotal: Number(selectedTotal.toFixed(2)),
    stageExtraTotal: Number(stageExtraTotal.toFixed(2)),
    previewTotal: Number((selectedTotal + stageExtraTotal).toFixed(2)),
    creditProfile: state.creditProfile || null,
    categories: cats.map(c => byCategory[c.code]),
    sections,
  };
};

// ─── Manual Pinned Course Capacity Checker (100% 人工触发，绝无后台轮询/自动抢课) ──
NX.MANUAL_CHECK_COOLDOWN_MS = 10000;
NX._manualCheckBusy = false;

NX.addManualCheckLog = function (msg) {
  const now = new Date();
  const ts = String(now.getHours()).padStart(2, '0') + ':' +
    String(now.getMinutes()).padStart(2, '0') + ':' +
    String(now.getSeconds()).padStart(2, '0');
  NX.state.manualCheckLogs.unshift('[' + ts + '] ' + msg);
  if (NX.state.manualCheckLogs.length > 40) NX.state.manualCheckLogs.length = 40;
};

NX.pinCourseForCheck = async function (courseOrId) {
  const course = typeof courseOrId === 'string' ? NX.getCourseById(courseOrId) : courseOrId;
  if (!course?.id) return false;
  if (NX.state.pinnedCourses.some(w => w.id === course.id)) {
    NX.showXkResult({ ok: false, msg: '「' + course.name + '」已在关注清单中' });
    return false;
  }
  NX.state.pinnedCourses.push({
    ...NX.snapshotCourseForStage(course, course.selectedRank),
    lastRemaining: course.remaining || 0,
    lastCapacity: course.capacity || 0,
    lastChecked: 0,
    lastMsg: '待手动查询',
  });
  await NX.saveScoped('pinnedCourses', NX.state.pinnedCourses);
  NX.addManualCheckLog('已加入关注清单：' + course.name + '（' + course.teacher + '）');
  NX.renderPinnedPanel?.();
  NX.filterCourses?.();
  NX.updateStudioStats?.();
  NX.showXkResult({ ok: true, msg: '已加入关注清单（需手动点击查询余量）：' + course.name });
  return true;
};

NX.unpinCourse = async function (id) {
  NX.state.pinnedCourses = NX.state.pinnedCourses.filter(w => w.id !== id);
  await NX.saveScoped('pinnedCourses', NX.state.pinnedCourses);
  NX.renderPinnedPanel?.();
  NX.filterCourses?.();
  NX.updateStudioStats?.();
};

NX.checkSingleCourseCapacity = async function (courseOrId) {
  const adapter = NX.getAdapter();
  const course = typeof courseOrId === 'string' ? NX.getCourseById(courseOrId) : courseOrId;
  if (!course?.id) return null;
  const entry = await adapter.fetchLiveCapacity(course);
  if (entry) {
    NX.state.capacityMap[course.id] = entry;
    const poolItem = NX.getCourseById(course.id);
    if (poolItem) {
      poolItem.capacity = entry.capacity;
      poolItem.enrolled = entry.enrolled;
      poolItem.remaining = entry.remaining;
      poolItem.isFull = entry.remaining <= 0;
      poolItem.available = entry.remaining > 0;
      if (entry.volunteers) poolItem.volunteers = entry.volunteers;
    }
    const pinned = NX.state.pinnedCourses.find(p => p.id === course.id);
    if (pinned) {
      const occ = NX.occupancyOf(poolItem || course);
      pinned.lastRemaining = occ.remaining;
      pinned.lastCapacity = occ.cap;
      pinned.lastChecked = Date.now();
      pinned.lastMsg = occ.isVolunteerBased
        ? ('已报 ' + occ.applied + '/' + occ.cap)
        : (occ.remaining > 0 ? ('发现余量 ' + occ.remaining + '/' + occ.cap) : ('已满 (' + occ.applied + '/' + occ.cap + ')'));
    }
  }
  return entry;
};

// 人工点击刷新关注清单：强制 10 秒冷却 + 串行低速逐门查询 + 绝不自动提交选课
NX.manualRefreshPinned = async function (opts = {}) {
  if (NX._manualCheckBusy) return { ok: false, msg: '正在查询余量，请稍候…' };
  const list = NX.state.pinnedCourses || [];
  if (!list.length) {
    NX.showXkResult({ ok: false, msg: '关注清单为空，可先在左侧卡片点击「关注余量」' });
    return { ok: false, msg: '关注清单为空' };
  }
  const now = Date.now();
  const cooldown = opts.bypassCooldown ? 0 : NX.MANUAL_CHECK_COOLDOWN_MS;
  if (cooldown > 0 && now - NX.state.lastManualCheckAt < cooldown) {
    const left = Math.ceil((cooldown - (now - NX.state.lastManualCheckAt)) / 1000);
    const msg = '为保护教务系统稳定，请 ' + left + ' 秒后再手动刷新';
    NX.showXkResult({ ok: false, msg });
    return { ok: false, msg, throttled: true };
  }

  NX._manualCheckBusy = true;
  NX.state.lastManualCheckAt = now;
  let foundCount = 0;
  try {
    for (const item of list) {
      try {
        const cap = await NX.checkSingleCourseCapacity(item);
        if (cap && cap.remaining > 0) {
          foundCount++;
          NX.addManualCheckLog('发现余量：' + item.name + '（余 ' + cap.remaining + '/' + cap.capacity + '）— 请手动点击选课');
        } else if (cap) {
          NX.addManualCheckLog('已满：' + item.name + '（' + cap.enrolled + '/' + cap.capacity + '）');
        }
      } catch (err) {
        item.lastMsg = err.message || '查询失败';
        NX.addManualCheckLog('查询异常（' + item.name + '）：' + item.lastMsg);
        if (err.code === 'SESSION_EXPIRED' || err.code === 'CIRCUIT_OPEN') break;
      }
      await new Promise(r => setTimeout(r, 800));
    }
    await NX.saveScoped('pinnedCourses', NX.state.pinnedCourses);
    NX.renderPinnedPanel?.();
    NX.filterCourses?.();
    NX.showXkResult({
      ok: true,
      msg: foundCount > 0
        ? ('查询完成：发现 ' + foundCount + ' 门关注课程有空位，请手动点击「选课」提交')
        : '查询完成：当前关注课程暂无空余名额',
    });
    return { ok: true, foundCount };
  } finally {
    NX._manualCheckBusy = false;
  }
};

// ─── Custom Manual Events ─────────────────────────────────────
NX.addManualEvent = async function (evt) {
  const name = String(evt?.name || '').trim();
  const day = parseInt(evt?.day, 10);
  const begin = String(evt?.begin || '').trim();
  const end = String(evt?.end || '').trim();
  if (!name) return { ok: false, msg: '请输入活动名称' };
  const bMin = NX.pvToMin(begin), eMin = NX.pvToMin(end);
  if (!(day >= 1 && day <= 7) || !Number.isFinite(bMin) || !Number.isFinite(eMin) || bMin >= eMin) {
    return { ok: false, msg: '起止时间无效：需 HH:MM 且开始早于结束' };
  }
  const id = 'manual-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
  const entry = { id, name, day, begin, end, weekText: String(evt?.weekText || '').trim(), manual: true, credits: 0 };
  NX.state.manualEvents.push(entry);
  await NX.saveScoped('manualEvents', NX.state.manualEvents);
  NX.invalidatePreview();
  NX.renderPreviewTT?.(NX.getPreviewCourses());
  NX.renderStageCart?.();
  NX.filterCourses?.();
  return { ok: true, entry };
};

NX.removeManualEvent = async function (id) {
  const idx = NX.state.manualEvents.findIndex(e => String(e.id) === String(id));
  if (idx < 0) return;
  const name = NX.state.manualEvents[idx].name;
  NX.state.manualEvents.splice(idx, 1);
  await NX.saveScoped('manualEvents', NX.state.manualEvents);
  NX.invalidatePreview();
  NX.renderPreviewTT?.(NX.getPreviewCourses());
  NX.renderStageCart?.();
  NX.filterCourses?.();
  NX.showXkResult({ ok: true, msg: '已删除自定义占用「' + name + '」' });
};

// ─── Toast & Modals ───────────────────────────────────────────
let _toastTimer = null;
NX.hideXkResult = function () {
  clearTimeout(_toastTimer);
  const toast = NX.state.$?.('xjtucourses-toast');
  if (toast) toast.style.display = 'none';
};

NX.showXkResult = function (res) {
  const toast = NX.state.$?.('xjtucourses-toast');
  if (!toast) return;
  toast.className = res?.ok ? 'nx-toast nx-toast-ok' : 'nx-toast nx-toast-err';
  toast.textContent = res?.msg || (res?.ok ? '操作成功' : '操作失败');
  toast.style.display = 'block';
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { toast.style.display = 'none'; }, res?.ok ? 3200 : 4800);
};

NX.confirmModal = function (opts = {}) {
  const $ = NX.state?.$;
  const mask = $?.('xjtucourses-modal');
  const titleEl = $?.('xjtucourses-modal-title');
  const bodyEl = $?.('xjtucourses-modal-body');
  if (!mask || !titleEl || !bodyEl) {
    const ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
      ? window.confirm((opts.title ? opts.title + '\n\n' : '') + (opts.message || ''))
      : true;
    return Promise.resolve(ok);
  }
  titleEl.textContent = opts.title || '确认操作';
  bodyEl.innerHTML =
    '<div style="font-size:13px;color:var(--nx-ink);line-height:1.65;white-space:pre-line;margin-bottom:16px">' + NX.esc(opts.message || '') + '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">' +
      '<button type="button" class="nx-stage-btn" id="nx-cfm-cancel">' + NX.esc(opts.cancelText || '取消') + '</button>' +
      (opts.extraText ? '<button type="button" class="nx-stage-btn" id="nx-cfm-extra">' + NX.esc(opts.extraText) + '</button>' : '') +
      '<button type="button" class="nx-stage-btn is-primary" id="nx-cfm-ok"' +
        (opts.danger ? ' style="background:var(--nx-red);border-color:var(--nx-red);color:#fff"' : '') + '>' +
        NX.esc(opts.okText || '确认') +
      '</button>' +
    '</div>';
  mask.classList.add('show');
  return new Promise(resolve => {
    let settled = false;
    const closeBtn = $('xjtucourses-modal-close');
    const prevClose = closeBtn?.onclick;
    const prevMask = mask.onclick;
    const done = val => {
      if (settled) return;
      settled = true;
      mask.classList.remove('show');
      if (closeBtn) closeBtn.onclick = prevClose || (() => mask.classList.remove('show'));
      mask.onclick = prevMask || (e => { if (e.target === mask) mask.classList.remove('show'); });
      resolve(val);
    };
    const okBtn = $('nx-cfm-ok');
    const cancelBtn = $('nx-cfm-cancel');
    const extraBtn = $('nx-cfm-extra');
    if (okBtn) okBtn.onclick = () => done(opts.extraText ? 'ok' : true);
    if (extraBtn) extraBtn.onclick = () => done('extra');
    if (cancelBtn) cancelBtn.onclick = () => done(opts.extraText ? 'cancel' : false);
    if (closeBtn) closeBtn.onclick = () => done(opts.extraText ? 'cancel' : false);
    mask.onclick = e => { if (e.target === mask) done(opts.extraText ? 'cancel' : false); };
  });
};

NX.promptModal = function (opts = {}) {
  const $ = NX.state?.$;
  const mask = $?.('xjtucourses-modal');
  const titleEl = $?.('xjtucourses-modal-title');
  const bodyEl = $?.('xjtucourses-modal-body');
  if (!mask || !titleEl || !bodyEl) {
    const val = typeof window !== 'undefined' && typeof window.prompt === 'function'
      ? window.prompt((opts.title ? opts.title + '\n' : '') + (opts.message || ''), opts.defaultValue ?? '')
      : null;
    return Promise.resolve(val);
  }
  titleEl.textContent = opts.title || '请输入';
  bodyEl.innerHTML =
    '<div class="nx-manual-form">' +
      (opts.message ? '<div style="font-size:12.5px;color:var(--nx-ink-soft);line-height:1.6;white-space:pre-line">' + NX.esc(opts.message) + '</div>' : '') +
      '<input type="text" id="nx-prm-input" class="nx-inp" value="' + NX.esc(opts.defaultValue ?? '') + '" placeholder="' + NX.esc(opts.placeholder || '') + '">' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px">' +
        '<button type="button" class="nx-stage-btn" id="nx-prm-cancel">' + NX.esc(opts.cancelText || '取消') + '</button>' +
        '<button type="button" class="nx-stage-btn is-primary" id="nx-prm-ok">' + NX.esc(opts.okText || '确定') + '</button>' +
      '</div>' +
    '</div>';
  mask.classList.add('show');
  const inp = $('nx-prm-input');
  if (inp) { inp.focus(); inp.select?.(); }
  return new Promise(resolve => {
    let settled = false;
    const closeBtn = $('xjtucourses-modal-close');
    const prevClose = closeBtn?.onclick;
    const prevMask = mask.onclick;
    const done = val => {
      if (settled) return;
      settled = true;
      mask.classList.remove('show');
      if (closeBtn) closeBtn.onclick = prevClose || (() => mask.classList.remove('show'));
      mask.onclick = prevMask || (e => { if (e.target === mask) mask.classList.remove('show'); });
      resolve(val);
    };
    const submit = () => done(inp ? inp.value : '');
    if ($('nx-prm-ok')) $('nx-prm-ok').onclick = submit;
    if ($('nx-prm-cancel')) $('nx-prm-cancel').onclick = () => done(null);
    if (closeBtn) closeBtn.onclick = () => done(null);
    mask.onclick = e => { if (e.target === mask) done(null); };
    if (inp) inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } };
  });
};

NX.confirmDrop = function (course) {
  const $ = NX.state.$;
  const mask = $('xjtucourses-drop-modal');
  if (!mask) {
    return Promise.resolve(typeof window !== 'undefined' && typeof window.confirm === 'function'
      ? window.confirm('确认退选「' + (course.name || '') + '（' + (course.teacher || '') + '）」？')
      : true);
  }
  $('xjtucourses-drop-title2').textContent = '确认退选「' + (course.name || course.id) + '」？';
  $('xjtucourses-drop-sub').textContent = [
    course.teacher ? '授课教师：' + course.teacher : '',
    course.timeText ? '上课时间：' + course.timeText : '',
    course.campusName ? '校区：' + course.campusName : '',
    '正选/补退选阶段热门课程退选后名额可能立刻被他人选走，请谨慎操作。',
  ].filter(Boolean).join('\n');
  mask.classList.add('show');
  return new Promise(resolve => {
    const done = val => { mask.classList.remove('show'); resolve(val); };
    $('xjtucourses-drop-ok').onclick = () => done(true);
    $('xjtucourses-drop-no').onclick = () => done(false);
    $('xjtucourses-drop-no2').onclick = () => done(false);
    mask.onclick = e => { if (e.target === mask) done(false); };
  });
};
