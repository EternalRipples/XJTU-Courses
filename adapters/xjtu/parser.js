// ═══════════════════════════════════════════════════════════════
// Adapter [XJTU] — Parser: 将西交 xsxkapp 原始 JSON / DOM / sessionStorage
// 严格映射为工作台统一标准数据模型 (StandardCourse / StandardScheduleSlot)
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));
NX._xjtu = NX._xjtu || {};

const _DAY_MAP = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7 };

function safeJsonParse(raw, fallback = null) {
  if (!raw || typeof raw !== 'string') return fallback;
  try { return JSON.parse(raw); } catch (e) { return fallback; }
}

// 解析轮次对象中的 displayTJKC / displayFANKC / displayFAWKC / displayXGXK / displayTYKC / displaySYKC 开放开关
NX._xjtu.extractEnabledCategories = function (batchObj) {
  if (!batchObj || typeof batchObj !== 'object') return null;
  const out = {};
  let found = false;
  for (const cat of NX._xjtu.CATEGORIES || []) {
    const key = 'display' + cat.code;
    if (batchObj[key] !== undefined && batchObj[key] !== null && batchObj[key] !== '') {
      out[cat.code] = String(batchObj[key]) === '1' || batchObj[key] === true;
      found = true;
    }
  }
  return found ? out : null;
};

