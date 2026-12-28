// ═══════════════════════════════════════════════════════════════
// Adapter [XJTU] — Client: 西交 xsxkapp HTTP API 通信层
// 安全保障：
//   - 全链路串行限速（读取 ≥350ms 间隔，写入单飞互斥 ≥1000ms 间隔）
//   - 仅幂等读取支持指数退避重试（最多 2 次），写操作绝不盲目重试
//   - 遇 302 会话失效或连续异常立即熔断保护，绝不高频轰炸教务系统
//   - 无后台自动轮询、无自动刷课/抢课逻辑
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));
NX._xjtu = NX._xjtu || {};

NX._xjtu.limiter = NX.createRateLimiter({
  minIntervalMs: 350,
  maxRetries: 2,
  baseBackoffMs: 1000,
  circuitThreshold: 3,
  circuitCooldownMs: 30000,
});

NX._xjtu.getToken = function () {
  if (NX.state?.token) return NX.state.token;
  try {
    let t = typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem('token') || '') : '';
    if (!t && typeof location !== 'undefined' && location.search) {
      t = new URLSearchParams(location.search).get('token') || '';
    }
    if (t && NX.state) NX.state.token = t;
    return t;
  } catch (e) {
    return '';
  }
};

// ─── Network-Layer Write Firewall (只读联调硬锁) ──────────────
// 注意：/publicinfo/volunteer.do 与 /elective/course/volunteer.do 为只读查询接口，
// 写接口特指 /elective/volunteer.do 与 /elective/deleteVolunteer.do（及显式 isWrite 请求）。
NX._xjtu.WRITE_ENDPOINT_RE = /\/elective\/(?:volunteer|deleteVolunteer)\.do(?:\?|$)/i;

NX._xjtu.isBlockedWriteRequest = function (pathOrUrl, opts = {}) {
  if (!NX.isReadOnly()) return false;
  if (opts.isWrite) return true;
  return NX._xjtu.WRITE_ENDPOINT_RE.test(String(pathOrUrl || ''));
};

