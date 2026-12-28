// ═══════════════════════════════════════════════════════════════
// XJTU Courses — Diagnostics: 真机只读联调脱敏报告采集与隐私清洗器
// 设计原则：
//   - 严禁采集/输出任何 Cookie、Authorization、token、学号、姓名、手机号、邮箱、身份证号
//   - 仅保留接口字段结构全集、非隐私枚举与至多 1-2 条深度脱敏样本
//   - 导出前必须经由可读预览确认框，由测试同学肉眼确认后再复制或下载
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));

// 明确安全的课程目录公开元数据键（避免误伤 courseName / campusName 等非个人字段）
const _PUBLIC_CATALOG_NAME_KEYS = new Set([
  'courseName', 'teacherName', 'departmentName', 'campusName',
  'courseTypeName', 'publicCourseTypeName', 'courseNatureName',
  'typeName', 'sportName', 'weekName', 'unitName',
]);

// 严格敏感键匹配（命中即从样本中彻底剥离，绝不输出键值）
const _SENSITIVE_KEY_RE = /^(?:token|access_?token|refresh_?token|csrf_?token|xsrf_?token|cookie|set-cookie|authorization|auth|secret|password|passwd|pwd|session|sessionid|jsessionid|ticket|castgc|xh|student_?code|student_?id|stu_?code|stu_?id|user_?id|uid|account|netid|login_?name|user_?name|student_?name|real_?name|xm|name|mobile|phone|tel|telephone|email|mail|id_?card|sfzh|identity|card_?no|address|addr|dorm|class_?id|class_?name|school_?class|school_?class_?name|bjmc|bjdm|major_?training_?code|training_?code|operate_?ip|teacher_?name_?list|delete_?operate_?person_?name|avatar|photo|ip|client_?ip|openid|unionid)$/i;

const _SENSITIVE_SUBSTR_RE = /(token|cookie|authorization|password|passwd|secret|jsessionid|castgc|idcard|sfzh|studentid|studentcode|realname|studentname|schoolclass|operateip|mobile|phone|email)/i;

const _NATIVE_WRITES_STORAGE_KEY = 'xjtu_courses_diag_native_writes_v1';
const _NATIVE_WRITES_TTL_MS = 6 * 60 * 60 * 1000;
const _MAX_NATIVE_WRITES = 30;
const _ALLOWED_SCHEMA_TYPES = new Set(['string', 'number', 'boolean', 'null', 'undefined', 'object', 'nested', 'array<empty>', 'array<object>', 'array<string>', 'array<number>', 'array<boolean>', 'json-string']);

const _diagStore = {
  endpoints: new Map(), // diagKey -> sanitized summary
  nativeWrites: [],     // strictly sanitized passive observations of native write calls
  writeProbes: [],      // strictly sanitized workbench select/drop & volunteer count delta probes
  errors: [],           // sanitized error summaries
};

function getAuditTargetFields() {
  return Array.isArray(NX.adapter?.auditTargetFields) ? NX.adapter.auditTargetFields : [];
}

function getExpectedDiagEndpoints() {
  return Array.isArray(NX.adapter?.expectedDiagEndpoints) ? NX.adapter.expectedDiagEndpoints : [];
}

function isSensitiveKey(key) {
  const k = String(key || '').trim();
  if (!k) return false;
  if (_PUBLIC_CATALOG_NAME_KEYS.has(k)) return false;
  return _SENSITIVE_KEY_RE.test(k) || _SENSITIVE_SUBSTR_RE.test(k);
}