// ─── SessionStorage / Page Context Reader ─────────────────────
// 不强依赖页面 DOM 结构，优先读取 xsxkapp 前端写入的 sessionStorage 键
NX._xjtu.readSession = function (storage) {
  const ss = storage || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  const out = {
    token: '',
    studentCode: '',
    studentName: '',
    majorName: '',
    creditProfile: null,
    grade: 0,
    campusId: '1',
    batchCode: '',
    batchName: '',
    batchType: '',
    isMajor: '1',
    enabledCategories: null,
    activeCategory: 'TJKC',
  };
  if (!ss) return out;
  try {
    out.token = ss.getItem('token') || '';
    if (!out.token && typeof location !== 'undefined' && location.search) {
      out.token = new URLSearchParams(location.search).get('token') || '';
    }
    const stu = safeJsonParse(ss.getItem('studentInfo'), {}) || {};
    const curBatch = safeJsonParse(ss.getItem('currentBatch'), {}) || {};
    const curCampus = safeJsonParse(ss.getItem('currentCampus'), {}) || {};

    out.studentCode = String(stu.code || stu.studentCode || stu.xh || '').trim();
    out.studentName = String(stu.name || stu.studentName || '').trim();
    out.majorName = String(stu.majorName || stu.departmentName || stu.zymc || '').trim();
    const parseCreditNum = v => {
      if (v === null || v === undefined || v === '') return null;
      const n = parseFloat(v);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    const totalReq = parseCreditNum(stu.totalCredit);
    const earnedCr = parseCreditNum(stu.getCredit);
    const remainCr = parseCreditNum(stu.needCredit);
    if (totalReq != null || earnedCr != null || remainCr != null) {
      out.creditProfile = { totalRequired: totalReq, earned: earnedCr, remaining: remainCr };
    }

    const gNum = parseInt(stu.grade || stu.nj || '', 10);
    if (gNum >= 1 && gNum <= 6) out.grade = gNum;
    else if (gNum >= 2018 && gNum <= 2035) {
      const nowY = new Date().getFullYear();
      const nowM = new Date().getMonth() + 1;
      out.grade = Math.max(1, Math.min(5, nowY - gNum + (nowM >= 8 ? 1 : 0)));
    }

    out.campusId = String(curCampus.code || stu.campus || '1').trim() || '1';
    if (stu.isMajor !== undefined && stu.isMajor !== null && String(stu.isMajor).trim() !== '') {
      out.isMajor = String(stu.isMajor).trim();
    }
    const batchSrc = stu.electiveBatch || curBatch || {};
    out.batchCode = String(batchSrc.code || curBatch.code || '').trim();
    out.batchName = String(batchSrc.name || curBatch.name || '').trim();
    out.batchType = String(batchSrc.typeCode || curBatch.typeCode || '').trim();
    out.enabledCategories = NX._xjtu.extractEnabledCategories(curBatch) || NX._xjtu.extractEnabledCategories(stu.electiveBatch);

    const tct = ss.getItem('teachingClassType');
    if (tct && NX._xjtu.CATEGORY_MAP[tct]) out.activeCategory = tct;
  } catch (e) {
    console.warn(NX.TAG, '[xjtu-adapter] readSession error:', e);
  }
  return out;
};

// ─── XJTU Time & Week Parsing ─────────────────────────────────
// 按段分别解析单双周（兼容 "1-8周(单),9-16周"、"1-8(单),9-16周"、"第1周-第16周"、"1-4周(单),6-12周(双)"、"1-3,10-11周" 等复合格式）
NX._xjtu.parseWeekSet = function (text) {
  const s = String(text || '')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/[—–~～]/g, '-')
    .trim();
  if (!s) return null;

  const cleaned = s
    .replace(/星期[一二三四五六日天1-7]/g, ' ')
    .replace(/周[一二三四五六日天]/g, ' ')
    .replace(/第?\d+\s*节\s*-\s*第?\d+\s*节/g, ' ')
    .replace(/第?\d+\s*-\s*\d+\s*节/g, ' ')
    .replace(/第?\d+\s*节/g, ' ')
    .replace(/\d{1,2}:\d{2}/g, ' ')
    .replace(/第\s*(\d+)\s*周\s*-\s*第?\s*(\d+)\s*周/g, '$1-$2周');

  const weeks = new Set();
  const addRangeChunk = (numExpr, parity) => {
    const isOdd = parity === '单';
    const isEven = parity === '双';
    const re = /(\d+)(?:\s*-\s*第?\s*(\d+))?/g;
    let m;
    while ((m = re.exec(numExpr)) !== null) {
      const a = parseInt(m[1], 10);
      const b = m[2] ? parseInt(m[2], 10) : a;
      if (a >= 1 && a <= 30 && b >= a && b <= 30) {
        for (let w = a; w <= b; w++) {
          if (isOdd && w % 2 === 0) continue;
          if (isEven && w % 2 === 1) continue;
          weeks.add(w);
        }
      }
    }
  };
  const parseClausePieces = (clauseText, defaultParity) => {
    for (const rawPiece of String(clauseText || '').split(/[,、]+/)) {
      const piece = rawPiece.trim();
      if (!piece) continue;
      const pm = /(?:\((单|双)\)|(单|双))/.exec(piece);
      const parity = pm ? (pm[1] || pm[2]) : (defaultParity || '');
      addRangeChunk(piece, parity);
    }
  };

  // 1. 优先严格匹配带「周」字的片段，避免误将教室号/杂项数字当成周次
  //    兼容 1-8周(单),9-16周 / 1-8(单),9-16周 / 1-4(单),6-12(双)周 / 1-8单周 / 第1周-第16周
  const explicitRe = /((?:第?\s*\d+(?:\s*-\s*第?\s*\d+)?(?:\s*(?:\((?:单|双)\)|单|双))?(?:\s*[,、]\s*第?\s*\d+(?:\s*-\s*第?\s*\d+)?(?:\s*(?:\((?:单|双)\)|单|双))?)*))\s*周(?:\s*(?:\((单|双)\)|(单|双)))?/g;
  let match;
  while ((match = explicitRe.exec(cleaned)) !== null) {
    const trailingParity = match[2] || match[3] || '';
    parseClausePieces(match[1], trailingParity);
  }

  // 2. 纯周次简写（如手动输入的 "1-16"、"1-8(单),9-16"）仅当整串不含其他文字时兜底解析
  if (weeks.size === 0 && /^[\d\s,\-、()单双第]+$/.test(cleaned.trim())) {
    parseClausePieces(cleaned, '');
  }

  if (weeks.size > 0) return weeks;

  const hasOdd = /\(单\)|单周/.test(cleaned);
  const hasEven = /\(双\)|双周/.test(cleaned);
  if (hasOdd !== hasEven) {
    for (let w = 1; w <= 16; w++) {
      if (hasOdd && w % 2 === 1) weeks.add(w);
      if (hasEven && w % 2 === 0) weeks.add(w);
    }
    return weeks;
  }
  return null;
};