NX._xjtu.requestJson = function (pathOrUrl, opts = {}) {
  const {
    method = 'GET',
    params = null,
    form = null,
    timeout = 15000,
    signal = null,
    requireToken = true,
    idempotent = method.toUpperCase() === 'GET',
    minIntervalMs = 0,
    isWrite = false,
    diagKey = '',
    diagCategory = '',
  } = opts;

  // 第一道硬锁：在进入限流队列与 fetch 之前即彻底拦截任何写请求
  if (NX._xjtu.isBlockedWriteRequest(pathOrUrl, { isWrite })) {
    const err = new Error(NX.READ_ONLY_MSG);
    err.code = 'READ_ONLY';
    err.blocked = true;
    return Promise.reject(err);
  }
  if (signal?.aborted) {
    const err = new Error('查询已取消');
    err.code = 'ABORTED';
    return Promise.reject(err);
  }

  return NX._xjtu.limiter.schedule(async () => {
    // 二次复核（防并发调度期间模式切换）
    if (NX._xjtu.isBlockedWriteRequest(pathOrUrl, { isWrite })) {
      const err = new Error(NX.READ_ONLY_MSG);
      err.code = 'READ_ONLY';
      err.blocked = true;
      throw err;
    }

    const base = NX.state?.BASE || '';
    let url = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : (base + pathOrUrl);
    if (params && Object.keys(params).length) {
      const qs = new URLSearchParams(params).toString();
      url += (url.includes('?') ? '&' : '?') + qs;
    }

    const token = NX._xjtu.getToken();
    if (requireToken && !token) {
      const err = new Error('未检测到选课登录令牌（token），请确认已登录 xkfw.xjtu.edu.cn 并进入选课页面');
      err.code = 'NO_TOKEN';
      throw err;
    }

    const headers = { 'X-Requested-With': 'XMLHttpRequest' };
    if (token) headers['token'] = token;

    let body;
    if (form && method.toUpperCase() === 'POST') {
      headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
      body = new URLSearchParams(form).toString();
    }

    const ctrl = new AbortController();
    let abortedByParent = false;
    const onParentAbort = () => { abortedByParent = true; ctrl.abort(); };
    if (signal) {
      if (signal.aborted) { abortedByParent = true; ctrl.abort(); }
      else signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timer = setTimeout(() => ctrl.abort(), timeout);

    try {
      const resp = await fetch(url, {
        method,
        headers,
        body,
        credentials: 'include',
        cache: 'no-store',
        signal: ctrl.signal,
      });
      const text = await resp.text();
      if (!resp.ok) {
        const err = new Error('教务接口 HTTP ' + resp.status);
        err.status = resp.status;
        throw err;
      }
      const trimmed = text.trim();
      if (!trimmed || trimmed.startsWith('<')) {
        const isCas = /统一身份认证|login\.xjtu\.edu\.cn|cas\/login|webvpn/i.test(trimmed);
        const err = new Error(isCas ? '选课会话已失效，请刷新页面重新完成统一身份认证' : '教务接口返回了非 JSON 内容，请刷新后重试');
        err.code = 'SESSION_EXPIRED';
        throw err;
      }
      const data = JSON.parse(trimmed);
      if (String(data?.code ?? '') === '302' || /未查询到登录信息|登录超时|请重新登录/.test(String(data?.msg || ''))) {
        const err = new Error(data?.msg || '选课会话已失效，请刷新页面重新登录');
        err.code = 'SESSION_EXPIRED';
        throw err;
      }
      if ((NX.isReadOnly() || NX.DIAG_EXPORT_ENABLED) && diagKey && NX.diag?.recordApiResponse) {
        NX.diag.recordApiResponse(diagKey, data, { category: diagCategory, method, status: resp.status });
      }
      return data;
    } catch (e) {
      if (e.name === 'AbortError') {
        const err = new Error(abortedByParent ? '查询已取消' : '请求教务接口超时，请稍后重试');
        err.code = abortedByParent ? 'ABORTED' : 'TIMEOUT';
        err.retryable = !abortedByParent;
        if (!abortedByParent && (NX.isReadOnly() || NX.DIAG_EXPORT_ENABLED)) {
          NX.diag?.recordError?.(diagKey || pathOrUrl, err);
        }
        throw err;
      }
      if (e instanceof TypeError) e.retryable = true;
      if (NX.isReadOnly() || NX.DIAG_EXPORT_ENABLED) {
        NX.diag?.recordError?.(diagKey || pathOrUrl, e);
      }
      throw e;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onParentAbort);
    }
  }, { idempotent, minIntervalMs, signal });
};

// ─── Read Endpoints ───────────────────────────────────────────

NX._xjtu.fetchBatches = async function (studentCode) {
  const sc = studentCode || NX.state.studentCode;
  if (!sc) return [];
  const data = await NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/student/' + encodeURIComponent(sc) + '.do', {
    params: { timestamp: String(Date.now()) },
    diagKey: 'student/{studentCode}.do',
  });
  const stuData = data?.data;
  if (stuData && typeof stuData === 'object' && NX.state) {
    const parseCr = v => (v !== null && v !== undefined && v !== '' && Number.isFinite(parseFloat(v)) && parseFloat(v) >= 0) ? parseFloat(v) : null;
    const totalReq = parseCr(stuData.totalCredit);
    const earnedCr = parseCr(stuData.getCredit);
    const remainCr = parseCr(stuData.needCredit);
    if (totalReq != null || earnedCr != null || remainCr != null) {
      NX.state.creditProfile = {
        totalRequired: totalReq ?? NX.state.creditProfile?.totalRequired ?? null,
        earned: earnedCr ?? NX.state.creditProfile?.earned ?? null,
        remaining: remainCr ?? NX.state.creditProfile?.remaining ?? null,
      };
    }
  }
  const list = stuData?.electiveBatchList || data?.electiveBatchList || [];
  return list.map(b => ({
    code: String(b.code || '').trim(),
    name: String(b.name || b.code || '').trim(),
    canSelect: String(b.canSelect ?? '1'),
    typeCode: String(b.typeCode || '').trim(),
    beginTime: String(b.beginTime || ''),
    endTime: String(b.endTime || ''),
    enabledCategories: NX._xjtu.extractEnabledCategories ? NX._xjtu.extractEnabledCategories(b) : null,
  })).filter(b => b.code);
};

