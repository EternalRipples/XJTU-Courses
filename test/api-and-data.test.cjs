'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadNX() {
  const ctx = vm.createContext({
    window: {},
    console,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    AbortController,
  });
  for (const rel of [
    'src/config.js',
    'adapters/xjtu/constants.js',
    'adapters/xjtu/parser.js',
    'adapters/xjtu/client.js',
    'adapters/xjtu/index.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), ctx);
  }
  return ctx.NX;
}

test('XJTU adapter detectSiteEnv identifies xkfw.xjtu.edu.cn, webvpn.xjtu.edu.cn prefix, and rejects unrelated domains', () => {
  const NX = loadNX();
  const xk = NX.adapter.detectSiteEnv({ origin: 'https://xkfw.xjtu.edu.cn', hostname: 'xkfw.xjtu.edu.cn', pathname: '/xsxkapp/sys/xsxkapp/*default/index.do' });
  assert.equal(xk.ok, true);
  assert.equal(xk.isDirect, true);
  assert.equal(xk.base, 'https://xkfw.xjtu.edu.cn');

  const hex = '77726476706e69737468656265737421e8fc4f8b223b2653770bc7b88b5c2d32';
  const vpn = NX.adapter.detectSiteEnv({ origin: 'https://webvpn.xjtu.edu.cn', hostname: 'webvpn.xjtu.edu.cn', pathname: `/https/${hex}/xsxkapp/sys/xsxkapp/*default/index.do` });
  assert.equal(vpn.ok, true);
  assert.equal(vpn.isWebvpn, true);
  assert.equal(vpn.base, `https://webvpn.xjtu.edu.cn/https/${hex}`);

  const other = NX.adapter.detectSiteEnv({ origin: 'https://example.com', hostname: 'example.com', pathname: '/' });
  assert.equal(other.ok, false);
});

test('XJTU adapter isPreselectBatch distinguishes Round 1 pre-selection from Round 2/3 real-time selection', () => {
  const NX = loadNX();
  assert.equal(NX.adapter.isPreselectBatch('01', '2026-2027学年第一学期'), true);
  assert.equal(NX.adapter.isPreselectBatch('02', '2026-2027学年正选'), false);
  assert.equal(NX.adapter.isPreselectBatch('03', '补退选'), false);
  assert.equal(NX.adapter.isPreselectBatch('', '第一轮预选'), true);
  assert.equal(NX.adapter.isPreselectBatch('', '第二轮正选'), false);
});

test('XJTU adapter parseCatalogResponse normalizes nested tcList and flat XGXK into StandardCourse', () => {
  const NX = loadNX();

  const ty = NX.adapter.parseCatalogResponse({
    totalCount: 1,
    dataList: [{
      courseNumber: 'PE1003',
      courseName: '体育(3)',
      credit: '1',
      typeName: '体育专项',
      tcList: [{
        teachingClassID: 'TC-PE-1',
        teacherName: '马超',
        sportName: '羽毛球',
        campus: '1',
        teachingPlace: '1-16周 星期三 7-8节 文体中心',
        classCapacity: '32',
        numberOfSelected: '28',
        numberOfFirstVolunteer: '40',
      }],
    }],
  }, 'TYKC');
  assert.equal(ty.length, 1);
  assert.equal(ty[0].id, 'TC-PE-1');
  assert.equal(ty[0].courseCode, 'PE1003');
  assert.equal(ty[0].name, '体育(3)-羽毛球');
  assert.equal(ty[0].enrolled, 28);
  assert.equal(ty[0].remaining, 4);
  assert.equal(ty[0].location, '文体中心');
  assert.equal(ty[0].volunteers[0], 40);

  const gen = NX.adapter.parseCatalogResponse({
    totalCount: 1,
    dataList: [{
      teachingClassID: 'TC-GEN-1',
      courseNumber: 'GENE1021',
      courseName: '西迁精神与交大校史',
      teacherName: '杨澜',
      credit: '2',
      campus: '1',
      publicCourseTypeName: '基础通识核心课',
      classCapacity: '100',
      numberOfSelected: '100',
      isFull: '1',
      teachingTimeList: [{ weekName: '1-16周', dayOfWeek: '4', beginSection: '9', endSection: '10', teachingPlace: '宪梓堂102' }],
    }],
  }, 'XGXK');
  assert.equal(gen.length, 1);
  assert.equal(gen[0].categoryLabel, '基础通识核心课');
  assert.equal(gen[0].available, false);
  assert.equal(gen[0].remaining, 0);
  assert.match(gen[0].timeText, /星期四 9-10节/);
  assert.equal(gen[0].location, '宪梓堂102');
});
