// ═══════════════════════════════════════════════════════════════
// XJTU Courses — Core Config: 命名空间、适配层注册表、存储、礼貌节流与指数退避器
// （与具体高校教务接口完全解耦，所有西交协议逻辑位于 adapters/xjtu/）
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));

NX._isFirefoxPromiseApi = typeof browser !== 'undefined' && typeof browser.storage?.local?.get === 'function';
NX.browser = typeof browser !== 'undefined' ? browser : (typeof chrome !== 'undefined' ? chrome : null);

// ─── Core Constants & Build Safety Locks ──────────────────────
NX.TAG = '[XJTU Courses]';
NX.SP = 'xjtu_courses_';
NX.DATA_VER = 2;
// 发布到个人 GitHub 仓库后可修改此处以启用对应 Releases 更新检查
NX.GITHUB_REPO = 'EternalRipples/XJTU-Courses';

// 只读安全开关：预选期直接选/退课已启用；如需纯只读版改为 true 即可激活双层硬锁
NX.READ_ONLY_MODE = false;
// 高危推断接口独立硬锁（先退后选组合改志愿）：实测确认西交无原生原地改志愿接口，继续默认硬锁禁用
NX.CHANGE_VOLUNTEER_ENABLED = false;
// 未实测非预选轮次（二/三轮正选与补退选）批量差量提交保护锁：避免正选高峰期误退热门课
NX.REALTIME_DRAFT_PROMOTE_ENABLED = false;
// 预选交互测试版开关：正式版默认关闭（输出无后缀正式包、顶栏隐藏测试诊断按钮）；
// 后续如需为新轮次/新接口做真机诊断采集，改为 true 即可临时开启顶栏「导出脱敏诊断」。
NX.DIAG_EXPORT_ENABLED = false;
NX.READ_ONLY_MSG = '当前为只读模式，已锁定选课/退选/改志愿操作，仅用于安全预览与排课';
NX.CHANGE_VOL_LOCK_MSG = '西交教务无原地改志愿接口，为防误退风险，请先点「退选」再按推荐志愿重新填报';
NX.REALTIME_DRAFT_LOCK_MSG = '二/三轮正选与补退选暂未完成真机实测，为防正选高峰期误退热门课，已暂时锁定「草稿批量差量提交」；请逐门手动确认选/退课';

NX.isReadOnly = function () {
  return Boolean(NX.READ_ONLY_MODE);
};

NX.canChangeVolunteer = function () {
  return !NX.isReadOnly() && Boolean(NX.CHANGE_VOLUNTEER_ENABLED);
};

NX.canPromoteDraft = function () {
  return !NX.isReadOnly() && (Boolean(NX.state?.isPreselectPhase) || Boolean(NX.REALTIME_DRAFT_PROMOTE_ENABLED));
};

NX.parseReleaseVersion = function (value) {
  if (typeof value !== 'string') return null;
  const match = /^v?((?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3})(?:\+([1-9]\d{7}))?$/.exec(value.trim());
  if (!match) return null;
  const parts = match[1].split('.').map(Number);
  if (parts.some(n => n > 65535) || !parts.some(Boolean)) return null;
  return { parts, date: Number(match[2] || 0) };
};

const _extManifest = NX.browser?.runtime?.getManifest?.();
NX.CUR_VER = _extManifest?.version || '1.1.1';
const _releaseName = _extManifest?.version_name;
const _releaseParsed = NX.parseReleaseVersion(_releaseName);
const _manifestParsed = NX.parseReleaseVersion(NX.CUR_VER);
NX.RELEASE_VER = _releaseParsed?.date && _manifestParsed && _releaseParsed.parts.length === 3 &&
    _releaseParsed.parts.every((n, i) => n === (_manifestParsed.parts[i] || 0))
  ? _releaseName.replace(/^v/, '') : NX.CUR_VER;
NX.BUILD = 'v' + NX.RELEASE_VER + (NX.READ_ONLY_MODE ? '-alpha-readonly' : (NX.DIAG_EXPORT_ENABLED ? '-beta' : ''));
NX.DANGEROUS_VERS = [];

// ─── Adapter Registry (高校适配层注册表) ──────────────────────
NX._adapters = NX._adapters || {};
NX.adapter = NX.adapter || null;