NX._xjtu.enterBatch = async function (batchCode, batchType) {
  const { state } = NX;
  if (!batchCode || !state.studentCode) return { ok: false };
  // 只读模式下不向服务端提交 xkxf.do 会话变更，仅本地切换查看轮次
  if (NX.isReadOnly()) {
    return { ok: true, readOnlyLocalSwitch: true, campusId: state.campusId };
  }
  const res = await NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/student/xkxf.do', {
    method: 'POST',
    idempotent: false,
    isWrite: true,
    form: { xh: state.studentCode, xklcdm: batchCode, xklclx: String(batchType || '01') },
  });
  return { ok: true, campusId: res?.data?.campus ? String(res.data.campus) : null };
};

NX._xjtu.fetchCampuses = async function () {
  const data = await NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/publicinfo/dictionary.do', {
    params: { timestamp: String(Date.now()) },
    diagKey: 'publicinfo/dictionary.do',
  });
  const xq = data?.data?.dictionaryList?.XQ || data?.dictionaryList?.XQ || [];
  if (Array.isArray(xq) && xq.length) {
    return xq.map(x => ({
      code: String(x.code || '').trim(),
      name: String(x.name || x.code || '').trim(),
    })).filter(x => x.code);
  }
  return NX._xjtu.DEFAULT_CAMPUSES.slice();
};

NX._xjtu.fetchVolunteerSlots = async function () {
  try {
    const data = await NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/publicinfo/volunteer.do', {
      diagKey: 'publicinfo/volunteer.do',
    });
    const list = data?.dataList || data?.data?.dataList || [];
    if (Array.isArray(list) && list.length) {
      return list.map(v => ({
        grade: String(v.grade ?? '').trim(),
        name: String(v.name || ('第' + v.grade + '志愿')).trim(),
      })).filter(v => v.grade);
    }
  } catch (e) {}
  return NX._xjtu.DEFAULT_VOLUNTEER_TIERS.slice();
};

NX._xjtu.fetchSelected = async function () {
  const { state } = NX;
  if (!state.studentCode || !state.batchCode) return [];
  const data = await NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/elective/courseResult.do', {
    params: {
      timestamp: String(Date.now()),
      studentCode: state.studentCode,
      electiveBatchCode: state.batchCode,
    },
    diagKey: 'elective/courseResult.do',
  });
  const list = Array.isArray(data?.dataList)
    ? data.dataList
    : (Array.isArray(data?.data?.dataList) ? data.data.dataList : null);
  if (!Array.isArray(list)) {
    const keys = data && typeof data === 'object' ? Object.keys(data).slice(0, 8).join(', ') : typeof data;
    const msg = '已选课程接口返回结构与预期不符（未找到 dataList，顶层字段：' + (keys || '空') + '）';
    NX.diag?.recordError?.('schema:selected', new Error(msg));
    NX.setModuleDegraded?.('selected', { module: 'selected', kind: 'schema', reason: msg });
    return [];
  }
  NX.clearModuleDegraded?.('selected');
  const out = [];
  for (const d of list) {
    if (!d || typeof d !== 'object') continue;
    try {
      const c = NX._xjtu.normalizeCourse(d, d.teachingClassType || d.courseType || 'TJKC', null);
      c.selected = true;
      if (c.id) out.push(c);
    } catch (e) {
      NX.diag?.recordError?.('parser:selected', e);
    }
  }
  return out;
};

