#!/usr/bin/env node
'use strict';
/**
 * Zero-dependency cross-platform packager for XJTU Courses.
 * Builds both Chrome/Edge (.zip) and Firefox (.xpi) archives in dist/.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const version = manifest.version || '1.0.0';
const configSrc = fs.readFileSync(path.join(ROOT, 'src/config.js'), 'utf8');
const isReadOnlyBuild = /NX\.READ_ONLY_MODE\s*=\s*true\b/.test(configSrc);
const isBetaDiagBuild = !isReadOnlyBuild && /NX\.DIAG_EXPORT_ENABLED\s*=\s*true\b/.test(configSrc);
const suffix = isReadOnlyBuild ? '-alpha-readonly' : (isBetaDiagBuild ? '-beta' : '');

const INCLUDE_FILES = [
  'manifest.json',
  'background.js',
  'content.css',
  'content.js',
  'options.html',
  'options.js',
  'popup.html',
  'popup.js',
  'LICENSE',
  'PRIVACY.md',
  'THIRD_PARTY_NOTICES.md',
  'README.md',
];
const INCLUDE_DIRS = ['adapters', 'src', 'icons'];

function collectFiles(target = 'chrome') {
  const out = [];
  for (const f of INCLUDE_FILES) {
    const abs = path.join(ROOT, f);
    if (!fs.existsSync(abs)) continue;
    if (f === 'manifest.json') {
      const m = JSON.parse(fs.readFileSync(abs, 'utf8'));
      // 正式版打包（READ_ONLY_MODE = false）自动剥离联调专用的 MAIN-world 原生写接口旁听器
      if (!isReadOnlyBuild && Array.isArray(m.content_scripts)) {
        m.content_scripts = m.content_scripts.filter(cs => cs.world !== 'MAIN' && !(cs.js || []).some(j => j.includes('native-observer.js')));
      }
      // Chrome / Edge 商店包剥离 Firefox 专有 browser_specific_settings (gecko)，仅在 Firefox .xpi 保留；
      // Firefox MV3 同步将 background.service_worker 适配为 background.scripts 确保 128+ 稳定运行
      if (target === 'firefox') {
        if (m.background?.service_worker) {
          m.background = { scripts: [m.background.service_worker] };
        }
      } else {
        delete m.browser_specific_settings;
      }
      out.push({ rel: 'manifest.json', buf: Buffer.from(JSON.stringify(m, null, 2) + '\n', 'utf8') });
      continue;
    }
    out.push({ rel: f.replace(/\\/g, '/'), abs });
  }
  for (const d of INCLUDE_DIRS) {
    const dirAbs = path.join(ROOT, d);
    if (!fs.existsSync(dirAbs)) continue;
    const walk = cur => {
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        const full = path.join(cur, entry.name);
        if (entry.isDirectory()) walk(full);
        else {
          const rel = path.relative(ROOT, full).replace(/\\/g, '/');
          if (!isReadOnlyBuild && rel.endsWith('native-observer.js')) continue;
          out.push({ rel, abs: full });
        }
      }
    };
    walk(dirAbs);
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

// Standard CRC32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const { rel, abs, buf } of entries) {
    const nameBuf = Buffer.from(rel, 'utf8');
    const raw = buf || fs.readFileSync(abs);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);        // version needed
    local.writeUInt16LE(0x0800, 6);    // UTF-8 filename flag
    local.writeUInt16LE(8, 8);         // deflate
    local.writeUInt16LE(0, 10);        // mod time
    local.writeUInt16LE(0x5421, 12);   // mod date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    locals.push(local, compressed);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);      // version made by
    central.writeUInt16LE(20, 6);      // version needed
    central.writeUInt16LE(0x0800, 8);  // UTF-8
    central.writeUInt16LE(8, 10);      // deflate
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x5421, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    centrals.push(central);
    offset += local.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralBuf, eocd]);
}

function main() {
  fs.mkdirSync(DIST, { recursive: true });
  const chromeFiles = collectFiles('chrome');
  const firefoxFiles = collectFiles('firefox');
  const chromeZipData = buildZip(chromeFiles);
  const firefoxZipData = buildZip(firefoxFiles);
  const chromeOut = path.join(DIST, `xjtu-courses-v${version}${suffix}-chrome.zip`);
  const firefoxOut = path.join(DIST, `xjtu-courses-v${version}${suffix}-firefox.xpi`);
  fs.writeFileSync(chromeOut, chromeZipData);
  fs.writeFileSync(firefoxOut, firefoxZipData);
  console.log(`Packed ${chromeFiles.length} files (readOnly=${isReadOnlyBuild}):`);
  console.log(`  - ${path.relative(ROOT, chromeOut)} (${chromeZipData.length} bytes, gecko stripped)`);
  console.log(`  - ${path.relative(ROOT, firefoxOut)} (${firefoxZipData.length} bytes, gecko kept)`);
}

if (require.main === module) main();
module.exports = { collectFiles, buildZip, isReadOnlyBuild, suffix };
