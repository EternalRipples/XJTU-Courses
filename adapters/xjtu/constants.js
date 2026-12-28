// ═══════════════════════════════════════════════════════════════
// Adapter [XJTU] — Constants: 西安交通大学选课系统专属常量与域名探测
// 所有与西交教务系统强绑定的配置集中于 adapters/xjtu/ 目录
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));
NX._xjtu = NX._xjtu || {};

NX._xjtu.SCHOOL_ID = 'xjtu';
NX._xjtu.SCHOOL_NAME = '西安交通大学';
NX._xjtu.SHORT_NAME = 'XJTU';
NX._xjtu.SITE_LABEL = 'xkfw.xjtu.edu.cn';
NX._xjtu.PORTAL_URL = 'https://xkfw.xjtu.edu.cn/xsxkapp/sys/xsxkapp/*default/index.do';
NX._xjtu.CROSS_CAMPUS_BUFFER_MIN = 50;

// 精准覆盖 docs/API_AUDIT.md 中需在真机核对的字段与核心只读端点
NX._xjtu.AUDIT_TARGET_FIELDS = [
  'tcList',
  'teachingTimeList',
  'teachingPlace',
  'capacitySuffix',
  'numberOfFirstVolunteer',
  'numberOfSecondVolunteer',
  'numberOfThirdVolunteer',
  'numberOfFourthVolunteer',
  'numberOfFifthVolunteer',
  'volunteerCountList',
  'chooseVolunteer',
  'volunteerGrade',
  'isChosen',
  'isConflict',
  'conflictDesc',
  'departmentName',
  'courseNatureName',
  'teachingClassRemark',
  'hours',
  'typeCode',
];

NX._xjtu.EXPECTED_DIAG_ENDPOINTS = [
  'student/{studentCode}.do',
  'publicinfo/dictionary.do',
  'publicinfo/volunteer.do',
  'elective/courseResult.do',
  'elective/recommendedCourse.do#TJKC',
  'elective/programCourse.do#FANKC',
  'elective/programCourse.do#FAWKC',
  'elective/programCourse.do#TYKC',
  'elective/publicCourse.do#XGXK',
  'elective/testCourse.do#SYKC',
  'elective/teachingclass/capacity.do',
];

// 西交 xsxkapp 六大课程分类端点映射
// 来源标注见 docs/API_AUDIT.md
NX._xjtu.CATEGORIES = [
  { code: 'TJKC',  label: '主修推荐', short: '推荐',   endpoint: '/xsxkapp/sys/xsxkapp/elective/recommendedCourse.do', hasTcList: true,  tagCls: 'nx-tag-req' },
  { code: 'FANKC', label: '方案内',   short: '方案内', endpoint: '/xsxkapp/sys/xsxkapp/elective/programCourse.do',     hasTcList: true,  tagCls: 'nx-tag-ele' },
  { code: 'FAWKC', label: '方案外',   short: '方案外', endpoint: '/xsxkapp/sys/xsxkapp/elective/programCourse.do',     hasTcList: true,  tagCls: 'nx-tag-opt' },
  { code: 'XGXK',  label: '校选通识', short: '通识',   endpoint: '/xsxkapp/sys/xsxkapp/elective/publicCourse.do',      hasTcList: false, tagCls: 'nx-tag-feat' },
  { code: 'TYKC',  label: '体育课',   short: '体育',   endpoint: '/xsxkapp/sys/xsxkapp/elective/programCourse.do',     hasTcList: true,  tagCls: 'nx-tag-ok' },
  { code: 'SYKC',  label: '实验课',   short: '实验',   endpoint: '/xsxkapp/sys/xsxkapp/elective/testCourse.do',        hasTcList: true,  tagCls: 'nx-tag-muted' },
];

NX._xjtu.CATEGORY_MAP = Object.fromEntries(NX._xjtu.CATEGORIES.map(c => [c.code, c]));

// 校选通识（公选课）在西交预选阶段全分类共用第 1–5 志愿队列（非按单课程号独立计数），
// 且预选期 courseResult.do 可能不返回公选课已选记录，需通过 publicCourse.do 的 isChoose/chooseVolunteer 补齐同步。
NX._xjtu.SHARED_VOLUNTEER_CATEGORIES = ['XGXK'];
NX._xjtu.CATALOG_SELECTED_FALLBACK_CATEGORIES = ['XGXK'];

// 默认校区兜底字典（已与真机 publicinfo/dictionary.do 返回的 XQ 对齐；启动后仍由接口实时覆盖）
NX._xjtu.DEFAULT_CAMPUSES = [
  { code: '1', name: '兴庆校区' },
  { code: '2', name: '雁塔校区' },
  { code: '3', name: '曲江校区' },
  { code: '5', name: '创新港校区' },
  { code: '4', name: '苏州校区' },
  { code: '8', name: '海南国际学院' },
  { code: '9', name: '创新港畅园' },
];