// 串行礼貌分页拉取（支持 AbortController 取消、分页进度回调、超限截断元信息与服务端关键词检索）
NX._xjtu.fetchCategory = async function (categoryCode, opts = {}) {
  const { state } = NX;
  const cat = String(categoryCode || 'TJKC').toUpperCase();
  const meta = NX._xjtu.CATEGORY_MAP[cat];
  if (!meta) return [];
  const campusId = String(opts.campusId || state.campusId || '1');
  const keyword = String(opts.keyword || '').trim();
  const isMajor = String(opts.isMajor || state.isMajor || '1');
  const pageSize = 50;
  const maxPages = Math.max(1, Math.min(40, opts.maxPages || (keyword ? 10 : 25)));
  const pageIntervalMs = Math.max(400, Number(opts.minIntervalMs) || 400);
  const shortEp = meta.endpoint.replace(/^\/xsxkapp\/sys\/xsxkapp\//, '');
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const rawCountOf = resp => {
    if (Array.isArray(resp)) return resp.length;
    const rawList = resp?.dataList || resp?.data?.list || resp?.data?.dataList || resp?.rows || resp?.datas;
    return Array.isArray(rawList) ? rawList.length : 0;
  };

  const queryPage = async pageNum => {
    const querySetting = JSON.stringify({
      data: {
        studentCode: state.studentCode,
        campus: campusId,
        electiveBatchCode: state.batchCode,
        isMajor,
        teachingClassType: cat,
        checkConflict: '2',
        checkCapacity: '2',
        queryContent: keyword,
      },
      pageSize: String(pageSize),
      pageNumber: String(pageNum),
      order: '',
    });
    return NX._xjtu.requestJson(meta.endpoint, {
      method: 'POST',
      idempotent: true,
      minIntervalMs: pageIntervalMs,
      form: { querySetting },
      signal: opts.signal,
      diagKey: (pageNum === 0 && !keyword) ? (shortEp + '#' + cat) : '',
      diagCategory: cat,
    });
  };

  const first = await queryPage(0);
  const all = NX._xjtu.parseCatalogResponse(first, cat);
  let rawLoadedCount = rawCountOf(first);
  const totalCount = parseInt(first?.totalCount ?? first?.data?.totalCount ?? rawLoadedCount, 10) || rawLoadedCount || all.length;
  const rawPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const totalPages = Math.min(maxPages, rawPages);
  const seen = new Set(all.map(c => c.id));
  let hitEmptyEarly = false;
  if (onProgress) onProgress({ loadedPages: 1, totalPages, loadedCount: all.length, totalCount });

  for (let page = 1; page < totalPages; page++) {
    if (opts.signal?.aborted) {
      const abortErr = new Error('查询已取消');
      abortErr.code = 'ABORTED';
      throw abortErr;
    }
    const resp = await queryPage(page);
    const pageRawCount = rawCountOf(resp);
    const rows = NX._xjtu.parseCatalogResponse(resp, cat);
    if (!rows.length && pageRawCount === 0) {
      hitEmptyEarly = true;
      break;
    }
    rawLoadedCount += pageRawCount;
    for (const r of rows) {
      if (!seen.has(r.id)) { seen.add(r.id); all.push(r); }
    }
    if (onProgress) onProgress({ loadedPages: page + 1, totalPages, loadedCount: all.length, totalCount });
  }

  if (!keyword && state) {
    state.categoryMeta = state.categoryMeta || {};
    const metaKey = state.batchCode + ':' + campusId + ':' + cat;
    const truncated = rawPages > maxPages && !hitEmptyEarly && (rawLoadedCount < totalCount || rawLoadedCount >= maxPages * pageSize);
    state.categoryMeta[metaKey] = {
      totalCount,
      rawLoadedCount,
      loadedCount: all.length,
      truncated,
      maxPages,
      pageSize,
    };
  }
  return all;
};

NX._xjtu.fetchLiveCapacity = async function (course) {
  const { state } = NX;
  if (!course?.id || !state.studentCode) return null;
  const data = await NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/elective/teachingclass/capacity.do', {
    minIntervalMs: 600,
    params: {
      teachingClassId: course.id,
      capacitySuffix: course._adapterMeta?.capacitySuffix || '',
      xh: state.studentCode,
      timestamp: String(Date.now()),
    },
    diagKey: 'elective/teachingclass/capacity.do',
  });
  const payload = data?.data;
  if (!payload || typeof payload !== 'object') {
    const msg = '实时余量接口返回结构异常（缺少 data 对象），已降级为列表缓存余量';
    NX.diag?.recordError?.('schema:capacity', new Error(msg));
    NX.setModuleDegraded?.('capacity', { module: 'capacity', kind: 'schema', reason: msg });
    return null;
  }
  const capacity = parseInt(payload.classCapacity ?? 0, 10) || 0;
  const enrolled = parseInt(payload.numberOfSelected ?? 0, 10) || 0;
  if (capacity <= 0) {
    const msg = '实时余量接口未返回有效 classCapacity 字段（已记录原始字段用于诊断）';
    NX.diag?.recordError?.('schema:capacity', new Error(msg));
    NX.setModuleDegraded?.('capacity', { module: 'capacity', kind: 'schema', reason: msg });
    return null;
  }
  NX.clearModuleDegraded?.('capacity');
  const remaining = Math.max(0, capacity - enrolled);
  return {
    capacity,
    enrolled,
    remaining,
    available: remaining > 0,
    volunteers: NX._xjtu.extractVolunteerCounts(payload),
    ts: Date.now(),
  };
};

