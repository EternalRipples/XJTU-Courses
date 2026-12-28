// ═══════════════════════════════════════════════════════════════
// Adapter [XJTU] — Entry: 注册统一教务适配层契约 (NX.adapter)
// 核心工作台 UI (src/*, content.js) 只通过此适配接口与西交教务系统交互
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));

(function registerXjtuAdapter() {
  const X = NX._xjtu;
  if (!X) throw new Error('adapters/xjtu/constants|parser|client must load before index.js');

  const xjtuAdapter = {
    id: X.SCHOOL_ID,
    schoolName: X.SCHOOL_NAME,
    shortName: X.SHORT_NAME,
    siteLabel: X.SITE_LABEL,
    portalUrl: X.PORTAL_URL,
    categories: X.CATEGORIES,
    sharedVolunteerCategories: X.SHARED_VOLUNTEER_CATEGORIES || [],
    catalogSelectedFallbackCategories: X.CATALOG_SELECTED_FALLBACK_CATEGORIES || [],
    defaultCampuses: X.DEFAULT_CAMPUSES,
    campusThemes: X.CAMPUS_THEMES,
    defaultVolunteerTiers: X.DEFAULT_VOLUNTEER_TIERS,
    seasons: X.SEASONS,
    crossCampusBufferMin: X.CROSS_CAMPUS_BUFFER_MIN,
    getCrossCampusRule: X.getCrossCampusRule,
    resolveCampusMeta: X.resolveCampusMeta,
    auditTargetFields: X.AUDIT_TARGET_FIELDS,
    expectedDiagEndpoints: X.EXPECTED_DIAG_ENDPOINTS,

    // 环境与会话
    detectSiteEnv: X.detectSiteEnv,
    readSession: X.readSession,
    isPreselectBatch: X.isPreselectBatch,
    defaultSeason: X.defaultSeason,
    resetRateLimiter: () => X.limiter.resetCircuit(),
    getRateLimiterStats: () => X.limiter.getStats(),

    // 只读查询（全部返回标准数据模型）
    fetchBatches: X.fetchBatches,
    enterBatch: X.enterBatch,
    fetchCampuses: X.fetchCampuses,
    fetchVolunteerSlots: X.fetchVolunteerSlots,
    fetchCourseVolunteerSlots: X.fetchCourseVolunteerSlots,
    fetchSelected: X.fetchSelected,
    fetchCategory: X.fetchCategory,
    fetchLiveCapacity: X.fetchLiveCapacity,

    // 人工触发写操作（受单飞锁与礼貌节流保护）
    selectCourse: X.selectCourse,
    dropCourse: X.dropCourse,
    changeVolunteer: X.changeVolunteer,

    // 课表时间解析
    parseWeekSet: X.parseWeekSet,
    parseSchedule: X.parseSchedule,
    scheduleSig: X.scheduleSig,
    getPeriodTicks: X.getPeriodTicks,
    normalizeCourse: X.normalizeCourse,
    parseCatalogResponse: X.parseCatalogResponse,
  };

  NX.registerAdapter(xjtuAdapter);
})();
