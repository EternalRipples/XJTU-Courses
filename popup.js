'use strict';

// 兼容 Firefox (browser.* 纯 Promise，禁止传回调) 与 Chrome/Edge (chrome.* 回调)
const _isFirefoxApi = typeof browser !== 'undefined' && typeof browser.tabs?.query === 'function';
const _ext = _isFirefoxApi ? browser : (typeof chrome !== 'undefined' ? chrome : null);

function queryActiveTab() {
  if (!_ext?.tabs?.query) return Promise.resolve(null);
  const queryInfo = { active: true, currentWindow: true };
  if (_isFirefoxApi) {
    return _ext.tabs.query(queryInfo).then(tabs => (tabs && tabs[0]) || null).catch(() => null);
  }
  return new Promise(resolve => {
    try {
      _ext.tabs.query(queryInfo, tabs => resolve((tabs && tabs[0]) || null));
    } catch (e) {
      resolve(null);
    }
  });
}

function sendTabMessage(tabId, msg) {
  if (!_ext?.tabs?.sendMessage) return Promise.reject(new Error('tabs.sendMessage 不可用'));
  if (_isFirefoxApi) {
    return _ext.tabs.sendMessage(tabId, msg);
  }
  return new Promise((resolve, reject) => {
    try {
      _ext.tabs.sendMessage(tabId, msg, resp => {
        if (_ext.runtime?.lastError) reject(new Error(_ext.runtime.lastError.message));
        else resolve(resp);
      });
    } catch (e) {
      reject(e);
    }
  });
}

function createTab(url) {
  if (!_ext?.tabs?.create) return Promise.resolve();
  if (_isFirefoxApi) return _ext.tabs.create({ url });
  return new Promise(resolve => _ext.tabs.create({ url }, () => resolve()));
}

function detectPopupTabStatus(url) {
  const s = String(url || '');
  if (/^https?:\/\/xkfw\.xjtu\.edu\.cn\b/i.test(s)) {
    return { cls: 'ok', text: '已连接西交本科生选课系统 (xkfw)', ready: true };
  }
  if (/^https?:\/\/webvpn\.xjtu\.edu\.cn\b/i.test(s)) {
    if (/\/https?\/[0-9a-f]{32,}\/.*xsxkapp/i.test(s) || /xsxkapp/i.test(s)) {
      return { cls: 'ok', text: '已检测到西交 WebVPN 选课页面，可启动工作台', ready: true };
    }
    return {
      cls: 'warn',
      text: '当前在西交 WebVPN，但尚未进入本科生选课页面（xsxkapp）；请先在 WebVPN 内点开选课系统',
      ready: false,
    };
  }
  return {
    cls: 'err',
    text: '请先打开西安交通大学选课网 (xkfw.xjtu.edu.cn，校内外均可直连)',
    ready: false,
  };
}

if (typeof document !== 'undefined') {
  const statusEl = document.getElementById('status');
  const launchBtn = document.getElementById('launch');
  const openBtn = document.getElementById('open-xkfw');
  const authBtn = document.getElementById('open-ai-auth');
  const verEl = document.getElementById('ver');

  const manifest = _ext?.runtime?.getManifest?.() || {};
  const versionLabel = manifest.version_name || manifest.version || '1.1.0';
  if (verEl) verEl.textContent = 'v' + versionLabel.replace(/^v/, '');

  queryActiveTab().then(tab => {
    if (!statusEl) return;
    if (!tab) {
      statusEl.textContent = '无法获取当前标签页';
      statusEl.className = 'status err';
      return;
    }
    const info = detectPopupTabStatus(tab.url || '');
    statusEl.textContent = info.text;
    statusEl.className = 'status ' + info.cls;
  });

  if (launchBtn) {
    launchBtn.onclick = async () => {
      const tab = await queryActiveTab();
      if (!tab) return;
      try {
        await sendTabMessage(tab.id, { action: 'xjtucourses-toggle' });
        window.close();
      } catch (e) {
        if (statusEl) {
          statusEl.textContent = '未连接到页面脚本，请确认已打开 xkfw.xjtu.edu.cn 选课页并刷新页面';
          statusEl.className = 'status err';
        }
      }
    };
  }

  if (openBtn) {
    openBtn.onclick = async () => {
      await createTab('https://xkfw.xjtu.edu.cn/xsxkapp/sys/xsxkapp/*default/index.do');
      window.close();
    };
  }

  if (authBtn) {
    authBtn.onclick = async () => {
      const url = _ext?.runtime?.getURL ? _ext.runtime.getURL('options.html') : 'options.html';
      await createTab(url);
      window.close();
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { queryActiveTab, sendTabMessage, createTab, detectPopupTabStatus };
}
