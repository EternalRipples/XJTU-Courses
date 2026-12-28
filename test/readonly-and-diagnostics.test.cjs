'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

function loadFullStack(customFetch) {
  const localMem = {};
  const ctx = vm.createContext({
    window: { confirm: () => true },
    location: {
      protocol: 'https:',
      origin: 'https://webvpn.xjtu.edu.cn',
      hostname: 'webvpn.xjtu.edu.cn',
      pathname: '/https/77726476706e69737468656265737421e8fc4f8b223b2653770bc7b88b5c2d32/xsxkapp/sys/xsxkapp/*default/index.do',
      search: '?studentCode=2234110001&token=secret-url-token&round=1',
    },
    localStorage: {
      getItem: k => (k in localMem ? localMem[k] : null),
      setItem: (k, v) => { localMem[k] = String(v); },
      removeItem: k => { delete localMem[k]; },
    },
    fetch: customFetch || (async () => { throw new Error('unexpected fetch'); }),
    URL,
    URLSearchParams,
    AbortController,
    console,
    setTimeout,
    clearTimeout,
  });

  for (const rel of [
    'src/config.js',
    'src/diagnostics.js',
    'adapters/xjtu/constants.js',
    'adapters/xjtu/parser.js',
    'adapters/xjtu/client.js',
    'adapters/xjtu/index.js',
    'src/probability.js',
    'src/state.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx);
  }
  ctx.NX.state.BASE = 'https://xkfw.xjtu.edu.cn';
  ctx.NX.state.token = 'real-session-token-secret';
  ctx.NX.state.studentCode = '2234110001';
  ctx.NX.state.batchCode = '2026-2027-1-ROUND1';
  ctx.NX._xjtu.limiter = ctx.NX.createRateLimiter({ minIntervalMs: 100, maxRetries: 0 });
  return ctx.NX;
}

test('READ_ONLY_MODE hard-locks all write paths in client and state with ZERO network requests to volunteer.do / deleteVolunteer.do', async () => {
  const fetchCalls = [];
  const spyFetch = async (url, init) => {
    fetchCalls.push({ url: String(url), method: init?.method || 'GET' });
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ code: '1', dataList: [{ grade: 1, name: '第一志愿' }] }),
    };
  };

  const NX = loadFullStack(spyFetch);
  // Pre-selection final release enables direct select/drop while keeping high-risk in-place volunteer change hard-locked
  assert.equal(NX.READ_ONLY_MODE, false);
  assert.equal(NX.CHANGE_VOLUNTEER_ENABLED, false);
  assert.equal(NX.canChangeVolunteer(), false);

  // Verify the READ_ONLY_MODE safety firewall still hard-locks all write paths when toggled on
  NX.READ_ONLY_MODE = true;
  assert.equal(NX.isReadOnly(), true);

  const sampleCourse = { id: '20261-COMP2001-01', courseCode: 'COMP2001', name: '数据结构', category: 'TJKC', campusId: '1' };

  // 1. High-level adapter write methods all rejected with explicit read-only message
  const rSel = await NX.adapter.selectCourse(sampleCourse, 1);
  assert.equal(rSel.ok, false);
  assert.equal(rSel.blocked, true);
  assert.equal(rSel.msg, NX.READ_ONLY_MSG);

  const rDrop = await NX.adapter.dropCourse(sampleCourse);
  assert.equal(rDrop.ok, false);
  assert.equal(rDrop.blocked, true);
  assert.equal(rDrop.msg, NX.READ_ONLY_MSG);

  const rChg = await NX.adapter.changeVolunteer(sampleCourse, 2);
  assert.equal(rChg.ok, false);
  assert.equal(rChg.blocked, true);
  assert.equal(rChg.msg, NX.READ_ONLY_MSG);

  // 2. Batch diff submission blocked in state layer
  NX.state.savedDrafts = [{ id: 'd1', name: '方案A', courses: [sampleCourse] }];
  const rPromo = await NX.promoteDraft(0);
  assert.equal(rPromo.ok, false);
  assert.equal(rPromo.blocked, true);
  assert.equal(rPromo.msg, NX.READ_ONLY_MSG);

  // 3. enterBatch does not POST xkxf.do in read-only mode
  const rEnter = await NX.adapter.enterBatch('2026-2027-1-ROUND2');
  assert.equal(rEnter.readOnlyLocalSwitch, true);

  // 4. Direct low-level requestJson firewall blocks elective/volunteer.do and elective/deleteVolunteer.do
  await assert.rejects(
    () => NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/elective/volunteer.do', { method: 'POST', form: { addParam: '{}' } }),
    /只读模式/,
  );
  await assert.rejects(
    () => NX._xjtu.requestJson('/xsxkapp/sys/xsxkapp/elective/deleteVolunteer.do?deleteParam={}', { method: 'GET' }),
    /只读模式/,
  );

  // Assert ZERO network requests were emitted by any of the above write attempts
  assert.equal(fetchCalls.length, 0);

  // 5. Read-only /publicinfo/volunteer.do MUST still be allowed in read-only mode
  const tiers = await NX.adapter.fetchVolunteerSlots();
  assert.equal(tiers.length, 1);
  assert.equal(fetchCalls.length, 1);
  assert.match(fetchCalls[0].url, /\/publicinfo\/volunteer\.do/);

  // 6. High-risk changeVolunteer stays hard-disabled in release mode (READ_ONLY_MODE = false)
  NX.READ_ONLY_MODE = false;
  const rHighRisk = await NX.adapter.changeVolunteer(sampleCourse, 3);
  assert.equal(rHighRisk.ok, false);
  assert.equal(rHighRisk.code, 'HIGH_RISK_DISABLED');
  assert.equal(fetchCalls.length, 1, 'changeVolunteer must emit ZERO requests while CHANGE_VOLUNTEER_ENABLED is false');

  // 7. Course marked canDelete=false is refused locally before sending deleteVolunteer.do
  const lockedDrop = await NX.adapter.dropCourse({ ...sampleCourse, canDelete: false });
  assert.equal(lockedDrop.ok, false);
  assert.match(lockedDrop.msg, /不可退选/);
  assert.equal(fetchCalls.length, 1);
});