function splitScheduleSegments(raw) {
  const tokens = String(raw || '').split(/[,，;；\n]+/).map(s => s.trim()).filter(Boolean);
  const segs = [];
  let pendingWeeks = [];
  for (const tok of tokens) {
    if (!/节/.test(tok) && /^第?\s*\d+(?:\s*周)?(?:\s*-\s*第?\s*\d+\s*周?)?(?:\s*(?:\((?:单|双)\)|单|双))?\s*周?(?:\s*(?:\((?:单|双)\)|单|双))?$/.test(tok)) {
      pendingWeeks.push(tok);
    } else if (pendingWeeks.length) {
      segs.push(pendingWeeks.join(',') + ',' + tok);
      pendingWeeks = [];
    } else {
      segs.push(tok);
    }
  }
  if (pendingWeeks.length) segs.push(pendingWeeks.join(','));
  return segs;
}

// 兼容西交两种常见节次写法："1-2节" 与 "第1节-第2节" / "第9节"
const _XJTU_SLOT_RE = /(?:星期|周)([一二三四五六日天1-7])\s*第?\s*(\d{1,2})(?:\s*节\s*-\s*第?\s*(\d{1,2})\s*节|\s*-\s*第?\s*(\d{1,2})\s*节|\s*节)/;

NX._xjtu.splitTimePlace = function (raw) {
  const s = String(raw || '').trim();
  if (!s) return { timeText: '', location: '' };
  const norm = s.replace(/（/g, '(').replace(/）/g, ')').replace(/[—–~～]/g, '-');
  const times = [];
  const places = [];
  const seenT = new Set();
  const seenP = new Set();
  for (const seg of splitScheduleSegments(norm)) {
    const m = _XJTU_SLOT_RE.exec(seg);
    let cutIdx = m ? (m.index + m[0].length) : -1;
    if (cutIdx < 0) {
      const lastJie = seg.lastIndexOf('节');
      if (lastJie > 0) cutIdx = lastJie + 1;
    }
    if (cutIdx > 0) {
      const t = seg.slice(0, cutIdx).trim();
      let p = seg.slice(cutIdx).trim();
      // 清洗西交真实楼名重复前缀（如 "外文楼A 外文楼A-601" -> "外文楼A-601"）
      p = p.replace(/^(\S+)\s+(?=\1[-－—\d])/, '');
      if (t && !seenT.has(t)) { seenT.add(t); times.push(t); }
      if (p && !seenP.has(p)) { seenP.add(p); places.push(p); }
    } else if (!seenP.has(seg)) {
      seenP.add(seg);
      places.push(seg);
    }
  }
  return { timeText: times.join('; '), location: places.join(', ') };
};

NX._xjtu.formatTeachingTimeList = function (list) {
  if (!Array.isArray(list) || !list.length) return { timeText: '', location: '' };
  const dayNames = { '1': '一', '2': '二', '3': '三', '4': '四', '5': '五', '6': '六', '7': '日' };
  const times = [];
  const places = [];
  const seenT = new Set();
  const seenP = new Set();
  for (const item of list) {
    if (!item) continue;
    const week = String(item.weekName || item.weeks || '').trim();
    const day = dayNames[String(item.dayOfWeek || '').trim()] || String(item.dayOfWeek || '').trim();
    const b = String(item.beginSection || '').trim();
    const e = String(item.endSection || b).trim();
    const sec = b ? (b === e ? b + '节' : b + '-' + e + '节') : '';
    const part = [week, day ? '星期' + day : '', sec].filter(Boolean).join(' ');
    if (part && !seenT.has(part)) { seenT.add(part); times.push(part); }
    const loc = String(item.teachingPlace || item.classroom || '').trim();
    if (loc && !seenP.has(loc)) { seenP.add(loc); places.push(loc); }
  }
  return { timeText: times.join('; '), location: places.join(', ') };
};

NX._xjtu.scheduleSig = function (course) {
  const m = course?._adapterMeta;
  if (!m) return '';
  return (m.teachingPlace || '') + '|' + (Array.isArray(m.teachingTimeList) ? m.teachingTimeList.length : '');
};

/**
 * 解析标准课程对象在指定作息（winter/summer）下的标准时间段数组 StandardScheduleSlot[]
 */
