'use strict';

const _isFirefoxApi = typeof browser !== 'undefined' && typeof browser.permissions?.request === 'function';
const _ext = _isFirefoxApi ? browser : (typeof chrome !== 'undefined' ? chrome : null);

const CORE_HOST_SET = new Set([
  'https://xkfw.xjtu.edu.cn/*',
  'http://xkfw.xjtu.edu.cn/*',
  'https://webvpn.xjtu.edu.cn/*',
]);

function normalizeOriginPattern(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const withProto = /^https?:\/\//i.test(s) ? s : ('https://' + s);
  try {
    const u = new URL(withProto);
    if (u.protocol === 'http:' && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
      return { error: '出于安全考虑，仅允许 HTTPS 域名或本地 http://127.0.0.1 / http://localhost 地址' };
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      return { error: '仅支持 https:// 或本地 http:// 地址' };
    }
    // 浏览器扩展 Match Pattern 严禁包含 :port（如 http://127.0.0.1:11434/* 会报 Invalid match pattern）；
    // WHATWG URL 对 IPv6 的 u.hostname 已自带方括号，直接使用即可避免双层方括号
    const pattern = `${u.protocol}//${u.hostname}/*`;
    return { origin: u.origin, pattern };
  } catch (e) {
    return { error: '无法解析该 URL，请检查地址格式（如 https://api.deepseek.com）' };
  }
}

function requestOriginPermission(pattern) {
  if (!_ext?.permissions?.request) return Promise.reject(new Error('当前环境不支持权限管理 API'));
  if (_isFirefoxApi) return _ext.permissions.request({ origins: [pattern] });
  return new Promise((resolve, reject) => {
    _ext.permissions.request({ origins: [pattern] }, granted => {
      if (_ext.runtime?.lastError) reject(new Error(_ext.runtime.lastError.message));
      else resolve(Boolean(granted));
    });
  });
}

function removeOriginPermission(pattern) {
  if (!_ext?.permissions?.remove) return Promise.reject(new Error('当前环境不支持权限管理 API'));
  if (_isFirefoxApi) return _ext.permissions.remove({ origins: [pattern] });
  return new Promise((resolve, reject) => {
    _ext.permissions.remove({ origins: [pattern] }, removed => {
      if (_ext.runtime?.lastError) reject(new Error(_ext.runtime.lastError.message));
      else resolve(Boolean(removed));
    });
  });
}

function getAllPermissions() {
  if (!_ext?.permissions?.getAll) return Promise.resolve({ origins: [] });
  if (_isFirefoxApi) return _ext.permissions.getAll();
  return new Promise(resolve => {
    _ext.permissions.getAll(perms => resolve(perms || { origins: [] }));
  });
}

if (typeof document !== 'undefined') {
  const verEl = document.getElementById('ver');
  const inputEl = document.getElementById('origin-input');
  const grantBtn = document.getElementById('grant-btn');
  const statusEl = document.getElementById('status');
  const listEl = document.getElementById('granted-list');

  try {
    const manifest = _ext?.runtime?.getManifest?.();
    if (verEl && manifest?.version) verEl.textContent = 'v' + manifest.version;
  } catch (e) {}

  const showStatus = (ok, msg) => {
    if (!statusEl) return;
    statusEl.className = 'status ' + (ok ? 'ok' : 'err');
    statusEl.textContent = msg;
  };

  const renderGranted = async () => {
    if (!listEl) return;
    try {
      const perms = await getAllPermissions();
      const custom = (perms.origins || []).filter(o => !CORE_HOST_SET.has(o));
      if (!custom.length) {
        listEl.innerHTML = '<div class="empty">暂未授权任何自定义 AI 域名（支持浏览器 CORS 的接口如部分官方 API 可不授权直连）。</div>';
        return;
      }
      listEl.innerHTML = '';
      for (const pattern of custom) {
        const row = document.createElement('div');
        row.className = 'item';
        const code = document.createElement('code');
        code.textContent = pattern;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-ghost';
        btn.textContent = '撤销授权';
        btn.onclick = async () => {
          try {
            await removeOriginPermission(pattern);
            showStatus(true, '已撤销域名权限：' + pattern);
            await renderGranted();
          } catch (e) {
            showStatus(false, '撤销失败：' + (e.message || e));
          }
        };
        row.append(code, btn);
        listEl.appendChild(row);
      }
    } catch (e) {
      listEl.innerHTML = '<div class="empty">无法读取已授权列表</div>';
    }
  };

  const prefill = new URLSearchParams(location.search).get('origin');
  if (prefill && inputEl) inputEl.value = prefill;

  if (grantBtn) {
    grantBtn.onclick = async () => {
      const parsed = normalizeOriginPattern(inputEl?.value);
      if (!parsed) { showStatus(false, '请输入要授权的 AI 接口地址'); return; }
      if (parsed.error) { showStatus(false, parsed.error); return; }
      try {
        const granted = await requestOriginPermission(parsed.pattern);
        if (granted) {
          showStatus(true, '已成功授权 ' + parsed.pattern + '！现在回到选课工作台重新点击 AI 按钮即可通过后台安全代理调用。');
          await renderGranted();
        } else {
          showStatus(false, '您取消了本次域名授权。如需使用该非 CORS 接口，可再次点击授权。');
        }
      } catch (e) {
        showStatus(false, '授权请求失败：' + (e.message || e));
      }
    };
  }

  renderGranted();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { normalizeOriginPattern, requestOriginPermission, removeOriginPermission, getAllPermissions };
}