// 字符串级深度二次清洗：即使敏感值出现在非敏感键名或报错文案中也能彻底抹除
function scrubString(raw) {
  let s = String(raw == null ? '' : raw);
  if (!s) return s;
  s = s.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer <REDACTED>');
  s = s.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g, '<REDACTED_JWT>');
  s = s.replace(/\b(JSESSIONID|CASTGC|wengine_vpn_ticket|token|ticket)=([^;\s&"']+)/gi, '$1=<REDACTED>');
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<REDACTED_EMAIL>');
  s = s.replace(/(?<!\d)\d{17}[\dXx](?!\d)/g, '<REDACTED_IDCARD>');
  s = s.replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '<REDACTED_PHONE>');
  s = s.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<REDACTED_IP>');
  // 清洗 9~16 位连续数字（常见学号/账号/证件号），跳过标准课程/教学班号中带连字符的结构
  s = s.replace(/(?<![A-Za-z0-9_-])\d{9,16}(?![A-Za-z0-9_-])/g, '<REDACTED_NUM>');
  // 清洗 WebVPN 十六进制编码段
  s = s.replace(/\/(https?)\/([0-9a-f]{32,})(?=\/|$)/gi, (_, proto, hex) => '/' + proto + '/<WEBVPN_HEX_' + hex.length + '>');
  return s;
}

// 递归脱敏清洗：彻底剥离全部敏感键 + 截断数组至 maxItems + 清洗所有字符串
function sanitizeObject(value, opts = {}, depth = 0) {
  const maxDepth = opts.maxDepth ?? 6;
  const maxItems = opts.maxItems ?? 2;
  if (depth > maxDepth || value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, maxItems).map(item => sanitizeObject(item, opts, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (isSensitiveKey(k)) continue; // 彻底剥离敏感字段，不保留键也不保留值
      out[k] = sanitizeObject(v, opts, depth + 1);
    }
    return out;
  }
  return undefined;
}

// 仅提取对象的「键名 + 值类型」结构（绝不输出任何具体值，用于 sessionStorage 结构核查）
function describeSchema(value, depth = 0) {
  if (depth > 4) return 'nested';
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    return value.length ? ['array<' + (typeof value[0] === 'object' ? 'object' : typeof value[0]) + '>'] : ['array<empty>'];
  }
  if (typeof value === 'object') {
    const schema = {};
    for (const [k, v] of Object.entries(value)) {
      schema[k] = typeof v === 'object' && v !== null ? describeSchema(v, depth + 1) : typeof v;
    }
    return schema;
  }
  return typeof value;
}

function sanitizeLocation(loc) {
  const u = loc || (typeof location !== 'undefined' ? location : { protocol: '', hostname: '', pathname: '', search: '' });
  let pathTemplate = String(u.pathname || '')
    .replace(/^\/(https?)\/([0-9a-f]{32,})(?=\/|$)/i, (_, proto, hex) => '/' + proto + '/<WEBVPN_HEX_' + hex.length + '>')
    .replace(/\/student\/(?=[a-z0-9_-]*\d)[a-z0-9_-]{5,}\.do$/i, '/student/{studentCode}.do')
    .replace(/\/\d{7,}\b/g, '/{numericId}');

  const queryParamKeys = [];
  try {
    const sp = new URLSearchParams(String(u.search || ''));
    for (const k of sp.keys()) {
      if (!queryParamKeys.includes(k)) queryParamKeys.push(k);
    }
  } catch (e) {}

  return {
    protocol: String(u.protocol || ''),
    hostname: String(u.hostname || ''),
    pathTemplate,
    hasWebvpnPrefix: /<WEBVPN_HEX_\d+>/.test(pathTemplate),
    queryParamKeys,
  };
}

function isSafeShortEnum(val) {
  if (typeof val !== 'string') return false;
  const s = val.trim();
  if (!s || s.length > 32) return false;
  if (/\d{6,}|@|Bearer|eyJ/i.test(s)) return false;
  return true;
}