NX.registerAdapter = function (adapter) {
  if (!adapter || !adapter.id) throw new Error('Adapter must specify an id');
  NX._adapters[adapter.id] = adapter;
  NX.adapter = adapter;
  // 初始化默认元数据到状态中
  if (NX.state) {
    if (Array.isArray(adapter.defaultCampuses) && !NX.state.campusList.length) {
      NX.state.campusList = adapter.defaultCampuses.slice();
    }
    if (Array.isArray(adapter.defaultVolunteerTiers) && !NX.state.volunteerTiers.length) {
      NX.state.volunteerTiers = adapter.defaultVolunteerTiers.slice();
    }
    if (typeof adapter.defaultSeason === 'function') {
      NX.state.season = adapter.defaultSeason();
    }
    if (Array.isArray(adapter.categories) && adapter.categories.length) {
      NX.state.activeCategory = adapter.categories[0].code;
    }
  }
  return adapter;
};

NX.getAdapter = function () {
  if (!NX.adapter) throw new Error('尚未注册任何教务系统适配层 (NX.adapter)');
  return NX.adapter;
};

// ─── School-Agnostic Shared State (仅持有标准数据模型) ────────
NX.state = {
  BASE: '',
  siteEnv: null,
  token: '',
  studentCode: '',
  studentName: '',
  majorName: '',
  creditProfile: null,      // { totalRequired, earned, remaining } (from student profile)
  GRADE: 0,
  batchCode: '',
  batchName: '',
  batchType: '',
  batches: [],
  enabledCategories: null,  // 可选：当前轮次开放的分类开关 { [catCode]: boolean }
  campusId: '1',
  campusList: [],
  volunteerTiers: [],
  courseVolunteerCache: {}, // courseId -> { ts, slots }（按需缓存单课可选志愿档位）
  season: 'winter',
  isPreselectPhase: false,
  batchRevision: 0,
  launching: false,
  writeBusy: false,
  allCourses: [],           // StandardCourse[]
  selectedCourses: [],      // StandardCourse[]
  categoryCache: {},        // `${batchCode}:${campusId}:${cat}` -> StandardCourse[]
  categoryMeta: {},         // `${batchCode}:${campusId}:${cat}` -> { totalCount, loadedCount, truncated }
  categoryLoadedAt: {},
  _activeLoadCtrl: null,
  _userSelectedBatchCode: '',
  _userSelectedCampusId: '',
  termStart: '',
  courseMap: new Map(),     // id -> StandardCourse
  capacityMap: {},          // id -> { capacity, enrolled, remaining, volunteers, ts }
  stageCart: [],            // StandardCourseSnapshot[]
  favorites: new Map(),     // id -> StandardCourseSnapshot
  favoritesBatch: '',
  volunteerLocks: new Set(),
  savedDrafts: [],          // { id, name, courses, updatedAt }[]
  manualEvents: [],         // ManualEvent[]
  pinnedCourses: [],        // 手动关注余量清单（仅人工触发刷新，绝不后台自动轮询或自动提交）
  lastManualCheckAt: 0,
  manualCheckLogs: [],
  degradedModules: {},      // key -> { module, kind, reason, at } 组件/接口级降级记录
  previewMode: 'selected',  // 'selected' | 'stage' | 'draft'
  previewDraftIdx: -1,
  ttPrimaryOnly: true,      // 预选期同课多志愿课表默认仅显示主志愿班次，避免平行备选挤占课表
  expandedDraft: -1,
  listViewMode: 'grouped',  // 'grouped' (方案A按课程折叠聚合) | 'flat' (全部平铺)
  expandedCourses: new Set(),
  groupFilters: {},         // groupKey -> { hideConflict, availOnly }
  rightTab: 'preview',
  activeCategory: '',
  host: null,
  shadow: null,
  $: null,
  updateTimer: null,
  selVersion: 0,
  poolVersion: 0,
};

NX.setBatchContext = function (batchCode, batchType, batchName) {
  const { state } = NX;
  if (state.batchCode === batchCode && state.batchType === batchType) return;
  state.batchCode = batchCode || '';
  state.batchType = batchType || '';
  state.batchName = batchName || batchCode || '';
  state.isPreselectPhase = NX.adapter?.isPreselectBatch
    ? NX.adapter.isPreselectBatch(state.batchType, state.batchName)
    : false;
  state.batchRevision++;
  state.volunteerLocks = new Set();
};