const _courseVolInflight = new Map();

// 查询指定课程/教学班当前允许填报的志愿等级列表（2026-12-28 预选实测新增，带去重缓存）
NX._xjtu.fetchCourseVolunteerSlots = async function (course, opts = {}) {
  const { state } = NX;
  if (!course?.id || !state.studentCode || !state.batchCode) return null;
  const cacheKey = String(course.id);
  const ttlMs = opts.ttlMs ?? 60000;
  const cached = state.courseVolunteerCache?.[cacheKey];
  if (!opts.force && cached && Date.now() - cached.ts < ttlMs) {
    return cached.slots;
  }
  if (_courseVolInflight.has(cacheKey)) {
    return _courseVolInflight.get(cacheKey);
  }
  const task = (async () => {
    try {
      const queryParam = JSON.stringify({
        data: {
          studentCode: state.studentCode,
          electiveBatchCode: state.batchCode,
          courseNumber: String(course.courseCode || course.id),
          teachingClassType: String(course.category || 'TJKC'),
          wid: String(course.id),
        },
      });
      const data = await NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/elective/course/volunteer.do', {
        method: 'GET',
        idempotent: true,
        minIntervalMs: 350,
        params: { queryParam, timestamp: String(Date.now()) },
        diagKey: 'elective/course/volunteer.do',
      });
      const list = data?.dataList || data?.data?.dataList || [];
      const slots = Array.isArray(list) && list.length
        ? list.map(v => ({
            grade: String(v.grade ?? '').trim(),
            name: String(v.name || ('第' + v.grade + '志愿')).trim(),
            isUse: v.isUse ?? null,
          })).filter(v => v.grade)
        : [];
      state.courseVolunteerCache = state.courseVolunteerCache || {};
      state.courseVolunteerCache[cacheKey] = { ts: Date.now(), slots };
      return slots;
    } catch (e) {
      return null;
    } finally {
      _courseVolInflight.delete(cacheKey);
    }
  })();
  _courseVolInflight.set(cacheKey, task);
  return task;
};

// ─── User-Triggered Write Endpoints (单飞互斥 + 礼貌间隔) ──────

NX._xjtu.waitForSelectResult = async function (studentCode, maxTries = 12, delayMs = 700, fallbackMsg = '选课成功') {
  const sc = studentCode || NX.state.studentCode;
  for (let i = 0; i < maxTries; i++) {
    const res = await NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/elective/studentstatus.do', {
      method: 'POST',
      idempotent: true,
      minIntervalMs: delayMs,
      form: { studentCode: sc },
    });
    const code = String(res?.code ?? '');
    if (code === '1') return { ok: true, msg: res.msg || fallbackMsg };
    if (code === '-1') return { ok: false, rejected: true, msg: res.msg || '教务系统拒绝了该请求' };
  }
  return { ok: false, uncertain: true, timeout: true, msg: '教务队列处理较慢，结果确认超时；正在自动刷新核对已选课表，请勿重复提交' };
};