function describeSessionStorage(storage) {
  const ss = storage || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  if (!ss) return { available: false, keys: [] };

  let allKeys = [];
  try {
    if (typeof ss.length === 'number' && typeof ss.key === 'function') {
      for (let i = 0; i < ss.length; i++) {
        const k = ss.key(i);
        if (k) allKeys.push(k);
      }
    } else if (typeof Object.keys === 'function') {
      allKeys = Object.keys(ss);
    }
  } catch (e) {}

  const parseSafe = raw => {
    try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  };

  const tokenRaw = (() => { try { return ss.getItem('token'); } catch (e) { return null; } })();
  const stuObj = parseSafe((() => { try { return ss.getItem('studentInfo'); } catch (e) { return null; } })());
  const batchObj = parseSafe((() => { try { return ss.getItem('currentBatch'); } catch (e) { return null; } })());
  const campusObj = parseSafe((() => { try { return ss.getItem('currentCampus'); } catch (e) { return null; } })());
  const tctRaw = (() => { try { return ss.getItem('teachingClassType'); } catch (e) { return null; } })();

  const safeBatchType = stuObj?.electiveBatch?.typeCode ?? batchObj?.typeCode ?? null;
  const safeCampusCode = campusObj?.code ?? stuObj?.campus ?? null;
  const safeCampusLabel = isSafeShortEnum(campusObj?.name) ? campusObj.name.trim() : null;

  return {
    available: true,
    allKeys: allKeys.sort(),
    token: { present: Boolean(tokenRaw), type: typeof tokenRaw, length: tokenRaw ? String(tokenRaw).length : 0 },
    studentInfo: stuObj ? { present: true, schema: describeSchema(stuObj) } : { present: false },
    currentBatch: batchObj ? {
      present: true,
      schema: describeSchema(batchObj),
      safeEnums: {
        typeCode: isSafeShortEnum(String(batchObj.typeCode ?? '')) ? String(batchObj.typeCode) : null,
        canSelect: isSafeShortEnum(String(batchObj.canSelect ?? '')) ? String(batchObj.canSelect) : null,
      },
    } : { present: false },
    currentCampus: campusObj ? {
      present: true,
      schema: describeSchema(campusObj),
      safeEnums: {
        code: isSafeShortEnum(String(campusObj.code ?? '')) ? String(campusObj.code) : null,
        campusLabel: safeCampusLabel,
      },
    } : { present: false },
    teachingClassType: {
      present: Boolean(tctRaw),
      value: /^[A-Z0-9_]{2,16}$/.test(String(tctRaw || '')) ? String(tctRaw) : (tctRaw ? '<NON_ENUM>' : null),
    },
    inferredSafeEnums: {
      batchTypeCode: safeBatchType != null && isSafeShortEnum(String(safeBatchType)) ? String(safeBatchType) : null,
      campusCode: safeCampusCode != null && isSafeShortEnum(String(safeCampusCode)) ? String(safeCampusCode) : null,
    },
  };
}

function collectKeys(arr) {
  const keys = new Set();
  for (const item of arr || []) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      for (const k of Object.keys(item)) keys.add(k);
    }
  }
  return Array.from(keys).sort();
}

function extractPublicEnumList(list, labelKey = 'name') {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 15).map(item => {
    if (!item || typeof item !== 'object') return null;
    const out = {};
    if (item.code != null && isSafeShortEnum(String(item.code))) out.code = String(item.code);
    if (item.grade != null && isSafeShortEnum(String(item.grade))) out.grade = String(item.grade);
    if (item.typeCode != null && isSafeShortEnum(String(item.typeCode))) out.typeCode = String(item.typeCode);
    if (item.canSelect != null && isSafeShortEnum(String(item.canSelect))) out.canSelect = String(item.canSelect);
    if (isSafeShortEnum(item[labelKey])) out.label = item[labelKey].trim();
    return Object.keys(out).length ? out : null;
  }).filter(Boolean);
}

