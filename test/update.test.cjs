'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadNX() {
  const ctx = vm.createContext({ window: {}, console, setTimeout, clearTimeout, setInterval });
  for (const name of ['config', 'update']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', name + '.js'), 'utf8'), ctx);
  }
  return ctx.NX;
}

test('cmpVer orders semver and date-tagged releases properly', () => {
  const NX = loadNX();
  assert.equal(NX.cmpVer('1.0.1', '1.0.0'), 1);
  assert.equal(NX.cmpVer('1.0.0', '1.0.0'), 0);
  assert.equal(NX.cmpVer('0.9.9', '1.0.0'), -1);
  assert.equal(NX.cmpVer('1.0.0+20261228', '1.0.0+20261227'), 1);
});

test('releaseNotice extracts only leading IMPORTANT block text safely', () => {
  const NX = loadNX();
  const body = '> [!IMPORTANT]\n> 请先备份草稿。\n> 修复了选课刷新问题。\n\n## Changelog\n- foo';
  assert.equal(NX.releaseNotice(body), '请先备份草稿。 修复了选课刷新问题。');
  assert.equal(NX.releaseNotice('## Normal release\nNo notice here.'), '');
});