NX._xjtu.selectCourse = async function (course, volunteerRank) {
  if (NX.isReadOnly()) {
    return { ok: false, blocked: true, code: 'READ_ONLY', msg: NX.READ_ONLY_MSG };
  }
  const { state } = NX;
  if (!course?.id) return { ok: false, msg: '未找到有效的教学班信息' };
  if (!state.studentCode || !state.batchCode) return { ok: false, msg: '缺少学号或选课轮次信息' };
  if (state.writeBusy) return { ok: false, msg: '上一条选退课操作尚未完成，请稍候' };

  state.writeBusy = true;
  let allowedSlotGrades = null;
  let beforeCount = Array.isArray(course.volunteers) && course.volunteers[0] != null ? course.volunteers[0] : null;
  try {
    const parsedRank = parseInt(volunteerRank, 10);
    const pickedRank = (Number.isInteger(parsedRank) && parsedRank >= 1 && parsedRank <= 5) ? String(parsedRank) : '1';

    // 预选期与西交原生前端一致：先查该课程当前可选的志愿等级，拦截不可用或已占满志愿档位
    if (state.isPreselectPhase) {
      const availSlots = await NX._xjtu.fetchCourseVolunteerSlots(course, { force: true });
      if (Array.isArray(availSlots) && availSlots.length > 0) {
        allowedSlotGrades = availSlots.map(s => String(s.grade));
        const usable = availSlots.filter(s => s.isUse !== '1' && s.isUse !== 1 && s.isUse !== true);
        if (!usable.length) {
          const rejMsg = '该课程（或共用志愿队列）当前全部志愿档位已占满，无法继续填报';
          if (NX.DIAG_EXPORT_ENABLED) {
            NX.diag?.recordWriteProbe?.({ action: 'select', category: course.category, rank: pickedRank, ok: false, msg: rejMsg, allowedSlotGrades, beforeCount, capacity: course.capacity });
          }
          return { ok: false, msg: rejMsg, availableSlots: [] };
        }
        if (!usable.some(s => String(s.grade) === pickedRank)) {
          const labels = usable.map(s => s.name || ('第' + s.grade + '志愿')).join('、');
          const rejMsg = '该课程当前不可选第' + pickedRank + '志愿（可选：' + labels + '）';
          if (NX.DIAG_EXPORT_ENABLED) {
            NX.diag?.recordWriteProbe?.({ action: 'select', category: course.category, rank: pickedRank, ok: false, msg: rejMsg, allowedSlotGrades, beforeCount, capacity: course.capacity });
          }
          return {
            ok: false,
            msg: rejMsg,
            availableSlots: usable,
          };
        }
      }
      // 交互测试版下，若选报第 2+ 志愿，提交前抓一次实时 capacity.do 作为精确基线（便于核对提交后是否 +1）
      if (NX.DIAG_EXPORT_ENABLED && Number(pickedRank) >= 2) {
        const preCap = await NX._xjtu.fetchLiveCapacity(course).catch(() => null);
        if (preCap && Array.isArray(preCap.volunteers) && preCap.volunteers[0] != null) {
          beforeCount = preCap.volunteers[0];
        }
      }
    }

    const data = {
      operationType: '1',
      studentCode: state.studentCode,
      electiveBatchCode: state.batchCode,
      teachingClassId: course.id,
      isMajor: String(course._adapterMeta?.isMajor || state.isMajor || '1'),
      campus: String(course.campusId || state.campusId || '1'),
      teachingClassType: String(course.category || 'TJKC'),
    };
    if (state.isPreselectPhase) {
      data.chooseVolunteer = pickedRank;
    }

    const accepted = await NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/elective/volunteer.do', {
      method: 'POST',
      idempotent: false,
      isWrite: true,
      minIntervalMs: 800,
      form: { addParam: JSON.stringify({ data }) },
    });
    const code = String(accepted?.code ?? '');
    if (code !== '1' && code !== '0') {
      const failMsg = accepted?.msg || '选课请求未被教务系统接受';
      if (NX.DIAG_EXPORT_ENABLED) {
        NX.diag?.recordWriteProbe?.({ action: 'select', category: course.category, rank: pickedRank, ok: false, msg: failMsg, allowedSlotGrades, beforeCount, capacity: course.capacity });
      }
      return { ok: false, msg: failMsg };
    }
    const okMsg = accepted?.msg || (state.isPreselectPhase ? '添加选课志愿成功' : '选课成功');
    if (state.courseVolunteerCache) state.courseVolunteerCache = {};
    if (state.categoryLoadedAt && course.category) {
      delete state.categoryLoadedAt[state.batchCode + ':' + state.campusId + ':' + course.category];
    }

    let finalRes;
    if (accepted?.sync === true) {
      finalRes = { ok: true, msg: okMsg };
    } else {
      try {
        finalRes = await NX._xjtu.waitForSelectResult(state.studentCode, 12, 700, okMsg);
      } catch (pollErr) {
        // 网络波动或会话失效时严禁盲目当成成功，返回 uncertain 由前端强制刷新核对真实已选课表
        finalRes = {
          ok: false,
          uncertain: true,
          msg: '选课请求已受理，但确认队列结果时发生异常（' + (pollErr?.message || '网络异常') + '），请刷新核对已选课表',
        };
      }
    }

    if (NX.DIAG_EXPORT_ENABLED && NX.diag?.recordWriteProbe) {
      const postCap = finalRes.ok ? await NX._xjtu.fetchLiveCapacity(course).catch(() => null) : null;
      if (postCap) {
        finalRes.postCapacity = postCap;
        if (state.capacityMap) state.capacityMap[course.id] = postCap;
      }
      NX.diag.recordWriteProbe({
        action: 'select',
        category: course.category,
        rank: state.isPreselectPhase ? pickedRank : null,
        ok: finalRes.ok,
        msg: finalRes.msg,
        allowedSlotGrades,
        beforeCount,
        afterCount: postCap?.volunteers?.[0] ?? null,
        afterEnrolled: postCap?.enrolled ?? null,
        capacity: postCap?.capacity ?? course.capacity,
      });
    }
    return finalRes;
  } catch (e) {
    if (NX.DIAG_EXPORT_ENABLED) {
      NX.diag?.recordWriteProbe?.({ action: 'select', category: course.category, rank: volunteerRank, ok: false, msg: e.message || '网络异常', allowedSlotGrades, beforeCount, capacity: course.capacity });
    }
    return { ok: false, msg: e.message || '网络异常，选课失败' };
  } finally {
    state.writeBusy = false;
  }
};