function recordApiResponse(diagKey, rawData, meta = {}) {
  if (!diagKey || !rawData || typeof rawData !== 'object') return;
  const topLevelKeys = Object.keys(rawData).sort();
  const dataList = Array.isArray(rawData.dataList)
    ? rawData.dataList
    : (Array.isArray(rawData.data?.dataList) ? rawData.data.dataList
      : (Array.isArray(rawData.data?.list) ? rawData.data.list : null));

  let hasTcList = false;
  let courseItemKeys = [];
  let tcItemKeys = [];
  let samples = [];

  if (Array.isArray(dataList)) {
    courseItemKeys = collectKeys(dataList);
    const tcItems = [];
    for (const item of dataList) {
      if (Array.isArray(item?.tcList) && item.tcList.length) {
        hasTcList = true;
        tcItems.push(...item.tcList);
      }
    }
    tcItemKeys = collectKeys(tcItems);
    samples = sanitizeObject(dataList.slice(0, 2), { maxItems: 2, maxDepth: 5 });
  } else if (rawData.data && typeof rawData.data === 'object') {
    courseItemKeys = Object.keys(rawData.data).sort();
    const cleanedData = sanitizeObject(rawData.data, { maxItems: 2, maxDepth: 4 });
    // 学生个人信息接口中额外剔除个人学院/专业/年级/性别等身份识别字段（课程列表公开学院名不受影响）
    if (cleanedData && typeof cleanedData === 'object' && diagKey.startsWith('student/')) {
      for (const pk of ['departmentName', 'collegeName', 'department', 'college', 'majorName', 'major', 'grade', 'gender', 'schoolClass', 'schoolClassName']) {
        delete cleanedData[pk];
      }
    }
    samples = [cleanedData];
  }

  const allObservedKeys = new Set([...topLevelKeys, ...courseItemKeys, ...tcItemKeys]);
  const auditFieldPresence = {};
  for (const field of getAuditTargetFields()) {
    auditFieldPresence[field] = allObservedKeys.has(field);
  }

  const entry = {
    recordedAt: new Date().toISOString(),
    method: meta.method || 'GET',
    status: meta.status || 200,
    category: meta.category || null,
    topLevelKeys,
    totalCount: rawData.totalCount ?? rawData.data?.totalCount ?? (Array.isArray(dataList) ? dataList.length : null),
    itemCount: Array.isArray(dataList) ? dataList.length : (rawData.data ? 1 : 0),
    hasTcList,
    courseItemKeys,
    tcItemKeys,
    auditFieldPresence,
    samples,
  };

  // 非隐私公共字典摘要（校区、志愿档位、轮次 typeCode）
  if (Array.isArray(rawData.data?.dictionaryList?.XQ)) {
    entry.publicCampusEnums = extractPublicEnumList(rawData.data.dictionaryList.XQ, 'name');
  }
  if (Array.isArray(rawData.data?.electiveBatchList)) {
    entry.publicBatchEnums = extractPublicEnumList(rawData.data.electiveBatchList, 'name');
    entry.auditFieldPresence.typeCode = rawData.data.electiveBatchList.some(b => b && 'typeCode' in b);
  }
  if ((diagKey.includes('publicinfo/volunteer.do') || diagKey.includes('elective/course/volunteer.do')) && Array.isArray(dataList)) {
    entry.publicVolunteerEnums = extractPublicEnumList(dataList, 'name');
  }

  _diagStore.endpoints.set(diagKey, entry);
}

// 严格校验 schema 树中仅包含类型标签字符串，绝不透传任何原始值
function sanitizeSchemaTree(node, depth = 0) {
  if (depth > 6 || node === null || node === undefined) return 'null';
  if (typeof node === 'string') {
    return _ALLOWED_SCHEMA_TYPES.has(node) ? node : 'string';
  }
  if (Array.isArray(node)) {
    return node.slice(0, 2).map(el => sanitizeSchemaTree(el, depth + 1));
  }
  if (typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      const cleanKey = String(k || '').slice(0, 80);
      if (!cleanKey) continue;
      if (cleanKey === '_encoding' && v === 'json-string') {
        out._encoding = 'json-string';
      } else {
        out[cleanKey] = sanitizeSchemaTree(v, depth + 1);
      }
    }
    return out;
  }
  return typeof node;
}

