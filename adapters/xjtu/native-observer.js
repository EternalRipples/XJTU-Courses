// ═══════════════════════════════════════════════════════════════
// Adapter [XJTU] — Native Write Observer (仅限只读联调构建打包)
// 运行于 MAIN world (document_start)，100% 被动旁听西交原生页面发出的
// 写操作请求（选课 / 退选 / 改志愿 / 候补等），绝不拦截、不修改、不代发请求。
//
// 隐私与安全红线：
//   - 绝不读取 document.cookie、sessionStorage、localStorage 或任何鉴权头的值
//   - 所有请求参数与响应体在发往隔离世界前即完成首轮敏感键剥离与正则清洗
//   - 仅保留 URL 路径模板、HTTP 方法、Content-Type、参数结构 schema 与脱敏样本
//   - 正式版打包（READ_ONLY_MODE = false）时 pack.cjs 会自动剔除此文件与 manifest 条目
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.__XJTU_COURSES_NATIVE_OBSERVER_INSTALLED__) return;
  window.__XJTU_COURSES_NATIVE_OBSERVER_INSTALLED__ = true;

  const MSG_SOURCE_OBSERVER = 'XJTU_COURSES_NATIVE_OBSERVER';
  const MSG_SOURCE_BRIDGE = 'XJTU_COURSES_DIAG_BRIDGE';
  const MAX_BUFFER = 30;
  const capturedBuffer = [];

  // 跳过已由插件只读接口采集或纯查询/认证类路径，其余 /elective/* 与写接口（含 xkxf.do）一律旁听
  const SKIP_PATH_RE = /(?:recommendedCourse|programCourse|publicCourse|testCourse|courseResult|teachingclass\/capacity|courseDetail|student\/(?!xkxf\.do)[^/]+\.do|publicinfo\/|index\.do|login|logout|captcha|verify|checkCode|getToken|heartbeat)\b/i;
  const STATIC_EXT_RE = /\.(?:js|css|png|jpg|jpeg|gif|svg|ico|woff2?|ttf|eot|map|html?)(?:\?|$)/i;
  const WRITE_PATH_HINT_RE = /\/(?:elective\/|xkxf\.do|.*(?:volunteer|select|choose|delete|drop|cancel|change|update|modify|edit|adjust|sort|swap|order|move|save|submit|alternate|queue|withdraw)[^/]*\.do)/i;

  const PUBLIC_SAFE_KEYS = new Set([
    'courseName', 'teacherName', 'departmentName', 'campusName',
    'courseTypeName', 'publicCourseTypeName', 'courseNatureName',
    'typeName', 'sportName', 'weekName', 'unitName',
  ]);

  const SENSITIVE_KEY_RE = /^(?:token|access_?token|refresh_?token|csrf_?token|xsrf_?token|cookie|set-cookie|authorization|auth|secret|password|passwd|pwd|session|sessionid|jsessionid|ticket|castgc|xh|student_?code|student_?id|stu_?code|stu_?id|user_?id|uid|account|netid|login_?name|user_?name|student_?name|real_?name|xm|name|mobile|phone|tel|telephone|email|mail|id_?card|sfzh|identity|card_?no|address|addr|dorm|class_?id|class_?name|school_?class|school_?class_?name|bjmc|bjdm|major_?training_?code|training_?code|operate_?ip|teacher_?name_?list|delete_?operate_?person_?name|avatar|photo|ip|client_?ip|openid|unionid)$/i;
  const SENSITIVE_SUBSTR_RE = /(token|cookie|authorization|password|passwd|secret|jsessionid|castgc|idcard|sfzh|studentid|studentcode|realname|studentname|schoolclass|operateip|mobile|phone|email)/i;

  function isSensitiveKey(k) {
    const key = String(k || '').trim();
    if (!key) return false;
    if (PUBLIC_SAFE_KEYS.has(key)) return false;
    return SENSITIVE_KEY_RE.test(key) || SENSITIVE_SUBSTR_RE.test(key);
  }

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
    s = s.replace(/(?<![A-Za-z0-9_-])\d{9,16}(?![A-Za-z0-9_-])/g, '<REDACTED_NUM>');
    s = s.replace(/\/(https?)\/([0-9a-f]{32,})(?=\/|$)/gi, (_, proto, hex) => '/' + proto + '/<WEBVPN_HEX_' + hex.length + '>');
    return s;
  }

  function sanitizePath(pathname) {
    return String(pathname || '')
      .replace(/^\/(https?)\/([0-9a-f]{32,})(?=\/|$)/i, (_, proto, hex) => '/' + proto + '/<WEBVPN_HEX_' + hex.length + '>')
      .replace(/\/student\/(?=[a-z0-9_-]*\d)[a-z0-9_-]{5,}\.do$/i, '/student/{studentCode}.do')
      .replace(/\/\d{7,}\b/g, '/{numericId}');
  }

  function describeSchema(val, depth) {
    const d = depth || 0;
    if (d > 5) return 'nested';
    if (val === null) return 'null';
    if (Array.isArray(val)) {
      if (!val.length) return ['array<empty>'];
      return [typeof val[0] === 'object' && val[0] !== null ? describeSchema(val[0], d + 1) : typeof val[0]];
    }
    if (typeof val === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        out[k] = (typeof v === 'object' && v !== null) ? describeSchema(v, d + 1) : typeof v;
      }
      return out;
    }
    return typeof val;
  }

  function sanitizeValue(val, depth) {
    const d = depth || 0;
    if (d > 5 || val === null || val === undefined) return val;
    if (typeof val === 'string') return scrubString(val).slice(0, 300);
    if (typeof val === 'number' || typeof val === 'boolean') return val;
    if (Array.isArray(val)) return val.slice(0, 3).map(item => sanitizeValue(item, d + 1));
    if (typeof val === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (isSensitiveKey(k)) continue;
        out[k] = sanitizeValue(v, d + 1);
      }
      return out;
    }
    return undefined;
  }

  function tryParseJson(str) {
    if (typeof str !== 'string') return null;
    const t = str.trim();
    if (!t || (t[0] !== '{' && t[0] !== '[')) return null;
    try { return JSON.parse(t); } catch (e) { return null; }
  }

  // 解析 key=val 列表（兼容嵌套 JSON 字符串参数，如 addParam={...} / deleteParam={...}）
  function inspectKvPairs(entries) {
    const schema = {};
    const sanitized = {};
    for (const [k, rawVal] of entries) {
      const valStr = typeof rawVal === 'string' ? rawVal : (rawVal && typeof rawVal.name === 'string' ? '<File>' : String(rawVal ?? ''));
      const parsed = tryParseJson(valStr);
      if (parsed && typeof parsed === 'object') {
        schema[k] = { _encoding: 'json-string', schema: describeSchema(parsed, 0) };
        if (!isSensitiveKey(k)) {
          sanitized[k] = { _encoding: 'json-string', value: sanitizeValue(parsed, 0) };
        }
      } else {
        schema[k] = typeof rawVal === 'string' ? 'string' : typeof rawVal;
        if (!isSensitiveKey(k)) {
          sanitized[k] = scrubString(valStr).slice(0, 160);
        }
      }
    }
    return { keys: Object.keys(schema).sort(), schema, sanitized };
  }

  function inspectBody(body, contentType) {
    if (body == null) return { kind: 'empty', keys: [], schema: null, sanitized: null };
    try {
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        return { kind: 'urlencoded', ...inspectKvPairs(Array.from(body.entries())) };
      }
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        return { kind: 'multipart', ...inspectKvPairs(Array.from(body.entries())) };
      }
      if (typeof body === 'string') {
        const trimmed = body.trim();
        if (!trimmed) return { kind: 'empty', keys: [], schema: null, sanitized: null };
        const parsed = tryParseJson(trimmed);
        if (parsed && typeof parsed === 'object') {
          return {
            kind: 'json',
            keys: Array.isArray(parsed) ? [] : Object.keys(parsed).sort(),
            schema: describeSchema(parsed, 0),
            sanitized: sanitizeValue(parsed, 0),
          };
        }
        if (trimmed.includes('=') || /x-www-form-urlencoded/i.test(String(contentType || ''))) {
          const sp = new URLSearchParams(trimmed);
          const entries = Array.from(sp.entries());
          if (entries.length) return { kind: 'urlencoded', ...inspectKvPairs(entries) };
        }
        return { kind: 'text', keys: [], schema: 'string', sanitized: scrubString(trimmed).slice(0, 160) };
      }
      return { kind: typeof body, keys: [], schema: typeof body, sanitized: null };
    } catch (e) {
      return { kind: 'unparsed', keys: [], schema: null, sanitized: null };
    }
  }

  function inspectResponse(text) {
    if (typeof text !== 'string' || !text.trim()) {
      return { kind: 'empty', schema: null, sanitized: null };
    }
    const parsed = tryParseJson(text);
    if (parsed && typeof parsed === 'object') {
      return {
        kind: 'json',
        topLevelKeys: Array.isArray(parsed) ? [] : Object.keys(parsed).sort(),
        schema: describeSchema(parsed, 0),
        sanitized: sanitizeValue(parsed, 0),
      };
    }
    return {
      kind: 'text',
      topLevelKeys: [],
      schema: 'string',
      sanitized: scrubString(text.trim()).slice(0, 160),
    };
  }

  function shouldObserveUrl(rawUrl, method) {
    try {
      const u = new URL(String(rawUrl || ''), window.location.href);
      if (u.origin !== window.location.origin) return null;
      const p = u.pathname || '';
      if (STATIC_EXT_RE.test(p)) return null;
      if (!/\/xsxkapp\//i.test(p)) return null;
      if (SKIP_PATH_RE.test(p)) return null;
      const m = String(method || 'GET').toUpperCase();
      if (WRITE_PATH_HINT_RE.test(p) || (m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS')) {
        return u;
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function classifyAction(pathTemplate) {
    const p = String(pathTemplate || '').toLowerCase();
    if (/delete|drop|cancel|withdraw|remove/.test(p)) return 'drop';
    if (/change|update|modify|edit|adjust|sort|swap|order|move/.test(p)) return 'changeVolunteer';
    if (/volunteer|select|choose|add|submit/.test(p)) return 'select';
    if (/xkxf/.test(p)) return 'enterBatch';
    return 'other';
  }

  function emitRecord(rec) {
    try {
      capturedBuffer.push(rec);
      if (capturedBuffer.length > MAX_BUFFER) capturedBuffer.shift();
      window.postMessage({
        source: MSG_SOURCE_OBSERVER,
        type: 'NATIVE_WRITE_OBSERVED',
        payload: rec,
      }, window.location.origin);
    } catch (e) {}
  }

  function buildRecord(meta) {
    const u = meta.urlObj;
    const pathTemplate = sanitizePath(u.pathname);
    const queryEntries = Array.from(u.searchParams.entries());
    const queryInfo = queryEntries.length
      ? inspectKvPairs(queryEntries)
      : { keys: [], schema: null, sanitized: null };
    const bodyInfo = inspectBody(meta.body, meta.contentType);
    const respInfo = inspectResponse(meta.responseText);

    const headerNames = Array.from(new Set((meta.headerNames || []).map(h => String(h).toLowerCase()))).sort();
    return {
      observedAt: new Date().toISOString(),
      transport: meta.transport,
      actionGuess: classifyAction(pathTemplate),
      method: String(meta.method || 'GET').toUpperCase(),
      pathTemplate,
      requestHeaders: {
        names: headerNames,
        contentType: meta.contentType ? String(meta.contentType).slice(0, 100) : null,
        hasTokenHeader: headerNames.includes('token'),
        hasAuthorizationHeader: headerNames.includes('authorization'),
      },
      query: queryInfo.keys.length ? queryInfo : null,
      body: bodyInfo.kind !== 'empty' ? bodyInfo : null,
      response: {
        status: Number(meta.status) || 0,
        contentType: meta.responseContentType ? String(meta.responseContentType).slice(0, 100) : null,
        ...respInfo,
      },
    };
  }

  // 响应隔离世界握手，补发页面 document_idle 前已旁听到的写操作
  window.addEventListener('message', function (ev) {
    try {
      if (ev.source !== window || ev.origin !== window.location.origin) return;
      if (!ev.data || ev.data.source !== MSG_SOURCE_BRIDGE || ev.data.type !== 'FLUSH_NATIVE_OBSERVATIONS') return;
      for (const rec of capturedBuffer) {
        window.postMessage({
          source: MSG_SOURCE_OBSERVER,
          type: 'NATIVE_WRITE_OBSERVED',
          payload: rec,
        }, window.location.origin);
      }
    } catch (e) {}
  });

  // ─── 1. 被动旁听 XMLHttpRequest (jQuery $.ajax / axios 等) ───
  if (typeof window.XMLHttpRequest === 'function' && window.XMLHttpRequest.prototype) {
    const XHRProto = window.XMLHttpRequest.prototype;
    const origOpen = XHRProto.open;
    const origSetHeader = XHRProto.setRequestHeader;
    const origSend = XHRProto.send;

    XHRProto.open = function (method, url) {
      try {
        this.__nxObs = {
          method: String(method || 'GET').toUpperCase(),
          rawUrl: typeof url === 'string' ? url : String(url || ''),
          headerNames: [],
          contentType: null,
        };
      } catch (e) {}
      return origOpen.apply(this, arguments);
    };

    XHRProto.setRequestHeader = function (name, value) {
      try {
        if (this.__nxObs && name) {
          const lower = String(name).toLowerCase();
          this.__nxObs.headerNames.push(lower);
          // 仅记录非敏感的 content-type 值，绝不记录 token / authorization / cookie 值
          if (lower === 'content-type' && value != null) {
            this.__nxObs.contentType = String(value);
          }
        }
      } catch (e) {}
      return origSetHeader.apply(this, arguments);
    };

    XHRProto.send = function (body) {
      try {
        const meta = this.__nxObs;
        const urlObj = meta ? shouldObserveUrl(meta.rawUrl, meta.method) : null;
        if (urlObj) {
          const capturedBody = body;
          const onDone = () => {
            try {
              let respText = '';
              if (!this.responseType || this.responseType === 'text') {
                respText = typeof this.responseText === 'string' ? this.responseText : '';
              } else if (this.responseType === 'json' && this.response != null) {
                respText = JSON.stringify(this.response);
              }
              const respCt = typeof this.getResponseHeader === 'function'
                ? this.getResponseHeader('content-type')
                : null;
              emitRecord(buildRecord({
                transport: 'xhr',
                urlObj,
                method: meta.method,
                headerNames: meta.headerNames,
                contentType: meta.contentType,
                body: capturedBody,
                status: this.status,
                responseContentType: respCt,
                responseText: respText,
              }));
            } catch (e) {}
          };
          this.addEventListener('loadend', onDone, { once: true });
        }
      } catch (e) {}
      return origSend.apply(this, arguments);
    };
  }

  // ─── 2. 被动旁听 window.fetch ───────────────────────────────
  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch;
    window.fetch = function (input, init) {
      let obsMeta = null;
      try {
        const isReq = typeof Request !== 'undefined' && input instanceof Request;
        const rawUrl = isReq ? input.url : String(input || '');
        const method = String((init && init.method) || (isReq && input.method) || 'GET').toUpperCase();
        const urlObj = shouldObserveUrl(rawUrl, method);
        if (urlObj) {
          const headerNames = [];
          let contentType = null;
          const collectHeaders = h => {
            if (!h) return;
            if (typeof Headers !== 'undefined' && h instanceof Headers) {
              h.forEach((v, k) => {
                const lower = String(k).toLowerCase();
                headerNames.push(lower);
                if (lower === 'content-type') contentType = v;
              });
            } else if (Array.isArray(h)) {
              for (const pair of h) {
                if (Array.isArray(pair) && pair[0]) {
                  const lower = String(pair[0]).toLowerCase();
                  headerNames.push(lower);
                  if (lower === 'content-type') contentType = pair[1];
                }
              }
            } else if (typeof h === 'object') {
              for (const [k, v] of Object.entries(h)) {
                const lower = String(k).toLowerCase();
                headerNames.push(lower);
                if (lower === 'content-type') contentType = v;
              }
            }
          };
          if (isReq) collectHeaders(input.headers);
          if (init && init.headers) collectHeaders(init.headers);
          obsMeta = {
            urlObj,
            method,
            headerNames,
            contentType,
            body: init && 'body' in init ? init.body : null,
          };
        }
      } catch (e) {}

      const p = origFetch.apply(this, arguments);
      if (obsMeta && p && typeof p.then === 'function') {
        p.then(resp => {
          try {
            if (!resp || typeof resp.clone !== 'function') return;
            const clone = resp.clone();
            const status = resp.status;
            const respCt = resp.headers ? resp.headers.get('content-type') : null;
            clone.text().then(respText => {
              try {
                emitRecord(buildRecord({
                  transport: 'fetch',
                  urlObj: obsMeta.urlObj,
                  method: obsMeta.method,
                  headerNames: obsMeta.headerNames,
                  contentType: obsMeta.contentType,
                  body: obsMeta.body,
                  status,
                  responseContentType: respCt,
                  responseText: respText,
                }));
              } catch (e) {}
            }).catch(() => {});
          } catch (e) {}
        }).catch(() => {});
      }
      return p;
    };
  }
})();
