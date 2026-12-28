// ═══════════════════════════════════════════════════════════════
// XJTU Courses — MV3 Background Service Worker / Script
// 职责：仅为经用户显式单域名授权的自定义 AI 接口代理 fetch（绕过页面 CORS）
// 绝不拦截、代理或上传任何教务系统数据，绝无后台轮询。
// ═══════════════════════════════════════════════════════════════
'use strict';

const _isFirefoxApi = typeof browser !== 'undefined' && typeof browser.runtime?.onMessage?.addListener === 'function';
const _ext = _isFirefoxApi ? browser : (typeof chrome !== 'undefined' ? chrome : null);

const _activeAiControllers = new Map();

function _toOriginPattern(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.protocol === 'http:' && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return null;
    // Chrome/Edge/Firefox Match Patterns 严禁携带 :port，统一按 protocol://hostname/* 规范化
    // 注：WHATWG URL 对 IPv6 的 u.hostname 已自带方括号（如 "[2001:db8::1]"），直接使用即可，切勿二次包裹
    return `${u.protocol}//${u.hostname}/*`;
  } catch (e) {
    return null;
  }
}

function _hasOriginPermission(originPattern) {
  if (!originPattern || !_ext?.permissions?.contains) return Promise.resolve(false);
  if (_isFirefoxApi) {
    return _ext.permissions.contains({ origins: [originPattern] }).catch(() => false);
  }
  return new Promise(resolve => {
    try {
      _ext.permissions.contains({ origins: [originPattern] }, granted => {
        if (_ext.runtime?.lastError) resolve(false);
        else resolve(Boolean(granted));
      });
    } catch (e) {
      resolve(false);
    }
  });
}

async function _handleAiProxy(msg) {
  const url = String(msg?.url || '').trim();
  const originPattern = _toOriginPattern(url);
  if (!originPattern) {
    return { ok: false, error: '仅支持 HTTPS 接口地址或本地 http://127.0.0.1 / http://localhost 地址' };
  }

  const granted = await _hasOriginPermission(originPattern);
  if (!granted) {
    return {
      ok: false,
      needsPermission: true,
      originPattern,
      origin: originPattern.slice(0, -2),
      error: '尚未授权访问 ' + originPattern.slice(0, -2) + '（请点击「授权该 AI 域名」绕过页面 CORS 限制）',
    };
  }

  const requestId = String(msg.requestId || ('ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)));
  const timeoutMs = Math.max(5000, Math.min(180000, Number(msg.timeoutMs) || 60000));
  const ctrl = new AbortController();
  _activeAiControllers.set(requestId, ctrl);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);

  try {
    const init = msg.init || {};
    const resp = await fetch(url, {
      method: init.method || 'POST',
      headers: init.headers || {},
      body: init.body,
      signal: ctrl.signal,
    });
    const body = await resp.text();
    return {
      ok: true,
      status: resp.status,
      statusText: resp.statusText || '',
      body,
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        aborted: !timedOut,
        timedOut,
        error: timedOut ? ('AI 请求超时（超过 ' + Math.round(timeoutMs / 1000) + ' 秒），请稍后重试') : '已取消本次 AI 请求',
      };
    }
    return { ok: false, error: err?.message || '后台代理请求 AI 接口失败' };
  } finally {
    clearTimeout(timer);
    _activeAiControllers.delete(requestId);
  }
}

async function _handleOpenAiAuth(msg) {
  const originPattern = _toOriginPattern(msg?.url || msg?.origin || '');
  const baseUrl = _ext?.runtime?.getURL ? _ext.runtime.getURL('options.html') : 'options.html';
  const targetUrl = originPattern
    ? (baseUrl + '?origin=' + encodeURIComponent(originPattern.slice(0, -2)))
    : baseUrl;
  if (_ext?.tabs?.create) {
    if (_isFirefoxApi) {
      await _ext.tabs.create({ url: targetUrl });
    } else {
      await new Promise(resolve => _ext.tabs.create({ url: targetUrl }, () => resolve()));
    }
    return { ok: true };
  }
  return { ok: false, error: '无法打开域名授权页面' };
}

async function _dispatchMessage(msg) {
  if (!msg || typeof msg !== 'object') return undefined;
  if (msg.action === 'xjtucourses-ai-proxy') {
    return _handleAiProxy(msg);
  }
  if (msg.action === 'xjtucourses-ai-abort') {
    const ctrl = _activeAiControllers.get(String(msg.requestId || ''));
    if (ctrl) {
      ctrl.abort();
      _activeAiControllers.delete(String(msg.requestId || ''));
      return { ok: true, aborted: true };
    }
    return { ok: true, aborted: false };
  }
  if (msg.action === 'xjtucourses-check-ai-permission') {
    const originPattern = _toOriginPattern(msg.url || msg.origin || '');
    if (!originPattern) return { ok: false, granted: false, originPattern: '' };
    const granted = await _hasOriginPermission(originPattern);
    return { ok: true, granted, originPattern, origin: originPattern.slice(0, -2) };
  }
  if (msg.action === 'xjtucourses-open-ai-auth') {
    return _handleOpenAiAuth(msg);
  }
  return undefined;
}

if (_ext?.runtime?.onMessage?.addListener) {
  _ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.action !== 'string' || !msg.action.startsWith('xjtucourses-')) return undefined;
    if (msg.action === 'xjtucourses-toggle') return undefined;
    if (_isFirefoxApi) {
      return _dispatchMessage(msg);
    }
    _dispatchMessage(msg)
      .then(res => sendResponse(res))
      .catch(err => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { _toOriginPattern, _hasOriginPermission, _handleAiProxy, _dispatchMessage, _activeAiControllers };
}