NX.batchGuard = function () {
  const { state } = NX;
  const { batchCode, batchRevision } = state;
  return () => state.batchCode === batchCode && state.batchRevision === batchRevision;
};

// ─── Polite Rate Limiter, Exponential Backoff & Circuit Breaker ──
// 保障所有对教务系统的请求均为串行/限速的礼貌流量，遇到限流或会话失效立即退避/熔断
NX.createRateLimiter = function (opts = {}) {
  const minIntervalMs = Math.max(100, opts.minIntervalMs ?? 350);
  const maxRetries = Math.max(0, Math.min(3, opts.maxRetries ?? 2));
  const baseBackoffMs = Math.max(300, opts.baseBackoffMs ?? 1000);
  const circuitThreshold = Math.max(2, opts.circuitThreshold ?? 3);
  const circuitCooldownMs = Math.max(5000, opts.circuitCooldownMs ?? 30000);

  let tail = Promise.resolve();
  let lastEndAt = 0;
  let consecutiveErrors = 0;
  let circuitOpenUntil = 0;

  const makeAbortErr = () => {
    const err = new Error('查询已取消');
    err.code = 'ABORTED';
    return err;
  };

  const sleep = (ms, signal) => {
    if (signal?.aborted) return Promise.reject(makeAbortErr());
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(makeAbortErr());
      };
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  };

  function resetCircuit() {
    consecutiveErrors = 0;
    circuitOpenUntil = 0;
  }

  function tripCircuit(ms) {
    circuitOpenUntil = Date.now() + (ms || circuitCooldownMs);
  }

  function isRetryableError(err) {
    if (!err) return false;
    if (err.code === 'SESSION_EXPIRED' || err.code === 'NO_TOKEN' || err.code === 'ABORTED') return false;
    const st = Number(err.status || 0);
    if (st === 429 || st === 502 || st === 503 || st === 504) return true;
    return err.retryable === true;
  }

  /**
   * 串行调度单次请求，自动满足最小间隔；仅在 idempotent=true 时执行指数退避重试；
   * 主动取消（ABORTED / signal.aborted）立即中止且不累加连续失败次数、不触发熔断。
   */
  function schedule(fn, reqOpts = {}) {
    const idempotent = reqOpts.idempotent !== false;
    const minGap = Math.max(minIntervalMs, reqOpts.minIntervalMs || 0);
    const retries = idempotent ? maxRetries : 0;
    const signal = reqOpts.signal || null;

    if (signal?.aborted) return Promise.reject(makeAbortErr());

    const run = async () => {
      if (signal?.aborted) throw makeAbortErr();
      if (Date.now() < circuitOpenUntil) {
        const waitSec = Math.ceil((circuitOpenUntil - Date.now()) / 1000);
        const err = new Error('教务接口暂时进入保护冷却（约 ' + waitSec + ' 秒后可重试），请避免频繁操作');
        err.code = 'CIRCUIT_OPEN';
        throw err;
      }

      for (let attempt = 0; attempt <= retries; attempt++) {
        if (signal?.aborted) throw makeAbortErr();
        const sinceLast = Date.now() - lastEndAt;
        if (sinceLast < minGap) await sleep(minGap - sinceLast, signal);
        if (signal?.aborted) throw makeAbortErr();
        try {
          const result = await fn();
          lastEndAt = Date.now();
          consecutiveErrors = 0;
          return result;
        } catch (err) {
          if (err?.code === 'ABORTED' || signal?.aborted) {
            throw err?.code === 'ABORTED' ? err : makeAbortErr();
          }
          lastEndAt = Date.now();
          if (err?.code === 'SESSION_EXPIRED') {
            tripCircuit(circuitCooldownMs);
            throw err;
          }
          if (attempt < retries && isRetryableError(err)) {
            const backoff = baseBackoffMs * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
            await sleep(backoff, signal);
            continue;
          }
          consecutiveErrors++;
          if (consecutiveErrors >= circuitThreshold) {
            tripCircuit(circuitCooldownMs);
          }
          throw err;
        }
      }
    };

    const p = tail.then(run, run);
    tail = p.catch(() => {});
    return p;
  }

  return {
    schedule,
    resetCircuit,
    tripCircuit,
    getStats: () => ({ consecutiveErrors, circuitOpenUntil, minIntervalMs, maxRetries }),
  };
};

