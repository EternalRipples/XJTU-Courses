'use strict';

const _browser = typeof browser !== 'undefined' ? browser : chrome;
const statusEl = document.getElementById('status');
const launchBtn = document.getElementById('launch');
const openBtn = document.getElementById('open-xkfw');
const verEl = document.getElementById('ver');

const manifest = _browser.runtime.getManifest();
const versionLabel = manifest.version_name || manifest.version || '1.0.0';
if (verEl) verEl.textContent = 'v' + versionLabel.replace(/^v/, '');

const XJTU_XK_RE = /^https?:\/\/(xkfw\.xjtu\.edu\.cn|webvpn\.xjtu\.edu\.cn)\b/i;

_browser.tabs.query({ active: true, currentWindow: true }, tabs => {
  const tab = tabs && tabs[0];
  if (!tab) {
    statusEl.textContent = '无法获取当前标签页';
    statusEl.className = 'status err';
    return;
  }
  const url = tab.url || '';
  if (XJTU_XK_RE.test(url)) {
    const isVpn = /webvpn\.xjtu\.edu\.cn/i.test(url);
    statusEl.textContent = isVpn ? '已检测到西交 WebVPN 页面，可启动工作台' : '已连接西交本科生选课系统 (xkfw)';
    statusEl.className = 'status ok';
  } else {
    statusEl.textContent = '请先打开西安交通大学选课网 (xkfw.xjtu.edu.cn，校内外均可直连)';
    statusEl.className = 'status err';
  }
});

launchBtn.onclick = () => {
  _browser.tabs.query({ active: true, currentWindow: true }, tabs => {
    if (!tabs || !tabs[0]) return;
    _browser.tabs.sendMessage(tabs[0].id, { action: 'xjtucourses-toggle' }, () => {
      if (_browser.runtime.lastError) {
        statusEl.textContent = '未连接到页面脚本，请确认已打开 xkfw.xjtu.edu.cn 并刷新页面';
        statusEl.className = 'status err';
      } else {
        window.close();
      }
    });
  });
};

openBtn.onclick = () => {
  _browser.tabs.create({ url: 'https://xkfw.xjtu.edu.cn/xsxkapp/sys/xsxkapp/*default/index.do' });
  window.close();
};