// 西交校区清晰色标与通勤分区（真机核对：code 1=兴庆 2=雁塔 3=曲江 4=苏州 5=创新港校区 8=海南 9=创新港畅园）
NX._xjtu.CAMPUS_THEMES = {
  '1':  { code: '1',  name: '兴庆校区',       short: '兴庆',   color: '#005bac', bg: '#e6f1fc', darkColor: '#60a5fa', darkBg: 'rgba(96, 165, 250, 0.18)',  zone: 'urban' },
  '2':  { code: '2',  name: '雁塔校区',       short: '雁塔',   color: '#0f766e', bg: '#e6f7f5', darkColor: '#2dd4bf', darkBg: 'rgba(45, 212, 191, 0.18)',  zone: 'urban' },
  '3':  { code: '3',  name: '曲江校区',       short: '曲江',   color: '#b45309', bg: '#fef3e2', darkColor: '#fbbf24', darkBg: 'rgba(251, 191, 36, 0.18)',  zone: 'urban' },
  '4':  { code: '4',  name: '苏州校区',       short: '苏州',   color: '#0369a1', bg: '#e0f2fe', darkColor: '#38bdf8', darkBg: 'rgba(56, 189, 248, 0.18)',  zone: 'remote' },
  '5':  { code: '5',  name: '创新港校区',     short: '创新港', color: '#6d28d9', bg: '#f3ebff', darkColor: '#c4b5fd', darkBg: 'rgba(196, 181, 253, 0.18)', zone: 'iharbor' },
  '8':  { code: '8',  name: '海南国际学院',   short: '海南',   color: '#be185d', bg: '#fce7f3', darkColor: '#f472b6', darkBg: 'rgba(244, 114, 182, 0.18)', zone: 'remote' },
  '9':  { code: '9',  name: '创新港畅园',     short: '畅园',   color: '#7c3aed', bg: '#f3ebff', darkColor: '#c4b5fd', darkBg: 'rgba(196, 181, 253, 0.18)', zone: 'iharbor' },
  '10': { code: '10', name: '二附院家属区',   short: '二附院', color: '#475569', bg: '#eef2f7', darkColor: '#94a3b8', darkBg: 'rgba(148, 163, 184, 0.18)', zone: 'urban' },
};

NX._xjtu.resolveCampusMeta = function (codeOrName) {
  const raw = String(codeOrName || '').trim();
  if (!raw) return null;
  if (NX._xjtu.CAMPUS_THEMES[raw]) return NX._xjtu.CAMPUS_THEMES[raw];
  for (const item of Object.values(NX._xjtu.CAMPUS_THEMES)) {
    if (raw === item.name || raw === item.short) return item;
  }
  for (const item of Object.values(NX._xjtu.CAMPUS_THEMES)) {
    if (raw.includes(item.short)) return item;
  }
  return null;
};

// 西交跨校区通勤时间阈值规则（纯本地计算，区分创新港跨港通勤、异地校区与城区校区互通）
NX._xjtu.getCrossCampusRule = function (campusA, campusB) {
  const rawA = String(campusA || '').trim();
  const rawB = String(campusB || '').trim();
  if (!rawA || !rawB || rawA === rawB) return null;
  const metaA = NX._xjtu.resolveCampusMeta(rawA);
  const metaB = NX._xjtu.resolveCampusMeta(rawB);
  if (metaA && metaB && metaA.code === metaB.code) return null;
  if (metaA?.zone === 'iharbor' && metaB?.zone === 'iharbor') return null;

  const involvesRemote = metaA?.zone === 'remote' || metaB?.zone === 'remote';
  if (involvesRemote) {
    return {
      minGapMin: 180,
      estCommuteMin: 120,
      level: 'high',
      routeLabel: '跨城市校区（请核对是否误选苏州/海南异地校区）',
    };
  }
  const involvesIHarbor = metaA?.zone === 'iharbor' || metaB?.zone === 'iharbor' ||
    rawA.includes('创新港') || rawB.includes('创新港');
  if (involvesIHarbor) {
    return {
      minGapMin: 90,
      estCommuteMin: 60,
      level: 'high',
      routeLabel: '跨创新港通勤（地铁/校车约 55-70 分钟）',
    };
  }
  return {
    minGapMin: 50,
    estCommuteMin: 30,
    level: 'medium',
    routeLabel: '城区跨校区通勤（约 25-35 分钟）',
  };
};

// 第一轮预选默认 5 志愿档位（启动后由 publicinfo/volunteer.do 覆盖）
NX._xjtu.DEFAULT_VOLUNTEER_TIERS = [
  { grade: '1', name: '第一志愿' },
  { grade: '2', name: '第二志愿' },
  { grade: '3', name: '第三志愿' },
  { grade: '4', name: '第四志愿' },
  { grade: '5', name: '第五志愿' },
];