// ─── Generic Helpers ──────────────────────────────────────────
NX.esc = function (s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

NX.campusNameOf = function (codeOrName) {
  const raw = String(codeOrName || '').trim();
  if (!raw) return '';
  const list = NX.state?.campusList || NX.adapter?.defaultCampuses || [];
  const hit = list.find(x => String(x.code) === raw || x.name === raw);
  return hit ? hit.name : raw;
};

NX.campusStyleOf = function (codeOrName) {
  const raw = String(codeOrName || '').trim();
  const fallback = { code: raw, name: NX.campusNameOf(raw) || raw, short: raw.replace(/校区$/, '') || raw, color: '#475569', bg: '#eef2f7', darkColor: '#94a3b8', darkBg: 'rgba(148,163,184,0.16)' };
  if (!raw) return fallback;
  if (typeof NX.adapter?.resolveCampusMeta === 'function') {
    const hit = NX.adapter.resolveCampusMeta(raw);
    if (hit) return hit;
  }
  const themes = NX.adapter?.campusThemes;
  if (themes && typeof themes === 'object') {
    if (themes[raw]) return themes[raw];
    for (const item of Object.values(themes)) {
      if (item && (item.name === raw || item.short === raw)) return item;
    }
  }
  return fallback;
};

NX.setModuleDegraded = function (key, info) {
  if (!key || !NX.state) return;
  NX.state.degradedModules = NX.state.degradedModules || {};
  NX.state.degradedModules[key] = {
    module: info?.module || key,
    kind: info?.kind || 'error',
    reason: String(info?.reason || '模块响应异常，已自动降级'),
    at: Date.now(),
  };
};

NX.clearModuleDegraded = function (key) {
  if (!key || !NX.state?.degradedModules) return;
  delete NX.state.degradedModules[key];
};

NX.categoryMetaOf = function (code) {
  const k = String(code || '').toUpperCase();
  const list = NX.adapter?.categories || [];
  const hit = list.find(c => c.code === k);
  return hit || { code: k || 'OTHER', label: code || '其他', short: code || '其他', tagCls: 'nx-tag-muted' };
};

NX.debounce = function (fn, ms) {
  let t = 0;
  const debounced = function (...args) {
    clearTimeout(t);
    t = setTimeout(() => { t = 0; fn.apply(this, args); }, ms);
  };
  debounced.cancel = () => { clearTimeout(t); t = 0; };
  return debounced;
};

NX._lowerCache = new Map();
NX.lc = function (s) {
  if (!s) return '';
  const str = String(s);
  let v = NX._lowerCache.get(str);
  if (v === undefined) {
    v = str.toLowerCase();
    if (NX._lowerCache.size > 8000) NX._lowerCache.clear();
    NX._lowerCache.set(str, v);
  }
  return v;
};

NX.fmtTime = function (ts) {
  if (!ts) return '无';
  const d = new Date(ts);
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' +
    String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
};

// ─── Storage (Firefox Promise API / Chrome MV3 Callback API / Local Mock Fallback) ──
NX.sendRuntimeMessage = function (msg) {
  if (typeof browser !== 'undefined' && typeof browser.runtime?.sendMessage === 'function') {
    return browser.runtime.sendMessage(msg);
  }
  if (typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function') {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(msg, resp => {
          if (chrome.runtime?.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(resp);
        });
      } catch (e) {
        reject(e);
      }
    });
  }
  return Promise.resolve(null);
};

