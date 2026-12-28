// ═══════════════════════════════════════════════════════════════
// XJTU Courses — Update: GitHub Releases 版本更新检查
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));

NX.cmpVer = function (a, b) {
  const va = NX.parseReleaseVersion(a);
  const vb = NX.parseReleaseVersion(b);
  if (!va || !vb) return 0;
  for (let i = 0; i < 4; i++) {
    const delta = (va.parts[i] || 0) - (vb.parts[i] || 0);
    if (delta) return Math.sign(delta);
  }
  return Math.sign(va.date - vb.date);
};

// 仅取 Release 开头 IMPORTANT 提示块的纯文本，避免插入远端 HTML
NX.releaseNotice = function (body) {
  const lines = typeof body === 'string' ? body.trimStart().split(/\r?\n/) : [];
  if (lines.shift()?.trim() !== '> [!IMPORTANT]') return '';
  const text = [];
  for (const line of lines) {
    if (!line.startsWith('>')) break;
    text.push(line.slice(1).trim());
  }
  return text.join(' ').trim().slice(0, 360);
};

NX.showReleaseNotice = function (notice, key) {
  const db = NX.state.$?.('xjtucourses-dashboard');
  if (!db || !notice) return;
  const old = NX.state.$?.('xjtucourses-release-notice');
  if (old?.dataset.noticeKey === key) return;
  old?.remove();
  const box = document.createElement('div');
  box.id = 'xjtucourses-release-notice';
  box.dataset.noticeKey = key;
  box.className = 'nx-lg-banner';
  box.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = notice;
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '知道了';
  close.style.flexShrink = '0';
  close.onclick = () => {
    box.remove();
    NX.store.set('dismissedReleaseNotice', key);
  };
  box.append(text, close);
  db.prepend(box);
};

NX.checkUpdate = async function (force = false) {
  const { store, CUR_VER, RELEASE_VER, DANGEROUS_VERS, GITHUB_REPO } = NX;
  if (DANGEROUS_VERS.includes(CUR_VER)) {
    NX.showDangerBanner();
    return { status: 'dangerous', current: RELEASE_VER };
  }
  if (!GITHUB_REPO) return { status: 'disabled' };
  try {
    if (!force) {
      const lastCheck = await store.get('lastUpdateCheck');
      if (lastCheck && Date.now() - lastCheck < 30 * 60 * 1000) return { status: 'skipped' };
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    let resp;
    try {
      resp = await fetch('https://api.github.com/repos/' + GITHUB_REPO + '/releases/latest', {
        cache: 'no-store',
        signal: ctrl?.signal,
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!resp.ok) {
      if (resp.status === 403 || resp.status === 429) {
        return {
          status: 'rate_limited',
          httpStatus: resp.status,
          msg: 'GitHub API 访问受限（HTTP ' + resp.status + '，校园网共享出口易触发匿名限流），请点击顶栏 GitHub 图标查看 Releases',
        };
      }
      return {
        status: 'error',
        httpStatus: resp.status,
        msg: '检查更新失败（GitHub 返回 HTTP ' + resp.status + '），请稍后重试',
      };
    }
    const data = await resp.json();
    await store.set('lastUpdateCheck', Date.now());
    const remote = String(data.tag_name || '').replace(/^v/, '');
    if (!NX.parseReleaseVersion(remote)) {
      return { status: 'error', msg: '无法解析远端版本号，请前往 GitHub Releases 核对' };
    }
    const cmp = NX.cmpVer(remote, RELEASE_VER);
    if (cmp > 0) {
      NX.showUpdateBanner(remote, 'https://github.com/' + GITHUB_REPO + '/releases/latest');
    }
    const notice = NX.releaseNotice(data.body);
    const key = remote + ':' + notice;
    if (notice && await store.get('dismissedReleaseNotice') !== key) {
      NX.showReleaseNotice(notice, key);
    }
    return {
      status: cmp > 0 ? 'update_available' : 'up_to_date',
      current: RELEASE_VER,
      remote,
    };
  } catch (e) {
    const isTimeout = e?.name === 'AbortError';
    return {
      status: 'error',
      msg: isTimeout ? '检查更新超时（连接 GitHub 超时），请稍后或手动查看 GitHub Releases' : '检查更新失败（网络异常或无法访问 GitHub）',
    };
  }
};

NX.showUpdateBanner = function (ver, url) {
  const $ = NX.state.$;
  if (!$ || $('xjtucourses-update-banner')) return;
  const db = $('xjtucourses-dashboard');
  if (!db) return;
  const banner = document.createElement('div');
  banner.id = 'xjtucourses-update-banner';
  banner.innerHTML =
    '<div class="nx-lg-banner">' +
    '<span>发现新版本 <b>v' + NX.esc(ver) + '</b>，建议更新获取最新功能与修复' +
    '<br><small style="opacity:.72;font-weight:400">更新前可先导出草稿 JSON 备份。</small></span>' +
    '<div style="display:flex;gap:8px;align-items:center">' +
    '<a href="' + NX.esc(url) + '" target="_blank" rel="noopener noreferrer" style="color:inherit;background:var(--nx-well);padding:4px 12px;border-radius:8px;text-decoration:none;font-size:12px;font-weight:600">前往下载</a>' +
    '<button type="button" id="xjtucourses-update-close" style="background:none;border:none;color:inherit;cursor:pointer;font-size:15px;line-height:1">✕</button>' +
    '</div></div>';
  db.prepend(banner);
  $('xjtucourses-update-close').onclick = () => banner.remove();
};

NX.showDangerBanner = function () {
  const $ = NX.state.$;
  if (!$ || $('xjtucourses-danger-banner')) return;
  const db = $('xjtucourses-dashboard');
  if (!db) return;
  const url = 'https://github.com/' + (NX.GITHUB_REPO || '') + '/releases/latest';
  const banner = document.createElement('div');
  banner.id = 'xjtucourses-danger-banner';
  banner.innerHTML =
    '<div class="nx-lg-banner" style="border-color:rgba(180,35,50,.32)">' +
    '<span>当前版本 <b style="color:var(--nx-red)">v' + NX.esc(NX.CUR_VER) + '</b> 存在严重问题，请尽快升级到 <a href="' + NX.esc(url) + '" target="_blank" rel="noopener noreferrer" style="color:var(--nx-red);font-weight:700;text-decoration:underline">最新版本</a></span>' +
    '<button type="button" id="xjtucourses-danger-close" style="background:none;border:none;color:inherit;cursor:pointer;font-size:15px;line-height:1">✕</button>' +
    '</div>';
  db.prepend(banner);
  $('xjtucourses-danger-close').onclick = () => banner.remove();
};