function sanitizeNativePayloadSection(section) {
  if (!section || typeof section !== 'object') return null;
  const keys = Array.isArray(section.keys)
    ? section.keys.map(k => String(k || '').slice(0, 80)).filter(Boolean).slice(0, 40)
    : [];
  let sanitized = null;
  if (section.sanitized && typeof section.sanitized === 'object' && !Array.isArray(section.sanitized)) {
    const out = {};
    for (const [k, v] of Object.entries(section.sanitized)) {
      if (isSensitiveKey(k)) continue;
      if (v && typeof v === 'object' && v._encoding === 'json-string' && 'value' in v) {
        out[k] = { _encoding: 'json-string', value: sanitizeObject(v.value, { maxItems: 3, maxDepth: 5 }) };
      } else {
        out[k] = sanitizeObject(v, { maxItems: 3, maxDepth: 5 });
      }
    }
    sanitized = out;
  } else if (section.sanitized !== undefined) {
    sanitized = sanitizeObject(section.sanitized, { maxItems: 3, maxDepth: 5 });
  }
  return {
    kind: typeof section.kind === 'string' ? section.kind.slice(0, 24) : undefined,
    keys,
    schema: section.schema != null ? sanitizeSchemaTree(section.schema, 0) : null,
    sanitized,
  };
}

function sanitizeNativeWriteRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const pathClean = sanitizeLocation({ pathname: String(raw.pathTemplate || ''), search: '' }).pathTemplate;
  if (!pathClean) return null;
  const headerNames = Array.isArray(raw.requestHeaders?.names)
    ? Array.from(new Set(raw.requestHeaders.names.map(h => String(h || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 48)).filter(Boolean))).sort()
    : [];
  const resp = raw.response && typeof raw.response === 'object' ? raw.response : {};
  const respSanitized = resp.sanitized !== undefined ? sanitizeObject(resp.sanitized, { maxItems: 3, maxDepth: 5 }) : null;
  if (respSanitized && typeof respSanitized === 'object' && /\/student\//i.test(pathClean) && respSanitized.data && typeof respSanitized.data === 'object') {
    for (const pk of ['departmentName', 'collegeName', 'department', 'college', 'majorName', 'major', 'grade', 'gender', 'schoolClass', 'schoolClassName', 'code']) {
      delete respSanitized.data[pk];
    }
  }
  return {
    observedAt: typeof raw.observedAt === 'string' ? raw.observedAt.slice(0, 32) : new Date().toISOString(),
    transport: raw.transport === 'fetch' ? 'fetch' : 'xhr',
    actionGuess: ['select', 'drop', 'changeVolunteer', 'enterBatch', 'other'].includes(raw.actionGuess) ? raw.actionGuess : 'other',
    method: String(raw.method || 'GET').toUpperCase().slice(0, 12),
    pathTemplate: pathClean,
    requestHeaders: {
      names: headerNames,
      contentType: raw.requestHeaders?.contentType ? scrubString(String(raw.requestHeaders.contentType)).slice(0, 100) : null,
      hasTokenHeader: Boolean(raw.requestHeaders?.hasTokenHeader || headerNames.includes('token')),
      hasAuthorizationHeader: Boolean(raw.requestHeaders?.hasAuthorizationHeader || headerNames.includes('authorization')),
    },
    query: sanitizeNativePayloadSection(raw.query),
    body: sanitizeNativePayloadSection(raw.body),
    response: {
      status: Number(resp.status) || 0,
      contentType: resp.contentType ? scrubString(String(resp.contentType)).slice(0, 100) : null,
      kind: typeof resp.kind === 'string' ? resp.kind.slice(0, 16) : 'empty',
      topLevelKeys: Array.isArray(resp.topLevelKeys)
        ? resp.topLevelKeys.map(k => String(k || '').slice(0, 80)).filter(Boolean).slice(0, 40)
        : [],
      schema: resp.schema != null ? sanitizeSchemaTree(resp.schema, 0) : null,
      sanitized: respSanitized,
    },
  };
}

function saveNativeWritesToLocal() {
  try {
    if (typeof localStorage === 'undefined' || !NX.isReadOnly()) return;
    localStorage.setItem(_NATIVE_WRITES_STORAGE_KEY, JSON.stringify({
      savedAt: Date.now(),
      items: _diagStore.nativeWrites,
    }));
  } catch (e) {}
}

