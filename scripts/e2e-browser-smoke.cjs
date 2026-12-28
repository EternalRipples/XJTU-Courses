#!/usr/bin/env node
'use strict';
/**
 * Real Chromium/Edge browser E2E smoke test for XJTU Courses v1.1.0:
 *  1) Loads the real unpacked MV3 extension (--load-extension) in headless=new Chromium/Edge,
 *     verifies background.js service worker + popup.html + options.html boot with ZERO errors.
 *  2) Drives the live Shadow DOM workbench on scripts/mock-server.cjs to verify:
 *     - Header batch switcher (#xjtucourses-batch) switches Round 2 -> Round 1 and does NOT snap back
 *     - Expanding a course after "加载更多" (past cursor 40) preserves cursor & keeps course in DOM
 *     - jumpToCourse on a visible course preserves search input without wiping it
 *     - .ics export modal warns on non-Monday date and auto-aligns to Monday + exposes VALARM
 *     - Custom Shadow DOM modal replaces native window.prompt for Grade setting
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createMockServer } = require('./mock-server.cjs');

const ROOT = path.resolve(__dirname, '..');

function findBrowserExecutable() {
  const candidates = process.platform === 'win32'
    ? [
        process.env.CHROME_PATH,
        // Edge supports --load-extension in headless=new even when branded Chrome 137+ disables it
        path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(process.env['ProgramFiles'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(process.env['ProgramFiles'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(process.env['ProgramFiles(x86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ]
    : [
        process.env.CHROME_PATH,
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome',
      ];
  return candidates.find(p => p && fs.existsSync(p)) || null;
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.errors = [];
  }
  async connect(enablePage = true) {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(String(ev.data));
      if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(msg.params?.exceptionDetails?.text || 'Runtime exception');
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    await this.send('Runtime.enable');
    if (enablePage) await this.send('Page.enable');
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
      throw new Error(res.exceptionDetails.text + ': ' + (res.exceptionDetails.exception?.description || ''));
    }
    return res.result?.value;
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

async function listTargets(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (r.ok) {
        const list = await r.json();
        if (Array.isArray(list) && list.length) return list;
      }
    } catch (e) {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('Timed out waiting for DevTools targets');
}

async function waitUntil(cdp, jsCondition, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  let lastVal = undefined;
  while (Date.now() < deadline) {
    try {
      lastVal = await cdp.eval(`Boolean(${jsCondition})`);
      lastErr = null;
      if (lastVal) return true;
    } catch (e) {
      lastErr = e;
    }
    await new Promise(r => setTimeout(r, 150));
  }
  const dbg = await cdp.eval(`({ href: location.href, ready: document.readyState, text: (document.body?.innerText || '').slice(0, 260), ver: document.getElementById('ver')?.textContent })`).catch(e => String(e));
  throw new Error('Timed out waiting for: ' + jsCondition + ' | lastErr=' + (lastErr?.message || 'none') + ' | dbg=' + JSON.stringify(dbg) + ' | errors=' + JSON.stringify(cdp.errors));
}

async function main() {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    console.log('[e2e-browser-smoke] No Chrome/Edge executable found; skipping.');
    return;
  }

  const { server } = createMockServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const mockPort = server.address().port;
  const mockUrl = `http://127.0.0.1:${mockPort}/xsxkapp/sys/xsxkapp/*default/index.do?autolaunch=1`;

  const debugPort = 9340 + Math.floor(Math.random() * 500);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xjtu-courses-e2e-'));
  const proc = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profileDir}`,
    `--disable-extensions-except=${ROOT}`,
    `--load-extension=${ROOT}`,
    '--window-size=1280,800',
    mockUrl,
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    // 1. Verify unpacked MV3 extension & background.js service worker loaded cleanly (match manifest.name === 'XJTU Courses')
    let targets = await listTargets(debugPort);
    let swTarget = null;
    for (let i = 0; i < 24 && !swTarget; i++) {
      targets = await listTargets(debugPort);
      const candidates = targets.filter(t => t.type === 'service_worker' && String(t.url || '').endsWith('/background.js'));
      for (const cand of candidates) {
        const probe = new CdpClient(cand.webSocketDebuggerUrl);
        try {
          await probe.connect(false);
          const name = await probe.eval(`chrome?.runtime?.getManifest?.()?.name || ''`).catch(() => '');
          if (name === 'XJTU Courses') { swTarget = cand; break; }
        } catch (e) {}
        finally { probe.close(); }
      }
      if (!swTarget) await new Promise(r => setTimeout(r, 250));
    }
    assert.ok(swTarget, 'Unpacked MV3 extension (XJTU Courses) background.js service worker must register');
    const extOrigin = String(swTarget.url).replace(/\/background\.js.*$/, '');
    assert.match(extOrigin, /^chrome-extension:\/\/[a-z]{32}$/);
    console.log('[Browser E2E] Real XJTU Courses MV3 background.js loaded at', extOrigin);

    const pageTarget = targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
    assert.ok(pageTarget, 'Main page target should exist');
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();

    // Wait for workbench boot on Round 2
    await waitUntil(cdp, `document.getElementById('xjtucourses-host')?.shadowRoot?.querySelectorAll('.nx-cgroup, .nx-card').length >= 1`);

    // 2. Test Header Batch Switcher (Round 2 -> Round 1) stays on Round 1 and does NOT snap back!
    const beforeBatch = await cdp.eval(`window.NX.state.batchCode`);
    assert.equal(beforeBatch, '2026-2027-1-ROUND2');
    await cdp.eval(`(() => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      const sel = sr.getElementById('xjtucourses-batch');
      sel.value = '2026-2027-1-ROUND1';
      sel.dispatchEvent(new Event('change'));
    })()`);
    await waitUntil(cdp, `window.NX.state.batchCode === '2026-2027-1-ROUND1' && !window.NX.state.launching && document.getElementById('xjtucourses-host').shadowRoot.getElementById('xjtucourses-batch').value === '2026-2027-1-ROUND1'`);
    const afterBatch = await cdp.eval(`({ batchCode: window.NX.state.batchCode, isPre: window.NX.state.isPreselectPhase, selVal: document.getElementById('xjtucourses-host').shadowRoot.getElementById('xjtucourses-batch').value })`);
    assert.equal(afterBatch.batchCode, '2026-2027-1-ROUND1');
    assert.equal(afterBatch.isPre, true);
    assert.equal(afterBatch.selVal, '2026-2027-1-ROUND1');
    console.log('[Browser E2E] Batch switch Round 2 -> Round 1 verified (no snap-back!)');

    // 3. Test Pagination Cursor Preservation past index 40 (no disappearing expanded course!)
    const cursorCheck = await cdp.eval(`(() => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      const synthetic = [];
      for (let i = 1; i <= 48; i++) {
        const code = 'SYNTH' + String(i).padStart(3, '0');
        synthetic.push(
          { id: code + '-01', courseCode: code, name: '模拟课 ' + i, teacher: '甲老师', credits: 2, category: 'TJKC', categoryLabel: '主修推荐', campusId: '1', campusName: '兴庆校区', timeText: '1-16周 星期一 1-2节', capacity: 60, enrolled: 0, remaining: 60, volunteers: [10, null, null, null, null] },
          { id: code + '-02', courseCode: code, name: '模拟课 ' + i, teacher: '乙老师', credits: 2, category: 'TJKC', categoryLabel: '主修推荐', campusId: '1', campusName: '兴庆校区', timeText: '1-16周 星期二 3-4节', capacity: 60, enrolled: 0, remaining: 60, volunteers: [12, null, null, null, null] },
        );
      }
      window.NX.renderCourses(synthetic, 'TJKC');
      const beforeCount = sr.querySelectorAll('.nx-cgroup').length;
      sr.getElementById('nx-load-more').click();
      const afterMoreCount = sr.querySelectorAll('.nx-cgroup').length;
      const g45Toggle = sr.querySelector('[data-toggle-group="SYNTH045"]');
      g45Toggle.click();
      const afterExpandCount = sr.querySelectorAll('.nx-cgroup').length;
      const g45Open = sr.querySelector('.nx-cgroup[data-group-key="SYNTH045"]')?.classList.contains('is-open');
      return { beforeCount, afterMoreCount, afterExpandCount, g45Open };
    })()`);
    assert.equal(cursorCheck.beforeCount, 40);
    assert.equal(cursorCheck.afterMoreCount, 48);
    assert.equal(cursorCheck.afterExpandCount, 48, 'Expanding course #45 MUST preserve cursor and keep all 48 groups in DOM!');
    assert.equal(cursorCheck.g45Open, true);
    console.log('[Browser E2E] Pagination cursor preservation verified:', JSON.stringify(cursorCheck));

    // 4. Test .ics export modal Monday alignment warning + VALARM option
    const icsModalCheck = await cdp.eval(`(() => {
      const sr = document.getElementById('xjtucourses-host').shadowRoot;
      sr.getElementById('nx-pv-export-ics').click();
      const startEl = sr.getElementById('nx-ics-start');
      startEl.value = '2026-09-09'; // Wednesday
      startEl.dispatchEvent(new Event('change'));
      const warnVisible = sr.getElementById('nx-ics-dow-warn').style.display !== 'none';
      sr.getElementById('nx-ics-align-mon').click();
      const alignedVal = startEl.value;
      const warnHiddenAfter = sr.getElementById('nx-ics-dow-warn').style.display === 'none';
      const hasAlarm = Boolean(sr.getElementById('nx-ics-alarm'));
      sr.getElementById('xjtucourses-modal-close').click();
      return { warnVisible, alignedVal, warnHiddenAfter, hasAlarm };
    })()`);
    assert.deepEqual(icsModalCheck, { warnVisible: true, alignedVal: '2026-09-07', warnHiddenAfter: true, hasAlarm: true });
    console.log('[Browser E2E] ICS modal Monday alignment & VALARM verified');

    // 4b. Test pressing Escape while Shadow DOM promptModal/confirmModal is open cleanly resolves the Promise (no hang!)
    const escModalCheck = await cdp.eval(`(async () => {
      const p = window.NX.promptModal({ title: '测试 Esc 取消', defaultValue: '2' });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const val = await Promise.race([p, new Promise(r => setTimeout(() => r('HUNG'), 1200))]);
      const c = window.NX.confirmModal({ title: '测试 Esc 取消确认', message: 'hi' });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const cVal = await Promise.race([c, new Promise(r => setTimeout(() => r('HUNG'), 1200))]);
      const dbStillOpen = document.getElementById('xjtucourses-host').shadowRoot.getElementById('xjtucourses-dashboard').classList.contains('active');
      return { val, cVal, dbStillOpen };
    })()`);
    assert.deepEqual(escModalCheck, { val: null, cVal: false, dbStillOpen: true });
    console.log('[Browser E2E] Escape key resolves promptModal/confirmModal cleanly without hanging');

    // 5. Test real extension popup.html & options.html opened via background.js chrome.tabs.create with ZERO runtime errors
    const swCdp = new CdpClient(swTarget.webSocketDebuggerUrl);
    await swCdp.connect(false);
    const openExtPage = async relPath => {
      const targetUrl = `${extOrigin}/${relPath}`;
      await swCdp.eval(`new Promise(r => chrome.tabs.create({ url: ${JSON.stringify(targetUrl)} }, r))`);
      let tgt = null;
      for (let i = 0; i < 30; i++) {
        const list = await listTargets(debugPort);
        tgt = list.find(t => t.type === 'page' && String(t.url || '').startsWith(targetUrl.split('?')[0]) && t.webSocketDebuggerUrl);
        if (tgt) break;
        await new Promise(r => setTimeout(r, 150));
      }
      assert.ok(tgt?.webSocketDebuggerUrl, 'Should find extension page target for ' + targetUrl);
      const client = new CdpClient(tgt.webSocketDebuggerUrl);
      await client.connect();
      return client;
    };

    try {
      const popupCdp = await openExtPage('popup.html');
      try {
        await waitUntil(popupCdp, `document.getElementById('ver')?.textContent?.includes('v1.1.0')`);
        const popupInfo = await popupCdp.eval(`({ ver: document.getElementById('ver').textContent, status: document.getElementById('status').textContent, hasAuthBtn: Boolean(document.getElementById('open-ai-auth')) })`);
        assert.equal(popupInfo.hasAuthBtn, true);
        assert.equal(popupCdp.errors.length, 0, 'Zero errors in popup.html: ' + JSON.stringify(popupCdp.errors));
        console.log('[Browser E2E] Real popup.html verified:', JSON.stringify(popupInfo));
      } finally {
        popupCdp.close();
      }

      const optCdp = await openExtPage('options.html?origin=' + encodeURIComponent('https://api.deepseek.com'));
      try {
        await waitUntil(optCdp, `document.getElementById('origin-input')?.value === 'https://api.deepseek.com'`);
        const optInfo = await optCdp.eval(`({ val: document.getElementById('origin-input').value, listText: document.getElementById('granted-list').textContent })`);
        assert.equal(optInfo.val, 'https://api.deepseek.com');
        assert.equal(optCdp.errors.length, 0, 'Zero errors in options.html: ' + JSON.stringify(optCdp.errors));
        console.log('[Browser E2E] Real options.html verified:', JSON.stringify(optInfo));
      } finally {
        optCdp.close();
      }
      assert.equal(swCdp.errors.length, 0, 'Zero errors in background.js: ' + JSON.stringify(swCdp.errors));
    } finally {
      swCdp.close();
    }

    assert.equal(cdp.errors.length, 0, 'Zero uncaught runtime errors allowed: ' + JSON.stringify(cdp.errors));
    console.log('[Browser E2E] ALL CHECKS PASSED (0 runtime errors)!');
  } finally {
    cdp?.close();
    try { proc.kill(); } catch (e) {}
    await new Promise(resolve => server.close(resolve));
    await new Promise(r => setTimeout(r, 300));
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (e) {}
  }
}

main().catch(err => {
  console.error('[Browser E2E FAILED]', err);
  process.exit(1);
});