NX._xjtu.dropCourse = async function (courseOrId) {
  if (NX.isReadOnly()) {
    return { ok: false, blocked: true, code: 'READ_ONLY', msg: NX.READ_ONLY_MSG };
  }
  const { state } = NX;
  const courseObj = typeof courseOrId === 'object' ? courseOrId : NX.getCourseById?.(courseOrId);
  const id = typeof courseOrId === 'string' ? courseOrId : courseOrId?.id;
  if (!id) return { ok: false, msg: '缺少教学班 ID' };
  if (courseObj && courseObj.canDelete === false) {
    return { ok: false, msg: '教务系统标注该课程当前不可退选' };
  }
  if (!state.studentCode || !state.batchCode) return { ok: false, msg: '缺少学号或选课轮次信息' };
  if (state.writeBusy) return { ok: false, msg: '上一条选退课操作尚未完成，请稍候' };

  state.writeBusy = true;
  const beforeCount = Array.isArray(courseObj?.volunteers) && courseObj.volunteers[0] != null ? courseObj.volunteers[0] : null;
  try {
    const deleteParam = JSON.stringify({
      data: {
        operationType: '2',
        studentCode: state.studentCode,
        electiveBatchCode: state.batchCode,
        teachingClassId: id,
        isMajor: String(courseObj?._adapterMeta?.isMajor || state.isMajor || '1'),
      },
    });
    const res = await NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/elective/deleteVolunteer.do', {
      method: 'GET',
      idempotent: false,
      isWrite: true,
      minIntervalMs: 800,
      params: { timestamp: String(Date.now()), deleteParam },
    });
    const code = String(res?.code ?? '');
    if (code !== '1' && code !== '0') {
      const failMsg = res?.msg || '退选失败';
      if (NX.DIAG_EXPORT_ENABLED) {
        NX.diag?.recordWriteProbe?.({ action: 'drop', category: courseObj?.category, rank: courseObj?.selectedRank, ok: false, msg: failMsg, beforeCount, capacity: courseObj?.capacity });
      }
      return { ok: false, msg: failMsg };
    }
    const okMsg = res?.msg || '删除选课志愿成功';
    if (state.courseVolunteerCache) state.courseVolunteerCache = {};
    if (state.categoryLoadedAt && courseObj?.category) {
      delete state.categoryLoadedAt[state.batchCode + ':' + state.campusId + ':' + courseObj.category];
    }

    // 实测退选后西交原生页同样需查询 studentstatus.do 确认队列落库；若服务端明确拒绝(code==='-1')绝不可丢弃或误报成功！
    let finalRes;
    if (res?.sync === true) {
      finalRes = { ok: true, msg: okMsg };
    } else {
      try {
        finalRes = await NX._xjtu.waitForSelectResult(state.studentCode, 8, 600, okMsg);
      } catch (pollErr) {
        finalRes = {
          ok: false,
          uncertain: true,
          msg: '退选请求已提交，但确认结果时发生异常（' + (pollErr?.message || '网络异常') + '），请刷新核对已选课表',
        };
      }
    }

    if (NX.DIAG_EXPORT_ENABLED && NX.diag?.recordWriteProbe) {
      const postCap = (finalRes.ok && courseObj) ? await NX._xjtu.fetchLiveCapacity(courseObj).catch(() => null) : null;
      if (postCap && courseObj) {
        finalRes.postCapacity = postCap;
        if (state.capacityMap) state.capacityMap[courseObj.id] = postCap;
      }
      NX.diag.recordWriteProbe({
        action: 'drop',
        category: courseObj?.category,
        rank: courseObj?.selectedRank ?? null,
        ok: finalRes.ok,
        msg: finalRes.msg,
        beforeCount,
        afterCount: postCap?.volunteers?.[0] ?? null,
        afterEnrolled: postCap?.enrolled ?? null,
        capacity: postCap?.capacity ?? courseObj?.capacity,
      });
    }
    return finalRes;
  } catch (e) {
    if (NX.DIAG_EXPORT_ENABLED) {
      NX.diag?.recordWriteProbe?.({ action: 'drop', category: courseObj?.category, rank: courseObj?.selectedRank, ok: false, msg: e.message || '网络异常', beforeCount, capacity: courseObj?.capacity });
    }
    return { ok: false, msg: e.message || '网络异常，退选失败' };
  } finally {
    state.writeBusy = false;
  }
};