function loadNativeWritesFromLocal() {
  try {
    if (typeof localStorage === 'undefined' || !NX.isReadOnly()) return;
    const raw = localStorage.getItem(_NATIVE_WRITES_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items)) return;
    if (Date.now() - Number(parsed.savedAt || 0) > _NATIVE_WRITES_TTL_MS) {
      localStorage.removeItem(_NATIVE_WRITES_STORAGE_KEY);
      return;
    }
    for (const item of parsed.items) {
      recordNativeWrite(item, { skipSave: true });
    }
  } catch (e) {}
}

function recordNativeWrite(rawObs, opts = {}) {
  if (!NX.isReadOnly()) return null;
  const clean = sanitizeNativeWriteRecord(rawObs);
  if (!clean) return null;
  const dup = _diagStore.nativeWrites.some(x =>
    x.observedAt === clean.observedAt && x.method === clean.method && x.pathTemplate === clean.pathTemplate
  );
  if (dup) return clean;
  _diagStore.nativeWrites.push(clean);
  if (_diagStore.nativeWrites.length > _MAX_NATIVE_WRITES) {
    _diagStore.nativeWrites.splice(0, _diagStore.nativeWrites.length - _MAX_NATIVE_WRITES);
  }
  if (!opts.skipSave) saveNativeWritesToLocal();
  return clean;
}

function clearNativeWrites() {
  _diagStore.nativeWrites.length = 0;
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(_NATIVE_WRITES_STORAGE_KEY);
  } catch (e) {}
}

function recordWriteProbe(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const beforeN = Number.isFinite(Number(raw.beforeCount)) ? Number(raw.beforeCount) : null;
  const afterN = Number.isFinite(Number(raw.afterCount)) ? Number(raw.afterCount) : null;
  const delta = (beforeN != null && afterN != null) ? (afterN - beforeN) : null;
  const rank = raw.rank != null ? String(raw.rank).slice(0, 8) : null;
  let inferredCountScope = 'unknown';
  if (raw.action === 'select' && raw.ok && delta != null) {
    if (rank && Number(rank) >= 2) {
      inferredCountScope = delta > 0 ? 'all_volunteers_total' : (delta === 0 ? 'first_volunteer_only' : 'inconclusive');
    } else if (rank === '1') {
      inferredCountScope = delta > 0 ? 'includes_first_volunteer' : 'unchanged_or_delayed';
    }
  }
  const entry = {
    at: new Date().toISOString(),
    action: ['select', 'drop'].includes(raw.action) ? raw.action : 'other',
    category: raw.category ? scrubString(String(raw.category)).slice(0, 16) : null,
    rank,
    ok: Boolean(raw.ok),
    msg: scrubString(String(raw.msg || '')).slice(0, 120),
    allowedSlotGrades: Array.isArray(raw.allowedSlotGrades) ? raw.allowedSlotGrades.map(g => String(g).slice(0, 8)).slice(0, 8) : null,
    beforeCount: beforeN,
    afterCount: afterN,
    delta,
    afterEnrolled: Number.isFinite(Number(raw.afterEnrolled)) ? Number(raw.afterEnrolled) : null,
    capacity: Number.isFinite(Number(raw.capacity)) ? Number(raw.capacity) : null,
    inferredCountScope,
  };
  _diagStore.writeProbes.push(entry);
  if (_diagStore.writeProbes.length > 20) _diagStore.writeProbes.shift();
  return entry;
}

function recordError(source, err) {
  const msg = scrubString(err?.message || String(err || 'unknown error')).slice(0, 240);
  _diagStore.errors.unshift({
    at: new Date().toISOString(),
    source: scrubString(String(source || 'unknown')).slice(0, 100),
    code: err?.code || null,
    status: err?.status || null,
    message: msg,
  });
  if (_diagStore.errors.length > 25) _diagStore.errors.length = 25;
}

function clearDiagnostics() {
  _diagStore.endpoints.clear();
  clearNativeWrites();
  _diagStore.writeProbes.length = 0;
  _diagStore.errors.length = 0;
}