NX._xjtu.parseSchedule = function (course, season) {
  if (!course) return [];
  const curSeason = season || NX.state?.season || 'winter';
  const campusId = String(course.campusId || '');
  const campusName = String(course.campusName || NX.campusNameOf(campusId) || '');
  const meta = course._adapterMeta || {};

  const out = [];
  const seen = new Set();
  const push = item => {
    const k = item.day + '|' + item.begin + '|' + item.end + '|' + (item.weekText || '');
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ ...item, campusId, campusName });
  };

  // 1. 结构化 teachingTimeList（XGXK 接口）
  const ttl = Array.isArray(meta.teachingTimeList) ? meta.teachingTimeList : null;
  if (ttl && ttl.length) {
    for (const t of ttl) {
      const day = _DAY_MAP[String(t.dayOfWeek || '').trim()];
      const bSec = parseInt(t.beginSection, 10);
      const eSec = parseInt(t.endSection || t.beginSection, 10);
      if (day >= 1 && day <= 7 && bSec >= 1 && eSec >= bSec) {
        const [begin, end] = NX._xjtu.getPeriodRange(bSec, eSec, curSeason);
        const weekText = String(t.weekName || t.weeks || '').trim();
        push({
          day,
          begin,
          end,
          beginSec: bSec,
          endSec: eSec,
          slot: bSec === eSec ? (bSec + '节') : (bSec + '-' + eSec + '节'),
          weekText,
          weeks: NX._xjtu.parseWeekSet(weekText),
          location: String(t.teachingPlace || t.classroom || course.location || '').trim(),
        });
      }
    }
    if (out.length) return out;
  }

  // 2. 西交复合时间文本（"1-16周 星期一 1-2节 中2-1200, ..."）
  const raw = String(meta.teachingPlace || course.timeText || '')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/[—–~～]/g, '-');

  if (raw.trim()) {
    for (const seg of splitScheduleSegments(raw)) {
      const m = _XJTU_SLOT_RE.exec(seg);
      if (m) {
        const day = _DAY_MAP[m[1]];
        const bSec = parseInt(m[2], 10);
        const endRaw = m[3] || m[4];
        const eSec = endRaw ? parseInt(endRaw, 10) : bSec;
        if (day >= 1 && day <= 7 && bSec >= 1 && eSec >= bSec && eSec <= 14) {
          const [begin, end] = NX._xjtu.getPeriodRange(bSec, eSec, curSeason);
          const before = seg.slice(0, m.index).trim();
          const after = seg.slice(m.index + m[0].length).trim();
          const afterWeek = /^\(([^)]*周[^)]*)\)/.exec(after);
          const weekText = before || (afterWeek ? afterWeek[1] : '');
          const loc = (afterWeek ? after.slice(afterWeek[0].length).trim() : after)
            .replace(/^(\S+)\s+(?=\1[-－—\d])/, '');
          push({
            day,
            begin,
            end,
            beginSec: bSec,
            endSec: eSec,
            slot: bSec === eSec ? (bSec + '节') : (bSec + '-' + eSec + '节'),
            weekText,
            weeks: NX._xjtu.parseWeekSet(weekText),
            location: loc || course.location || '',
          });
        }
      }
    }
  }
  return out;
};

// ─── Raw XJTU JSON → StandardCourse Normalizer ────────────────
NX._xjtu.extractVolunteerCounts = function (obj) {
  if (!obj || typeof obj !== 'object') return null;
  // numberOfFirstVolunteer 已在开源项目确认；第 2~5 志愿字段为待真机验证扩展映射
  const fields = [
    ['numberOfFirstVolunteer', 'firstVolunteer', 'zy1'],
    ['numberOfSecondVolunteer', 'secondVolunteer', 'zy2'],
    ['numberOfThirdVolunteer', 'thirdVolunteer', 'zy3'],
    ['numberOfFourthVolunteer', 'fourthVolunteer', 'zy4'],
    ['numberOfFifthVolunteer', 'fifthVolunteer', 'zy5'],
  ];
  const counts = [];
  let hasAny = false;
  for (const keys of fields) {
    let val = null;
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
        const n = parseInt(obj[k], 10);
        if (Number.isFinite(n) && n >= 0) { val = n; hasAny = true; break; }
      }
    }
    counts.push(val);
  }
  if (!hasAny && Array.isArray(obj.volunteerCountList) && obj.volunteerCountList.length) {
    for (let i = 0; i < Math.min(5, obj.volunteerCountList.length); i++) {
      const n = parseInt(obj.volunteerCountList[i], 10);
      if (Number.isFinite(n) && n >= 0) { counts[i] = n; hasAny = true; }
    }
  }
  return hasAny ? counts : null;
};