// 高危推断操作（先 deleteVolunteer.do 再 volunteer.do）：
// 即使关闭全局 READ_ONLY_MODE，在真机确认西交原生改志愿接口前仍默认硬锁禁用。
NX._xjtu.changeVolunteer = async function (course, targetRank) {
  if (NX.isReadOnly()) {
    return { ok: false, blocked: true, code: 'READ_ONLY', msg: NX.READ_ONLY_MSG };
  }
  if (!NX.canChangeVolunteer()) {
    return { ok: false, blocked: true, code: 'HIGH_RISK_DISABLED', msg: NX.CHANGE_VOL_LOCK_MSG };
  }
  if (!course?.id) return { ok: false, msg: '无效的教学班' };
  const dropRes = await NX._xjtu.dropCourse(course.id);
  if (!dropRes.ok) return { ok: false, msg: '取消原志愿失败：' + dropRes.msg };
  await new Promise(r => setTimeout(r, 900));
  const subRes = await NX._xjtu.selectCourse(course, targetRank);
  if (!subRes.ok) {
    return {
      ok: false,
      partial: true,
      msg: '原志愿已取消，但重新提交第' + targetRank + '志愿失败：' + subRes.msg + '（请手动补选）',
    };
  }
  return { ok: true, msg: '已调整为第' + targetRank + '志愿' };
};