// 西安交通大学教务处正式冬春 / 夏秋作息时间表（每节 50 分钟，小课间 10 分钟，第 2-3 / 6-7 节大课间 20 分钟）
NX._xjtu.SEASONS = {
  winter: {
    id: 'winter',
    label: '冬春季作息 (14:00)',
    periods: [
      [480, 530],   // 第1节  08:00-08:50
      [540, 590],   // 第2节  09:00-09:50
      [610, 660],   // 第3节  10:10-11:00
      [670, 720],   // 第4节  11:10-12:00
      [840, 890],   // 第5节  14:00-14:50
      [900, 950],   // 第6节  15:00-15:50
      [970, 1020],  // 第7节  16:10-17:00
      [1030, 1080], // 第8节  17:10-18:00
      [1150, 1200], // 第9节  19:10-20:00
      [1210, 1260], // 第10节 20:10-21:00
      [1270, 1320], // 第11节 21:10-22:00
      [1330, 1380], // 第12节 22:10-23:00
    ],
  },
  summer: {
    id: 'summer',
    label: '夏秋季作息 (14:30)',
    periods: [
      [480, 530],   // 第1节  08:00-08:50
      [540, 590],   // 第2节  09:00-09:50
      [610, 660],   // 第3节  10:10-11:00
      [670, 720],   // 第4节  11:10-12:00
      [870, 920],   // 第5节  14:30-15:20
      [930, 980],   // 第6节  15:30-16:20
      [1000, 1050], // 第7节  16:40-17:30
      [1060, 1110], // 第8节  17:40-18:30
      [1180, 1230], // 第9节  19:40-20:30
      [1240, 1290], // 第10节 20:40-21:30
      [1300, 1350], // 第11节 21:40-22:30
      [1360, 1410], // 第12节 22:40-23:30
    ],
  },
};

NX._xjtu.defaultSeason = function (now) {
  const d = now instanceof Date ? now : new Date();
  const m = d.getMonth() + 1;
  return (m >= 5 && m <= 9) ? 'summer' : 'winter';
};

NX._xjtu.getPeriodRange = function (beginSec, endSec, season) {
  const key = season || NX.state?.season || 'winter';
  const table = (NX._xjtu.SEASONS[key] || NX._xjtu.SEASONS.winter).periods;
  const periodAt = sec => {
    const n = Math.max(1, parseInt(sec, 10) || 1);
    if (n <= table.length) return table[n - 1];
    const last = table[table.length - 1];
    const extra = n - table.length;
    const start = last[1] + 10 + (extra - 1) * 60;
    return [start, start + 50];
  };
  const bSec = Math.max(1, parseInt(beginSec, 10) || 1);
  const eSec = Math.max(bSec, parseInt(endSec, 10) || bSec);
  return [periodAt(bSec)[0], periodAt(eSec)[1]];
};

NX._xjtu.getPeriodTicks = function (season) {
  const key = season || NX.state?.season || 'winter';
  const periods = (NX._xjtu.SEASONS[key] || NX._xjtu.SEASONS.winter).periods;
  const fmt = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  return [0, 2, 4, 6, 8, 10].map(i => ({ min: periods[i][0], label: fmt(periods[i][0]) }));
};

// WebVPN 前缀匹配（待真机验证：按 WrdVPN 通用 /http(s)/<hex>/ 规范推断）
NX._xjtu.WEBVPN_PREFIX_RE = /^\/(https?)\/([0-9a-f]{32,})(?=\/|$)/i;

NX._xjtu.detectSiteEnv = function (loc) {
  const u = loc || (typeof location !== 'undefined' ? location : { origin: '', hostname: '', pathname: '' });
  const hostname = String(u.hostname || '').toLowerCase();
  const pathname = String(u.pathname || '');
  const origin = String(u.origin || '');
  const isMock = Boolean(typeof window !== 'undefined' && window.__XJTU_COURSES_MOCK__)
    && (hostname === 'localhost' || hostname === '127.0.0.1');
  if (isMock) {
    return { ok: true, isMock: true, isDirect: true, isWebvpn: false, base: origin };
  }
  if (hostname === 'xkfw.xjtu.edu.cn') {
    return { ok: true, isMock: false, isDirect: true, isWebvpn: false, base: origin };
  }
  if (hostname === 'webvpn.xjtu.edu.cn') {
    const m = pathname.match(NX._xjtu.WEBVPN_PREFIX_RE);
    if (m && (/xsxkapp/i.test(pathname) || (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('studentInfo')))) {
      return { ok: true, isMock: false, isDirect: false, isWebvpn: true, base: origin + m[0] };
    }
    if (m) {
      return { ok: true, isMock: false, isDirect: false, isWebvpn: true, base: origin + m[0], tentative: true };
    }
    return { ok: false, isMock: false, isDirect: false, isWebvpn: true, base: origin, portalHome: true };
  }
  return { ok: false, isMock: false, isDirect: false, isWebvpn: false, base: origin };
};

NX._xjtu.isPreselectBatch = function (typeCode, batchName) {
  const tc = String(typeCode || '').trim();
  const nm = String(batchName || '');
  if (tc === '01' || tc === '1') return true;
  if (tc === '02' || tc === '2' || tc === '03' || tc === '3') return false;
  return /预选|志愿|第一轮/.test(nm) && !/正选|补退选|第二轮|第三轮/.test(nm);
};