function buildReport(opts = {}) {
  const loc = opts.location || (typeof location !== 'undefined' ? location : null);
  const ss = opts.sessionStorage || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  const endpointsObj = Object.fromEntries(_diagStore.endpoints.entries());

  const expectedKeys = getExpectedDiagEndpoints();
  const capturedKeys = Object.keys(endpointsObj);
  const missingEndpoints = expectedKeys.filter(k => !capturedKeys.includes(k));
  const nativeWrites = _diagStore.nativeWrites.slice();
  const nativeWritePaths = Array.from(new Set(nativeWrites.map(w => w.method + ' ' + w.pathTemplate)));

  return {
    meta: {
      app: 'XJTU Courses',
      adapter: NX.adapter?.id || 'unknown',
      version: NX.BUILD || NX.CUR_VER,
      readOnlyMode: NX.isReadOnly(),
      changeVolunteerEnabled: NX.canChangeVolunteer(),
      generatedAt: new Date().toISOString(),
      privacyNotice: '所有 token / Cookie / Authorization / 学号 / 姓名 / 手机号 / 邮箱 / 身份证号字段已自动剥离；请仍肉眼复核后再分享。',
    },
    pageEnvironment: {
      ...sanitizeLocation(loc),
      detectedEnv: NX.state?.siteEnv ? {
        ok: Boolean(NX.state.siteEnv.ok),
        isDirect: Boolean(NX.state.siteEnv.isDirect),
        isWebvpn: Boolean(NX.state.siteEnv.isWebvpn),
        isMock: Boolean(NX.state.siteEnv.isMock),
        tentative: Boolean(NX.state.siteEnv.tentative),
      } : null,
      phaseDetected: NX.state?.isPreselectPhase ? 'preselect' : 'realtime',
      season: NX.state?.season || null,
    },
    sessionStorageSchema: describeSessionStorage(ss),
    endpoints: endpointsObj,
    nativeWriteObservations: nativeWrites,
    writeProbes: _diagStore.writeProbes.slice(),
    errors: _diagStore.errors.slice(),
    coverageSummary: {
      capturedCount: capturedKeys.length,
      capturedEndpoints: capturedKeys,
      unvisitedEndpoints: missingEndpoints,
      nativeWriteCount: nativeWrites.length,
      nativeWritePaths,
      writeProbeCount: _diagStore.writeProbes.length,
      inferredVolunteerCountScope: (_diagStore.writeProbes.find(p => p.inferredCountScope === 'all_volunteers_total' || p.inferredCountScope === 'first_volunteer_only')?.inferredCountScope) || 'pending_rank2_test',
      tip: missingEndpoints.length
        ? '若需验证志愿人数统计口径，可在工作台用「第二志愿」选 1 门测试课再退选，然后导出此脱敏报告。'
        : '核心接口已覆盖；若已完成一次「选课（建议第 2 志愿）+ 退选」体验，可直接下载发回。',
    },
  };
}

