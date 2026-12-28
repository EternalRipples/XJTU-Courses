#!/usr/bin/env node
'use strict';
/**
 * Zero-dependency headless Chrome/Edge screenshot & Windows HiDPI layout verifier.
 * Renders the local mock server (scripts/mock-server.cjs) and captures exact
 * 1280x800 PNG store/documentation previews into docs/screenshots/ while checking
 * 125% (1536x864) and 150% (1280x720) viewport overflow safety.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createMockServer } = require('./mock-server.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'screenshots');

function findBrowserExecutable() {
  const candidates = process.platform === 'win32'
    ? [
        process.env.CHROME_PATH,
        path.join(process.env['ProgramFiles'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(process.env['ProgramFiles(x86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(process.env['ProgramFiles'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      ]
    : [
        process.env.CHROME_PATH,
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      ];
  return candidates.find(p => p && fs.existsSync(p)) || null;
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }
  close() {
    try { this.ws.close(); } catch (e) {}
  }
}

async function waitForDevTools(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (resp.ok) {
        const pages = await resp.json();
        const page = pages.find(p => p.type === 'page' && p.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch (e) {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('Timed out waiting for headless browser DevTools endpoint');
}

async function waitUntil(cdp, jsCondition, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await cdp.eval(`Boolean(${jsCondition})`).catch(() => false);
    if (ok) return true;
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for condition: ' + jsCondition);
}

async function setViewport(cdp, width, height, deviceScaleFactor = 2) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor,
    mobile: false,
  });
  await new Promise(r => setTimeout(r, 220));
}

async function checkLayoutBounds(cdp, label) {
  const metrics = await cdp.eval(`(() => {
    const host = document.getElementById('xjtucourses-host');
    const sr = host && host.shadowRoot;
    if (!sr) return { ok: false, reason: 'no shadowRoot' };
    const db = sr.getElementById('xjtucourses-dashboard');
    const hdr = sr.querySelector('.nx-header');
    const exitBtn = sr.getElementById('xjtucourses-exit');
    const fab = sr.getElementById('xjtucourses-launch');
    const vw = window.innerWidth, vh = window.innerHeight;
    const hdrRect = hdr.getBoundingClientRect();
    const exitRect = exitBtn.getBoundingClientRect();
    const fabRect = fab.getBoundingClientRect();
    return {
      vw, vh,
      dbScrollW: db.scrollWidth,
      dbClientW: db.clientWidth,
      hdrRight: Math.round(hdrRect.right),
      exitRight: Math.round(exitRect.right),
      exitVisible: exitRect.right <= vw + 2 && exitRect.bottom <= vh + 2 && exitRect.width > 20,
      fabVisible: fabRect.right <= vw + 2 && fabRect.bottom <= vh + 2 && fabRect.width > 20,
      overflowX: db.scrollWidth > db.clientWidth + 2,
    };
  })()`);
  console.log(`[DPI Check ${label}]`, JSON.stringify(metrics));
  if (metrics.overflowX || !metrics.exitVisible || !metrics.fabVisible) {
    throw new Error(`Layout overflow/clipping detected at ${label}: ${JSON.stringify(metrics)}`);
  }
  return metrics;
}

function readPngDimensions(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error('Invalid PNG header');
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

async function saveScreenshot(cdp, filename, expectW = 1280, expectH = 800) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(data, 'base64');
  const dims = readPngDimensions(buf);
  if (expectW && expectH && (dims.width !== expectW || dims.height !== expectH)) {
    throw new Error(`Screenshot ${filename} expected ${expectW}x${expectH}, got ${dims.width}x${dims.height}`);
  }
  const target = path.join(OUT_DIR, filename);
  fs.writeFileSync(target, buf);
  console.log('Saved screenshot:', path.relative(ROOT, target), `(${dims.width}x${dims.height}, ${buf.length} bytes)`);
}

async function main() {
  const browserBin = findBrowserExecutable();
  if (!browserBin) throw new Error('No Chrome/Edge executable found on this machine');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const { server } = createMockServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port: mockPort } = server.address();
  const baseUrl = `http://127.0.0.1:${mockPort}`;

  const cdpPort = 9222 + Math.floor(Math.random() * 500);
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-shot-'));
  const chrome = spawn(browserBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${tmpProfile}`,
    '--window-size=1536,864',
    'about:blank',
  ], { stdio: 'ignore' });

  let cdp;
  try {
    const pageTarget = await waitForDevTools(cdpPort);
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    // 1. Light Theme · Round 2 (Timetable + Campus Badges + Cross-Campus Commute Alert + Grouped Plan A)
    // Capture at exact Edge Store size: 1280x800 PNG (deviceScaleFactor=1)
    await setViewport(cdp, 1280, 800, 1);
    await cdp.send('Page.navigate', { url: `${baseUrl}/xsxkapp/sys/xsxkapp/*default/index.do?round=2&autolaunch=1` });
    await waitUntil(cdp, `document.getElementById('xjtucourses-host')?.shadowRoot?.querySelectorAll('.nx-cgroup, .nx-card').length >= 3`);
    await cdp.eval(`(() => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      sr.getElementById('xjtucourses-inner').dataset.theme = 'light';
      sr.getElementById('xjtucourses-theme').textContent = '浅色';
      const expandBtn = sr.querySelector('.nx-expand-pill');
      if (expandBtn) expandBtn.click();
      const hw = sr.getElementById('nx-pv-hide-weekends');
      if (hw && !hw.checked) { hw.checked = true; hw.dispatchEvent(new Event('change')); }
    })()`);
    await new Promise(r => setTimeout(r, 450));
    await checkLayoutBounds(cdp, 'Store 1280x800');
    await saveScreenshot(cdp, 'workbench-timetable.png', 1280, 800);

    // Verify Windows 125% (1536x864) & 150% DPI (1280x720) layout bounds
    await setViewport(cdp, 1536, 864, 1);
    await checkLayoutBounds(cdp, '125% DPI (1536x864)');
    await setViewport(cdp, 1280, 720, 1);
    await checkLayoutBounds(cdp, '150% DPI (1280x720)');

    // 2. Stage Cart & Credit / General-Education Section Breakdown at exact 1280x800 PNG + 150% DPI modal & Esc check
    await setViewport(cdp, 1280, 800, 1);
    await cdp.eval(`(async () => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      const xgxk = sr.querySelector('.nx-chip[data-f="XGXK"]');
      if (xgxk) xgxk.click();
    })()`);
    await waitUntil(cdp, `document.getElementById('xjtucourses-host')?.shadowRoot?.textContent?.includes('历史文化与哲学思辨')`);
    await cdp.eval(`(() => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      const stageBtn = sr.querySelector('[data-act="stage"]');
      if (stageBtn) stageBtn.click();
      sr.querySelector('.nx-rtab[data-rtab="stage"]')?.click();
    })()`);
    await new Promise(r => setTimeout(r, 400));
    await saveScreenshot(cdp, 'workbench-stage-drafts.png', 1280, 800);

    // Open Course Detail modal and verify modal fits within 1280x720 (150% DPI)
    await setViewport(cdp, 1280, 720, 1);
    await cdp.eval(`(() => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      sr.querySelector('[data-act="detail"]')?.click();
    })()`);
    await waitUntil(cdp, `document.getElementById('xjtucourses-host')?.shadowRoot?.getElementById('xjtucourses-modal')?.classList?.contains('show')`);
    await new Promise(r => setTimeout(r, 200));
    const modalFits = await cdp.eval(`(() => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      const m = sr.querySelector('#xjtucourses-modal .nx-modal');
      const r = m.getBoundingClientRect();
      return { bottom: Math.round(r.bottom), vh: window.innerHeight, ok: r.bottom <= window.innerHeight };
    })()`);
    console.log('[Modal 150% DPI Check]', JSON.stringify(modalFits));
    if (!modalFits.ok) throw new Error('Course detail modal clipped at 1280x720: ' + JSON.stringify(modalFits));

    // Verify Esc closes modal first, then collapses workbench cleanly back to native page
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await new Promise(r => setTimeout(r, 150));
    const afterEsc1 = await cdp.eval(`(() => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      return {
        modalOpen: sr.getElementById('xjtucourses-modal').classList.contains('show'),
        dbOpen: sr.getElementById('xjtucourses-dashboard').classList.contains('active'),
      };
    })()`);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await new Promise(r => setTimeout(r, 150));
    const afterEsc2 = await cdp.eval(`(() => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      return { dbOpen: sr.getElementById('xjtucourses-dashboard').classList.contains('active') };
    })()`);
    console.log('[Esc Hotkey Check]', JSON.stringify({ afterEsc1, afterEsc2 }));
    if (afterEsc1.modalOpen || !afterEsc1.dbOpen || afterEsc2.dbOpen) {
      throw new Error('Esc hotkey sequence did not behave as expected');
    }

    // 3. Dark Theme · Round 1 Pre-selection (5-Tier Probability Matrix + Volunteer Optimizer) at 1280x800 PNG
    await setViewport(cdp, 1280, 800, 1);
    await cdp.send('Page.navigate', { url: `${baseUrl}/xsxkapp/sys/xsxkapp/*default/index.do?round=1&autolaunch=1` });
    await waitUntil(cdp, `document.getElementById('xjtucourses-host')?.shadowRoot?.querySelectorAll('.nx-cgroup, .nx-card').length >= 3`);
    await cdp.eval(`(() => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      sr.getElementById('xjtucourses-inner').dataset.theme = 'dark';
      sr.getElementById('xjtucourses-theme').textContent = '深色';
      const expandBtn = sr.querySelector('.nx-expand-pill');
      if (expandBtn) expandBtn.click();
      sr.querySelector('.nx-rtab[data-rtab="volunteer"]').click();
    })()`);
    await new Promise(r => setTimeout(r, 450));
    await saveScreenshot(cdp, 'workbench-dark-preselect.png', 1280, 800);
  } finally {
    if (cdp) cdp.close();
    try { chrome.kill(); } catch (e) {}
    await new Promise(resolve => server.close(resolve));
    setTimeout(() => { try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch (e) {} }, 400);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