test('Diagnostics sanitizer thoroughly strips all PII/auth fields and scrubs sensitive string patterns', () => {
  const NX = loadFullStack();

  const dirty = {
    token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIyMjM0MTEwMDAxIn0.signature123',
    Cookie: 'JSESSIONID=ABC123456789; CASTGC=TGT-99999-secret; wengine_vpn_ticket=vpn_secret_xyz',
    Authorization: 'Bearer sk-super-secret-bearer-token-999',
    xh: '2234110001',
    studentId: '2234110001',
    studentCode: '2234110001',
    name: '张隐私',
    realName: '张真实姓名',
    studentName: '张同学',
    mobile: '13812345678',
    phone: '13987654321',
    email: 'zhangsan@stu.xjtu.edu.cn',
    idCard: '61010320040101123X',
    sfzh: '610103200401011234',
    className: '计试2401',
    operateIP: '117.33.53.58, 202.117.13.179',
    teacherNameList: '王教授|00123456|https://gr.xjtu.edu.cn/wang',
    // Safe public course fields (including a remark accidentally containing phone/email/token)
    teachingClassID: '20261-COMP2001-01',
    courseName: '数据结构与算法',
    teacherName: '王教授',
    campusName: '兴庆校区',
    teachingClassRemark: '助教邮箱 ta@xjtu.edu.cn，手机 13800138000，服务器 10.20.30.40，Bearer secretToken123456',
  };

  const cleaned = NX.diag.sanitizeObject(dirty);

  // Every single sensitive key MUST be completely absent from cleaned output
  for (const key of ['token', 'Cookie', 'Authorization', 'xh', 'studentId', 'studentCode', 'name', 'realName', 'studentName', 'mobile', 'phone', 'email', 'idCard', 'sfzh', 'className', 'operateIP', 'teacherNameList']) {
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, key), false, `Sensitive key "${key}" must be stripped`);
  }

  // Public course metadata keys are preserved
  assert.equal(cleaned.courseName, '数据结构与算法');
  assert.equal(cleaned.campusName, '兴庆校区');

  // Sensitive patterns embedded inside non-sensitive string fields are scrubbed
  assert.doesNotMatch(cleaned.teachingClassRemark, /ta@xjtu\.edu\.cn/);
  assert.doesNotMatch(cleaned.teachingClassRemark, /13800138000/);
  assert.doesNotMatch(cleaned.teachingClassRemark, /10\.20\.30\.40/);
  assert.doesNotMatch(cleaned.teachingClassRemark, /secretToken123456/);
  assert.match(cleaned.teachingClassRemark, /<REDACTED_EMAIL>/);
  assert.match(cleaned.teachingClassRemark, /<REDACTED_PHONE>/);
  assert.match(cleaned.teachingClassRemark, /<REDACTED_IP>/);

  // Full report with sessionStorage, WebVPN URL, API response, and error scrub
  const mockSS = {
    _d: {
      token: 'eyJhbGciOiJIUzI1NiJ9.payloadsecret.sig',
      studentInfo: JSON.stringify({
        code: '2234110001',
        name: '交小仙隐私',
        mobile: '13812345678',
        email: 'secret@stu.xjtu.edu.cn',
        campus: '1',
        electiveBatch: { code: '2026-2027-1-ROUND2', typeCode: '02', name: '正选' },
      }),
      currentBatch: JSON.stringify({ code: '2026-2027-1-ROUND2', typeCode: '02', canSelect: '1' }),
      currentCampus: JSON.stringify({ code: '1', name: '兴庆校区' }),
      teachingClassType: 'TJKC',
    },
    get length() { return Object.keys(this._d).length; },
    key(i) { return Object.keys(this._d)[i] || null; },
    getItem(k) { return k in this._d ? this._d[k] : null; },
  };

  NX.diag.clearDiagnostics();
  NX.diag.recordApiResponse('elective/testCourse.do#SYKC', {
    code: '1',
    totalCount: 1,
    dataList: [dirty],
  }, { category: 'SYKC', method: 'POST', status: 200 });
  NX.diag.recordError('test', new Error('Failed with JSESSIONID=SECRET999 and phone 13812345678'));

  const report = NX.diag.buildReport({ sessionStorage: mockSS });
  const serialized = JSON.stringify(report);

  // Verify ZERO raw sensitive values leak anywhere in the serialized diagnostic JSON!
  for (const secret of [
    'eyJhbGciOiJIUzI1NiJ9', 'payloadsecret', 'ABC123456789', 'TGT-99999-secret',
    'vpn_secret_xyz', 'sk-super-secret-bearer-token-999', '2234110001',
    '张隐私', '张真实姓名', '张同学', '交小仙隐私', '13812345678', '13987654321',
    'zhangsan@stu.xjtu.edu.cn', 'secret@stu.xjtu.edu.cn', '61010320040101123X',
    'SECRET999', 'secret-url-token', '77726476706e69737468656265737421e8fc4f8b223b2653770bc7b88b5c2d32',
  ]) {
    assert.equal(serialized.includes(secret), false, `Serialized report must NOT leak "${secret}"`);
  }

  // Verify diagnostic utility: WebVPN template, sessionStorage schema, and API_AUDIT field presence
  assert.equal(report.pageEnvironment.hasWebvpnPrefix, true);
  assert.match(report.pageEnvironment.pathTemplate, /\/https\/<WEBVPN_HEX_64>\//);
  assert.equal(report.sessionStorageSchema.token.present, true);
  assert.equal(report.sessionStorageSchema.studentInfo.schema.code, 'string');
  assert.equal(report.sessionStorageSchema.studentInfo.schema.name, 'string');
  assert.equal(report.sessionStorageSchema.currentBatch.safeEnums.typeCode, '02');
  assert.equal(report.sessionStorageSchema.currentCampus.safeEnums.campusLabel, '兴庆校区');
  assert.equal(report.endpoints['elective/testCourse.do#SYKC'].hasTcList, false);
  assert.equal(report.endpoints['elective/testCourse.do#SYKC'].auditFieldPresence.teachingClassRemark, true);
});