// ─── Readable Privacy Confirmation Modal ──────────────────────
NX.showDiagnosticsModal = function () {
  const $ = NX.state?.$;
  const mask = $?.('xjtucourses-modal');
  const title = $?.('xjtucourses-modal-title');
  const body = $?.('xjtucourses-modal-body');
  if (!mask || !title || !body) return;

  const report = NX.diag.buildReport();
  const jsonText = JSON.stringify(report, null, 2);
  const cov = report.coverageSummary;

  title.textContent = '导出脱敏联调诊断 JSON（隐私确认预览）';
  body.innerHTML =
    '<div class="nx-diag-warn">' +
      '<b>🔒 发送前请肉眼复核：</b>以下报告已自动剥离 Token、Cookie、Authorization、学号、姓名、手机号、邮箱与身份证号，仅保留接口字段结构、脱敏样本及原生选/退课请求结构。' +
      '如仍有任何不愿分享的内容，可直接在下方文本框中手动删除后再复制或下载。' +
    '</div>' +
    '<div class="nx-diag-meta">' +
      '<span class="nx-tag nx-tag-ok">已采集接口：' + cov.capturedCount + ' 个</span>' +
      '<span class="nx-tag ' + (cov.writeProbeCount ? 'nx-tag-sel' : 'nx-tag-muted') + '">工作台选退课记录：' + (cov.writeProbeCount || 0) + ' 次</span>' +
      '<span class="nx-tag ' + (report.errors.length ? 'nx-tag-no' : 'nx-tag-muted') + '">异常记录：' + report.errors.length + ' 条</span>' +
    '</div>' +
    '<div class="nx-st" style="margin:4px 0 8px">如遇页面显示异常或接口报错，导出本脱敏 JSON 发回即可快速定位；如一切正常则无需导出。</div>' +
    '<textarea id="nx-diag-preview" class="nx-inp nx-ta" style="min-height:280px;font-family:var(--nx-font-mono);font-size:11px;line-height:1.45">' +
      NX.esc(jsonText) +
    '</textarea>' +
    '<div style="display:flex;gap:8px;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap">' +
      (cov.nativeWriteCount
        ? '<button type="button" class="nx-stage-btn" id="nx-diag-clear-writes" style="font-size:11px">清空已旁听写操作</button>'
        : '<span></span>') +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button type="button" class="nx-stage-btn" id="nx-diag-copy">确认无隐私 · 复制 JSON</button>' +
        '<button type="button" class="nx-stage-btn is-primary" id="nx-diag-download">确认无隐私 · 下载 .json 文件</button>' +
      '</div>' +
    '</div>';

  mask.classList.add('show');

  const clearBtn = $('nx-diag-clear-writes');
  if (clearBtn) {
    clearBtn.onclick = () => {
      NX.diag.clearNativeWrites();
      NX.showDiagnosticsModal();
      NX.showXkResult({ ok: true, msg: '已清空本地保存的原生写操作记录' });
    };
  }

  $('nx-diag-copy').onclick = async () => {
    const val = $('nx-diag-preview')?.value || jsonText;
    const ok = await NX.copyTextSafe(val);
    NX.showXkResult(ok
      ? { ok: true, msg: '脱敏诊断报告已复制到剪贴板' }
      : { ok: false, msg: '剪贴板写入受限，请手动全选文本框复制或点击下载' });
  };

  $('nx-diag-download').onclick = () => {
    const val = $('nx-diag-preview')?.value || jsonText;
    const blob = new Blob([val], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'xjtu-courses-sanitized-diagnostic-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    NX.showXkResult({ ok: true, msg: '已下载脱敏诊断 JSON 文件' });
  };
};

// ─── Bridge: 仅在只读联调模式下接收来自 MAIN world 被动旁听器的脱敏写接口记录 ───
function attachNativeObserverBridge() {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  if (!NX.isReadOnly() || window.__NX_DIAG_BRIDGE_ATTACHED__) return;
  window.__NX_DIAG_BRIDGE_ATTACHED__ = true;

  loadNativeWritesFromLocal();

  window.addEventListener('message', ev => {
    try {
      if (ev.source !== window) return;
      if (typeof location !== 'undefined' && location.origin && ev.origin && ev.origin !== location.origin) return;
      const d = ev.data;
      if (!d || d.source !== 'XJTU_COURSES_NATIVE_OBSERVER' || d.type !== 'NATIVE_WRITE_OBSERVED') return;
      recordNativeWrite(d.payload);
    } catch (e) {}
  });

  try {
    const targetOrigin = (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : '*';
    if (typeof window.postMessage === 'function') {
      window.postMessage({ source: 'XJTU_COURSES_DIAG_BRIDGE', type: 'FLUSH_NATIVE_OBSERVATIONS' }, targetOrigin);
    }
  } catch (e) {}
}

attachNativeObserverBridge();

NX.diag = {
  isSensitiveKey,
  scrubString,
  sanitizeObject,
  sanitizeNativeWriteRecord,
  describeSchema,
  sanitizeLocation,
  describeSessionStorage,
  recordApiResponse,
  recordNativeWrite,
  recordWriteProbe,
  clearNativeWrites,
  recordError,
  clearDiagnostics,
  buildReport,
  getAuditTargetFields,
};