NX.store = {
  get(k) {
    const key = NX.SP + k;
    if (typeof browser !== 'undefined' && typeof browser.storage?.local?.get === 'function') {
      return browser.storage.local.get(key).then(d => (d ? d[key] : undefined), () => undefined);
    }
    if (typeof chrome !== 'undefined' && typeof chrome.storage?.local?.get === 'function') {
      return new Promise(resolve => {
        try {
          chrome.storage.local.get(key, d => {
            if (chrome.runtime?.lastError) resolve(undefined);
            else resolve(d ? d[key] : undefined);
          });
        } catch (e) { resolve(undefined); }
      });
    }
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
      return Promise.resolve(raw ? JSON.parse(raw) : undefined);
    } catch (e) {
      return Promise.resolve(undefined);
    }
  },
  set(k, v) {
    const key = NX.SP + k;
    if (typeof browser !== 'undefined' && typeof browser.storage?.local?.set === 'function') {
      return browser.storage.local.set({ [key]: v });
    }
    if (typeof chrome !== 'undefined' && typeof chrome.storage?.local?.set === 'function') {
      return new Promise((resolve, reject) => {
        try {
          chrome.storage.local.set({ [key]: v }, () => {
            if (chrome.runtime?.lastError) reject(new Error(chrome.runtime.lastError.message));
            else resolve();
          });
        } catch (e) { reject(e); }
      });
    }
    try {
      if (typeof localStorage !== 'undefined') {
        if (v === undefined) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(v));
      }
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  },
  remove(k) {
    const key = NX.SP + k;
    if (typeof browser !== 'undefined' && typeof browser.storage?.local?.remove === 'function') {
      return browser.storage.local.remove(key);
    }
    if (typeof chrome !== 'undefined' && typeof chrome.storage?.local?.remove === 'function') {
      return new Promise((resolve, reject) => {
        try {
          chrome.storage.local.remove(key, () => {
            if (chrome.runtime?.lastError) reject(new Error(chrome.runtime.lastError.message));
            else resolve();
          });
        } catch (e) { reject(e); }
      });
    }
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  },
};

// 按学号哈希 + 选课轮次隔离本地存储（跨学期/多人共用浏览器互不污染，且 key 中不存放明文学号）
NX.hashScope = function (raw) {
  const s = String(raw || '').trim();
  if (!s) return 'anon';
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

NX.scopedKey = function (baseKey, opts = {}) {
  const sc = opts.studentCode !== undefined ? opts.studentCode : (NX.state?.studentCode || '');
  const bc = opts.batchCode !== undefined ? opts.batchCode : (NX.state?.batchCode || '');
  const safeBatch = String(bc || 'default').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'default';
  return baseKey + '__' + NX.hashScope(sc) + '__' + safeBatch;
};

NX.loadScoped = async function (baseKey, legacyKeys = [], opts = {}) {
  const key = NX.scopedKey(baseKey, opts);
  const val = await NX.store.get(key);
  if (val !== undefined) return val;
  for (const lk of legacyKeys || []) {
    if (!lk || lk === key) continue;
    const oldVal = await NX.store.get(lk);
    if (oldVal !== undefined) {
      await NX.store.set(key, oldVal).catch(() => {});
      await NX.store.remove(lk).catch(() => {});
      return oldVal;
    }
  }
  return undefined;
};

NX.saveScoped = function (baseKey, value, opts = {}) {
  return NX.store.set(NX.scopedKey(baseKey, opts), value);
};

// 按学号哈希隔离（跨轮次保留但多人共用浏览器互不串号，适用于 AI Key 配置与年级）
NX.studentScopedKey = function (baseKey, opts = {}) {
  const sc = opts.studentCode !== undefined ? opts.studentCode : (NX.state?.studentCode || '');
  return baseKey + '__' + NX.hashScope(sc);
};

NX.loadStudentScoped = async function (baseKey, legacyKeys = [], opts = {}) {
  const key = NX.studentScopedKey(baseKey, opts);
  const val = await NX.store.get(key);
  if (val !== undefined) return val;
  for (const lk of legacyKeys || []) {
    if (!lk || lk === key) continue;
    const oldVal = await NX.store.get(lk);
    if (oldVal !== undefined) {
      await NX.store.set(key, oldVal).catch(() => {});
      await NX.store.remove(lk).catch(() => {});
      return oldVal;
    }
  }
  return undefined;
};

NX.saveStudentScoped = function (baseKey, value, opts = {}) {
  return NX.store.set(NX.studentScopedKey(baseKey, opts), value);
};

// 将历史遗留在教务页面 localStorage 的 UI 偏好迁移至 chrome.storage.local 并清理原键
NX.migrateLocalPref = async function (storeKey, legacyLocalKey, defaultVal) {
  const saved = await NX.store.get(storeKey);
  if (saved !== undefined && saved !== null && saved !== '') return saved;
  try {
    if (typeof localStorage !== 'undefined' && legacyLocalKey) {
      const legacy = localStorage.getItem(legacyLocalKey);
      if (legacy !== null && legacy !== '') {
        await NX.store.set(storeKey, legacy).catch(() => {});
        localStorage.removeItem(legacyLocalKey);
        return legacy;
      }
    }
  } catch (e) {}
  return defaultVal;
};