test('Passive MAIN-world native write observer captures XHR & fetch select/drop/changeVolunteer schemas with ZERO PII leakage and survives reload', async () => {
  const { compareDiagnosticReport, formatDiffReport } = require(path.join(ROOT, 'scripts/diff-diagnostic.cjs'));
  const localMem = {};
  const msgListeners = [];
  const win = {
    location: {
      protocol: 'https:',
      origin: 'https://xkfw.xjtu.edu.cn',
      hostname: 'xkfw.xjtu.edu.cn',
      href: 'https://xkfw.xjtu.edu.cn/xsxkapp/sys/xsxkapp/*default/index.do',
      pathname: '/xsxkapp/sys/xsxkapp/*default/index.do',
      search: '',
    },
    addEventListener(type, fn) {
      if (type === 'message') msgListeners.push(fn);
    },
    postMessage(data, targetOrigin) {
      const ev = { source: win, origin: win.location.origin, data };
      for (const fn of msgListeners.slice()) fn(ev);
    },
  };

  // Fake XHR recording exact native arguments to verify ZERO mutation
  const xhrRawLog = [];
  class FakeXHR {
    constructor() {
      this._headers = {};
      this._listeners = {};
      this.status = 200;
      this.responseType = '';
      this.responseText = JSON.stringify({ code: '1', msg: '选课成功！学生 2234110001 已提交第一志愿', data: { token: 'leak-resp-token', ok: true } });
    }
    open(method, url) { this._method = method; this._url = url; }
    setRequestHeader(k, v) { this._headers[k] = v; }
    addEventListener(ev, fn) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); }
    getResponseHeader(k) { return k.toLowerCase() === 'content-type' ? 'application/json;charset=UTF-8' : null; }
    send(body) {
      xhrRawLog.push({ method: this._method, url: this._url, headers: { ...this._headers }, body });
      for (const fn of (this._listeners.loadend || [])) fn();
    }
  }
  win.XMLHttpRequest = FakeXHR;

  // Fake fetch recording exact native arguments to verify ZERO mutation
  const fetchRawLog = [];
  win.fetch = async (url, init) => {
    fetchRawLog.push({ url, init });
    const bodyText = String(url).includes('deleteVolunteer')
      ? JSON.stringify({ code: '1', msg: '退选成功' })
      : JSON.stringify({ code: '1', msg: '志愿调整成功', data: { volunteerGrade: '2' } });
    return {
      status: 200,
      headers: { get: k => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
      clone() { return { text: async () => bodyText }; },
      text: async () => bodyText,
    };
  };

  const ctx = vm.createContext({
    window: win,
    location: win.location,
    localStorage: {
      getItem: k => (k in localMem ? localMem[k] : null),
      setItem: (k, v) => { localMem[k] = String(v); },
      removeItem: k => { delete localMem[k]; },
    },
    XMLHttpRequest: FakeXHR,
    fetch: win.fetch,
    URL,
    URLSearchParams,
    AbortController,
    console,
    setTimeout,
    clearTimeout,
  });

  // 1. Load MAIN-world observer BEFORE diagnostics bridge (mimics document_start -> document_idle)
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'adapters/xjtu/native-observer.js'), 'utf8'), ctx);

  // Trigger a native XHR select call BEFORE diagnostics loads (tests FLUSH_NATIVE_OBSERVATIONS replay!)
  const selectPayload = 'addParam=' + encodeURIComponent(JSON.stringify({
    data: {
      operationType: '1',
      studentCode: '2234110001',
      electiveBatchCode: '2026-2027-2-ROUND1',
      teachingClassId: '202620272COMP20082701',
      isMajor: '1',
      campus: '1',
      teachingClassType: 'TJKC',
      chooseVolunteer: '1',
    },
  }));
  const xhr1 = new win.XMLHttpRequest();
  xhr1.open('POST', '/xsxkapp/sys/xsxkapp/elective/volunteer.do');
  xhr1.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded; charset=UTF-8');
  xhr1.setRequestHeader('token', 'super-secret-header-token-xyz');
  xhr1.setRequestHeader('Cookie', 'JSESSIONID=SHOULD_NEVER_LEAK');
  xhr1.send(selectPayload);

  // Also trigger read-only endpoints that MUST be skipped by the write observer
  const xhrRead = new win.XMLHttpRequest();
  xhrRead.open('POST', '/xsxkapp/sys/xsxkapp/elective/recommendedCourse.do');
  xhrRead.send('querySetting={}');
  const xhrStu = new win.XMLHttpRequest();
  xhrStu.open('GET', '/xsxkapp/sys/xsxkapp/student/2234110001.do');
  xhrStu.send();

  // Verify ZERO mutation of native XHR call
  assert.equal(xhrRawLog[0].body, selectPayload);
  assert.equal(xhrRawLog[0].headers.token, 'super-secret-header-token-xyz');

  // 2. Now load config + diagnostics (enable READ_ONLY_MODE to test read-only diagnostic observer bridge)
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/config.js'), 'utf8'), ctx);
  ctx.NX.READ_ONLY_MODE = true;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/diagnostics.js'), 'utf8'), ctx);

  // 3. Trigger native fetch drop + unexpected changeVolunteer + xkxf.do AFTER bridge attaches
  const delParam = encodeURIComponent(JSON.stringify({
    data: {
      operationType: '2',
      studentCode: '2234110001',
      electiveBatchCode: '2026-2027-2-ROUND1',
      teachingClassId: '202620272COMP20082701',
      teachingClassType: 'TJKC',
    },
  }));
  await win.fetch('/xsxkapp/sys/xsxkapp/elective/deleteVolunteer.do?deleteParam=' + delParam + '&timestamp=1766890000123', {
    method: 'GET',
    headers: { token: 'secret-fetch-token-999' },
  });
  await win.fetch('/xsxkapp/sys/xsxkapp/elective/changeVolunteer.do', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer super-secret-jwt' },
    body: JSON.stringify({ studentCode: '2234110001', teachingClassId: '202620272COMP20082701', chooseVolunteer: '2' }),
  });
  await win.fetch('/xsxkapp/sys/xsxkapp/student/xkxf.do', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'batchCode=2026-2027-2-ROUND1&studentCode=2234110001',
  });
  await new Promise(r => setTimeout(r, 20));

  const report = ctx.NX.diag.buildReport();
  const obs = report.nativeWriteObservations;
  assert.equal(obs.length, 4, 'Should capture select, drop, changeVolunteer, and xkxf.do while skipping read-only endpoints');
  assert.deepEqual(Array.from(obs, x => x.actionGuess), ['select', 'drop', 'changeVolunteer', 'enterBatch']);

  // Verify exact structural capture for select (XHR urlencoded nested JSON string)
  const sel = obs[0];
  assert.equal(sel.method, 'POST');
  assert.equal(sel.pathTemplate, '/xsxkapp/sys/xsxkapp/elective/volunteer.do');
  assert.equal(sel.requestHeaders.hasTokenHeader, true);
  assert.equal(sel.body.kind, 'urlencoded');
  assert.equal(sel.body.schema.addParam._encoding, 'json-string');
  assert.equal(sel.body.schema.addParam.schema.data.studentCode, 'string');
  assert.equal(sel.body.schema.addParam.schema.data.chooseVolunteer, 'string');
  assert.equal(sel.body.sanitized.addParam.value.data.operationType, '1');
  assert.equal('studentCode' in sel.body.sanitized.addParam.value.data, false);
  assert.equal(sel.response.status, 200);
  assert.equal(sel.response.sanitized.code, '1');

  // Verify drop query nested JSON string
  const drp = obs[1];
  assert.equal(drp.method, 'GET');
  assert.equal(drp.query.schema.deleteParam._encoding, 'json-string');
  assert.equal(drp.query.schema.timestamp, 'string');
  assert.equal('studentCode' in drp.query.sanitized.deleteParam.value.data, false);

  // Verify ZERO secrets leak anywhere in report OR persisted localStorage
  const allSerialized = JSON.stringify(report) + ' ' + JSON.stringify(localMem);
  for (const secret of [
    '2234110001', 'super-secret-header-token-xyz', 'SHOULD_NEVER_LEAK',
    'secret-fetch-token-999', 'super-secret-jwt', 'leak-resp-token',
  ]) {
    assert.equal(allSerialized.includes(secret), false, `Must NOT leak "${secret}" in report or localStorage`);
  }

  // Verify diff-diagnostic.cjs formats Section [5] cleanly
  const diff = compareDiagnosticReport(report);
  assert.equal(diff.summary.nativeWriteCount, 4);
  const formatted = formatDiffReport(diff);
  assert.match(formatted, /原生写接口旁听摘要 \(4 条\)/);
  assert.match(formatted, /elective\/volunteer\.do/);
  assert.match(formatted, /elective\/deleteVolunteer\.do/);

  // Verify persistence across reload & clearNativeWrites()
  assert.ok(localMem.xjtu_courses_diag_native_writes_v1);
  ctx.NX.diag.clearNativeWrites();
  assert.equal(ctx.NX.diag.buildReport().nativeWriteObservations.length, 0);
  assert.equal(localMem.xjtu_courses_diag_native_writes_v1, undefined);
});