NX._xjtu.normalizeCourse = function (raw, categoryCode, parentCourse) {
  const p = parentCourse || {};
  const tc = raw || {};
  const cat = String(categoryCode || tc.teachingClassType || tc.classType || tc.category || p.teachingClassType || 'TJKC').toUpperCase();
  const catMeta = NX._xjtu.CATEGORY_MAP[cat] || { code: cat, label: cat, short: cat };

  const id = String(tc.teachingClassID || tc.teachingClassId || tc.jxbid || tc.id || '').trim();
  const courseCode = String(tc.courseNumber || p.courseNumber || tc.kch || p.kch || tc.courseNum || tc.courseCode || '').trim();
  let name = String(tc.courseName || p.courseName || tc.kcm || p.kcm || tc.name || '').trim();
  const sportName = String(tc.sportName || '').trim();
  if (cat === 'TYKC' && sportName && name && !name.includes(sportName)) {
    name = name + '-' + sportName;
  }

  const teacher = String(tc.teacherName || p.teacherName || tc.teacher || tc.skjs || '').trim() || '待定';
  const department = String(tc.departmentName || p.departmentName || tc.department || tc.kkdw || p.kkdw || tc.unitName || p.unitName || '').trim();
  const creditRaw = tc.credit ?? p.credit ?? tc.credits ?? tc.xf ?? p.xf ?? 0;
  const credits = Number.isFinite(parseFloat(creditRaw)) ? parseFloat(creditRaw) : 0;

  const campusId = String(tc.campus || p.campus || tc.campusId || NX.state?.campusId || '1').trim();
  const campusName = String(tc.campusName || p.campusName || NX.campusNameOf(campusId)).trim();

  const ttl = Array.isArray(tc.teachingTimeList) && tc.teachingTimeList.length
    ? tc.teachingTimeList
    : (Array.isArray(p.teachingTimeList) ? p.teachingTimeList : (Array.isArray(tc._adapterMeta?.teachingTimeList) ? tc._adapterMeta.teachingTimeList : null));

  let timeText = String(tc.classTime || tc.timeText || tc.time || '').trim();
  let location = String(tc.location || '').trim();
  const rawTeachingPlace = String(tc.teachingPlace || p.teachingPlace || tc._adapterMeta?.teachingPlace || '').trim();

  if (ttl && ttl.length) {
    const f = NX._xjtu.formatTeachingTimeList(ttl);
    if (!timeText) timeText = f.timeText;
    if (!location) location = f.location || rawTeachingPlace;
  } else if (rawTeachingPlace) {
    const sp = NX._xjtu.splitTimePlace(rawTeachingPlace);
    if (!timeText) timeText = sp.timeText;
    if (!location) location = sp.location;
  }

  const capacity = Math.max(0, parseInt(tc.classCapacity ?? p.classCapacity ?? tc.capacity ?? 0, 10) || 0);
  const enrolled = Math.max(0, parseInt(tc.numberOfSelected ?? p.numberOfSelected ?? tc.enrolled ?? tc.selectedCount ?? 0, 10) || 0);
  const remaining = capacity > 0 ? Math.max(0, capacity - enrolled) : 0;
  const isFull = tc.isFull === '1' || tc.isFull === true || (capacity > 0 && remaining <= 0);
  const available = capacity > 0 ? (!isFull && remaining > 0) : false;

  const categoryLabel = String(
    tc.publicCourseTypeName || p.publicCourseTypeName ||
    tc.courseTypeName || p.courseTypeName ||
    tc.typeName || p.typeName || tc.categoryLabel || catMeta.label
  ).trim();
  const courseNature = String(tc.courseNatureName || p.courseNatureName || tc.courseNature || p.courseNature || '').trim();

  // 真机核对：西交真实备注字段为 extInfo（如体育限选提示）与 showContents（如通识扩容通知）
  const section = String(tc.courseSection || p.courseSection || '').trim();
  const examType = String(tc.examTypeName || p.examTypeName || '').trim();
  const examTime = String(tc.examTime || p.examTime || '').trim();
  const language = String(tc.courselanguage || tc.courseLanguage || p.courselanguage || '').trim();
  const teachingMethod = String(tc.teachingMethod || p.teachingMethod || '').trim();

  const prerequisites = [];
  const pushPre = (nm, code, mustPass) => {
    const label = String(nm || code || '').trim();
    if (!label) return;
    const suffix = (mustPass === '1' || mustPass === true) ? '（需通过）' : '';
    const text = label + suffix;
    if (!prerequisites.includes(text)) prerequisites.push(text);
  };
  pushPre(tc.preCourseName || p.preCourseName, tc.preCourseNumber || p.preCourseNumber, tc.preCourseMustPass ?? p.preCourseMustPass);
  pushPre(tc.preCourseName2 || p.preCourseName2, tc.preCourseNumber2 || p.preCourseNumber2, tc.preCourseMustPass ?? p.preCourseMustPass);

  const parseOptInt = v => {
    if (v === null || v === undefined || v === '') return null;
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const limitGenderFlag = tc.limitGender === '1' || tc.limitGender === true || p.limitGender === '1';
  const maleCap = parseOptInt(tc.capacityOfMale ?? p.capacityOfMale);
  const maleUsed = parseOptInt(tc.numberOfMale ?? p.numberOfMale);
  const femaleCap = parseOptInt(tc.capacityOfFemale ?? p.capacityOfFemale);
  const femaleUsed = parseOptInt(tc.numberOfFemale ?? p.numberOfFemale);
  const hasGenderNums = (maleCap != null && maleCap > 0) || (femaleCap != null && femaleCap > 0);
  const genderQuota = (limitGenderFlag || hasGenderNums)
    ? { limited: true, maleCap, maleUsed, femaleCap, femaleUsed }
    : null;

  const altEnabled = tc.isCanAlternate === '1' || tc.isCanAlternate === true || p.isCanAlternate === '1';
  const altCap = parseOptInt(tc.alternateCapacity ?? p.alternateCapacity);
  const altStatus = String(tc.alternateStatus || p.alternateStatus || '').trim();
  const waitlist = (altEnabled || (altCap != null && altCap > 0))
    ? { enabled: true, capacity: altCap, status: altStatus }
    : null;

  const serverConflict = (tc.isConflict === '1' || tc.isConflict === true || tc.conflictDesc)
    ? String(tc.conflictDesc || '教务系统提示时间或选课规则冲突').trim()
    : '';
  const hasTextbook = tc.hasBook === '1' || tc.needBook === '1' || tc.hasBook === true;

  const remarkParts = [];
  const pushRemark = txt => {
    const clean = String(txt || '').trim();
    if (clean && !remarkParts.includes(clean)) remarkParts.push(clean);
  };
  pushRemark(tc.extInfo || p.extInfo);
  pushRemark(tc.showContents || p.showContents);
  pushRemark(tc.teachingClassRemark || tc.remark || p.remark || tc.courseRemark || tc.conflictDesc);
  if (section) pushRemark('通识板块：' + section);
  if (limitGenderFlag) pushRemark('限性别选课');
  if (examType) pushRemark('考核：' + examType);
  const remark = remarkParts.join(' · ');

  const rawServerChosenVol = tc.chooseVolunteer ?? tc.volunteerGrade ?? null;
  const parsedServerVol = rawServerChosenVol !== null && rawServerChosenVol !== '' && Number.isFinite(parseInt(rawServerChosenVol, 10))
    ? parseInt(rawServerChosenVol, 10) : null;
  const rankRaw = rawServerChosenVol ?? tc.selectedRank ?? null;
  const selectedRank = rankRaw !== null && rankRaw !== '' && Number.isFinite(parseInt(rankRaw, 10))
    ? parseInt(rankRaw, 10) : null;

  const volunteers = NX._xjtu.extractVolunteerCounts(tc) || NX._xjtu.extractVolunteerCounts(p) || (Array.isArray(tc.volunteers) ? tc.volunteers : null);

  // 真机核对：西交教学班已选标记字段为 isChoose（父课程为 selected），部分结果接口仅返回 chooseVolunteer，courseResult.do 含 canDelete
  const isSelected = tc.isChoose === '1' || tc.isChoose === true ||
    tc.isChosen === '1' || tc.isChosen === true || tc.selected === true ||
    (parsedServerVol != null && parsedServerVol >= 1);
  const canDelete = !(tc.canDelete === '0' || tc.canDelete === false);

  return {
    id,
    courseCode: courseCode || id,
    name: name || courseCode || id,
    teacher,
    department,
    credits,
    hours: String(tc.hours || p.hours || tc.xs || p.xs || ''),
    category: cat,
    categoryLabel,
    courseNature,
    section,
    examType,
    examTime,
    language,
    teachingMethod,
    prerequisites,
    genderQuota,
    waitlist,
    serverConflict,
    hasTextbook,
    campusId,
    campusName,
    timeText,
    location,
    capacity,
    enrolled,
    remaining,
    isFull,
    available,
    volunteers,
    selected: isSelected,
    selectedRank,
    canDelete,
    remark,
    _adapterMeta: {
      capacitySuffix: String(tc.capacitySuffix || tc._adapterMeta?.capacitySuffix || ''),
      teachingPlace: rawTeachingPlace,
      teachingTimeList: ttl,
      sportName,
      courseTypeCode: String(tc.courseType || p.type || tc.publicCourseType || ''),
      teachingMethod,
      courseSection: section,
      limitGender: limitGenderFlag ? '1' : '0',
      isMajor: String(tc.isMajor ?? p.isMajor ?? tc._adapterMeta?.isMajor ?? '1'),
      selectStatus: String(tc.selectStatus || tc._adapterMeta?.selectStatus || ''),
    },
  };
};

NX._xjtu.parseCatalogResponse = function (apiData, categoryCode) {
  const cat = String(categoryCode || 'TJKC').toUpperCase();
  const diagSource = 'parser:' + cat;

  // 真机核对：本轮未开放分类（如 displayFANKC=0 / displayFAWKC=0）时服务端返回 code=1 且 dataList=null
  if (apiData && typeof apiData === 'object' && !Array.isArray(apiData)) {
    const codeStr = String(apiData.code ?? '');
    if ('dataList' in apiData && (apiData.dataList === null || apiData.dataList === undefined) && (codeStr === '1' || codeStr === '0' || codeStr === '')) {
      NX.clearModuleDegraded?.('cat:' + cat);
      return [];
    }
    if (codeStr && codeStr !== '1' && !('dataList' in apiData) && !('data' in apiData)) {
      const serverMsg = String(apiData.msg || '本轮次暂未开放该分类或无可用课程').trim();
      NX.setModuleDegraded?.('cat:' + cat, {
        module: cat,
        kind: 'unavailable',
        reason: serverMsg,
      });
      return [];
    }
  }

  const rawList = Array.isArray(apiData)
    ? apiData
    : (apiData?.dataList || apiData?.data?.list || apiData?.data?.dataList || apiData?.rows || apiData?.datas || null);

  if (!Array.isArray(rawList)) {
    const keys = apiData && typeof apiData === 'object' ? Object.keys(apiData).slice(0, 8).join(', ') : typeof apiData;
    const msg = '分类「' + cat + '」返回结构与预期不符（未找到 dataList 数组，顶层字段：' + (keys || '空') + '）';
    NX.diag?.recordError?.(diagSource, new Error(msg));
    NX.setModuleDegraded?.('cat:' + cat, {
      module: cat,
      kind: 'schema',
      reason: msg,
    });
    return [];
  }

  const out = [];
  const seen = new Set();
  let itemErrors = 0;
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    try {
      if (Array.isArray(item.tcList) && item.tcList.length > 0) {
        for (const tc of item.tcList) {
          try {
            const c = NX._xjtu.normalizeCourse(tc, cat, item);
            if (c.id && !seen.has(c.id)) { seen.add(c.id); out.push(c); }
          } catch (innerErr) {
            itemErrors++;
          }
        }
      } else if (item.teachingClassID || item.teachingClassId || item.jxbid || item.id) {
        const c = NX._xjtu.normalizeCourse(item, cat, null);
        if (c.id && !seen.has(c.id)) { seen.add(c.id); out.push(c); }
      }
    } catch (itemErr) {
      itemErrors++;
    }
  }

  if (rawList.length > 0 && out.length === 0) {
    const sampleKeys = Object.keys(rawList[0] || {}).slice(0, 10).join(', ');
    const msg = '分类「' + cat + '」收到 ' + rawList.length + ' 条原始记录，但未能识别教学班主键（样本字段：' + (sampleKeys || '无') + '）';
    NX.diag?.recordError?.(diagSource, new Error(msg));
    NX.setModuleDegraded?.('cat:' + cat, {
      module: cat,
      kind: 'schema',
      reason: msg,
    });
  } else if (itemErrors > 0) {
    const msg = '分类「' + cat + '」有 ' + itemErrors + ' 条课程解析异常，已跳过异常条目并保留正常数据';
    NX.diag?.recordError?.(diagSource, new Error(msg));
    NX.setModuleDegraded?.('cat:' + cat, {
      module: cat,
      kind: 'partial',
      reason: msg,
    });
  } else {
    NX.clearModuleDegraded?.('cat:' + cat);
  }
  return out;
};
