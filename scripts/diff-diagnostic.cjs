#!/usr/bin/env node
'use strict';
/**
 * XJTU Courses — 真机脱敏诊断 JSON 自动比对脚本
 *
 * 用法：
 *   node scripts/diff-diagnostic.cjs <sanitized-report.json> [--json] [--strict]
 *
 * 功能：
 *   将西交本校同学通过「一键导出脱敏诊断 JSON」导出的报告，自动与
 *   adapters/xjtu/parser.js 与 adapters/xjtu/client.js 的期望字段结构逐项比对，
 *   输出：匹配项 / 缺失字段（必填与可选）/ 新增未知字段 / 类型或结构不符项 / 实样解析试跑结果。
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

// ─── 与 adapters/xjtu/parser.js & client.js 对齐的期望字段契约 ───
const CATALOG_FIELD_GROUPS = [
  { id: 'teachingClassId', label: '教学班主键', keys: ['teachingClassID', 'teachingClassId', 'jxbid', 'id'], required: true, types: ['string', 'number'] },
  { id: 'courseCode', label: '课程号', keys: ['courseNumber', 'kch', 'courseNum', 'courseCode'], required: true, types: ['string', 'number'] },
  { id: 'courseName', label: '课程名称', keys: ['courseName', 'kcm', 'name'], required: true, types: ['string'] },
  { id: 'teacherName', label: '授课教师', keys: ['teacherName', 'teacher', 'skjs'], required: true, types: ['string'] },
  { id: 'credit', label: '学分', keys: ['credit', 'credits', 'xf'], required: true, types: ['string', 'number'] },
  { id: 'capacity', label: '课容量', keys: ['classCapacity', 'capacity'], required: true, types: ['string', 'number'] },
  { id: 'enrolled', label: '已选人数', keys: ['numberOfSelected', 'enrolled', 'selectedCount'], required: true, types: ['string', 'number'] },
  { id: 'campus', label: '校区代码/名称', keys: ['campus', 'campusId', 'campusName'], required: false, types: ['string', 'number'] },
  { id: 'schedule', label: '上课时间地点', keys: ['teachingPlace', 'teachingTimeList', 'classTime', 'timeText'], required: true, types: ['string', 'array'] },
  { id: 'department', label: '开课学院', keys: ['departmentName', 'department', 'kkdw', 'unitName'], required: false, types: ['string'] },
  { id: 'hours', label: '学时', keys: ['hours', 'xs'], required: false, types: ['string', 'number'] },
  { id: 'isFull', label: '满员标志', keys: ['isFull'], required: false, types: ['string', 'number', 'boolean'] },
  { id: 'isChosen', label: '已选标志', keys: ['isChoose', 'isChosen', 'selected'], required: false, types: ['string', 'number', 'boolean'] },
  { id: 'courseNature', label: '课程性质', keys: ['courseNatureName', 'courseNature'], required: false, types: ['string'] },
  { id: 'categoryLabel', label: '课程分类名', keys: ['publicCourseTypeName', 'courseTypeName', 'typeName', 'categoryLabel'], required: false, types: ['string'] },
  { id: 'remark', label: '选课说明/备注', keys: ['extInfo', 'showContents', 'teachingClassRemark', 'remark', 'courseRemark', 'conflictDesc'], required: false, types: ['string'] },
  { id: 'capacitySuffix', label: '容量后缀参数', keys: ['capacitySuffix'], required: false, types: ['string', 'number'] },
  { id: 'vol1', label: '第一志愿人数', keys: ['numberOfFirstVolunteer', 'firstVolunteer', 'zy1'], required: false, types: ['string', 'number'] },
  { id: 'vol2to5', label: '第2-5志愿人数', keys: ['numberOfSecondVolunteer', 'numberOfThirdVolunteer', 'numberOfFourthVolunteer', 'numberOfFifthVolunteer', 'volunteerCountList'], required: false, types: ['string', 'number', 'array'] },
];

const EXTRA_KNOWN_KEYS = new Set([
  'code', 'msg', 'data', 'dataList', 'totalCount', 'tcList', 'courseType', 'publicCourseType',
  'teachingClassType', 'classType', 'sportName', 'chooseVolunteer', 'volunteerGrade',
  'isConflict', 'conflictDesc', 'type', 'typeCode', 'canSelect', 'beginTime', 'endTime',
  'electiveBatchList', 'dictionaryList', 'XQ', 'grade', 'name', 'weekName', 'weeks',
  'dayOfWeek', 'beginSection', 'endSection', 'classroom', 'volunteers', 'list', 'rows', 'datas',
  'publicCourseTypeName', 'numberOfSecondVolunteer', 'numberOfThirdVolunteer', 'numberOfFourthVolunteer', 'numberOfFifthVolunteer',
  'secondVolunteer', 'thirdVolunteer', 'fourthVolunteer', 'fifthVolunteer', 'zy2', 'zy3', 'zy4', 'zy5',
]);

const EXPECTED_ENDPOINTS = {
  'student/{studentCode}.do': {
    kind: 'batches',
    expectHasTcList: false,
    groups: [
      { id: 'electiveBatchList', label: '选课轮次列表', keys: ['electiveBatchList'], required: true, types: ['array'] },
    ],
  },
  'publicinfo/dictionary.do': {
    kind: 'dictionary',
    expectHasTcList: false,
    groups: [
      { id: 'dictionaryList', label: '字典表容器', keys: ['dictionaryList'], required: true, types: ['object'] },
    ],
  },
  'publicinfo/volunteer.do': {
    kind: 'volunteerSlots',
    expectHasTcList: false,
    groups: [
      { id: 'grade', label: '志愿档位编号', keys: ['grade'], required: true, types: ['string', 'number'] },
      { id: 'name', label: '志愿档位名称', keys: ['name'], required: false, types: ['string'] },
    ],
  },
  'elective/courseResult.do': {
    kind: 'selected',
    expectHasTcList: false,
    groups: [
      ...CATALOG_FIELD_GROUPS.filter(g => ['teachingClassId', 'courseCode', 'courseName', 'teacherName', 'credit', 'campus', 'schedule'].includes(g.id)),
      { id: 'volunteerRank', label: '已选志愿等级', keys: ['chooseVolunteer', 'volunteerGrade', 'selectedRank'], required: false, types: ['string', 'number'] },
      { id: 'teachingClassType', label: '已选课程类别', keys: ['teachingClassType', 'courseType', 'classType'], required: false, types: ['string'] },
    ],
  },
  'elective/recommendedCourse.do#TJKC': { kind: 'catalog', category: 'TJKC', expectHasTcList: true, groups: CATALOG_FIELD_GROUPS },
  'elective/programCourse.do#FANKC':    { kind: 'catalog', category: 'FANKC', expectHasTcList: true, groups: CATALOG_FIELD_GROUPS },
  'elective/programCourse.do#FAWKC':    { kind: 'catalog', category: 'FAWKC', expectHasTcList: true, groups: CATALOG_FIELD_GROUPS },
  'elective/programCourse.do#TYKC': {
    kind: 'catalog',
    category: 'TYKC',
    expectHasTcList: true,
    groups: [
      ...CATALOG_FIELD_GROUPS,
      { id: 'sportName', label: '体育专项名', keys: ['sportName'], required: false, types: ['string'] },
    ],
  },
  'elective/publicCourse.do#XGXK': {
    kind: 'catalog',
    category: 'XGXK',
    expectHasTcList: false,
    groups: [
      ...CATALOG_FIELD_GROUPS.map(g => g.id === 'schedule'
        ? { ...g, keys: ['teachingTimeList', 'teachingPlace', 'classTime'], types: ['array', 'string'] }
        : g),
      { id: 'publicCourseType', label: '通识子类别码', keys: ['publicCourseType'], required: false, types: ['string'] },
    ],
  },
  'elective/testCourse.do#SYKC': { kind: 'catalog', category: 'SYKC', expectHasTcList: true, groups: CATALOG_FIELD_GROUPS },
  'elective/teachingclass/capacity.do': {
    kind: 'capacity',
    expectHasTcList: false,
    groups: [
      { id: 'capacity', label: '课容量', keys: ['classCapacity'], required: true, types: ['string', 'number'] },
      { id: 'enrolled', label: '已选人数', keys: ['numberOfSelected'], required: true, types: ['string', 'number'] },
      { id: 'vol1', label: '第一志愿人数', keys: ['numberOfFirstVolunteer'], required: false, types: ['string', 'number'] },
      { id: 'vol2to5', label: '第2-5志愿人数', keys: ['numberOfSecondVolunteer', 'numberOfThirdVolunteer', 'numberOfFourthVolunteer', 'numberOfFifthVolunteer', 'volunteerCountList'], required: false, types: ['string', 'number', 'array'] },
    ],
  },
};

const EXPECTED_SESSION_KEYS = {
  studentInfo: [
    { id: 'code', label: '学号键', keys: ['code', 'studentCode', 'xh'], required: true, types: ['string', 'number'] },
    { id: 'name', label: '姓名键', keys: ['name', 'studentName'], required: false, types: ['string'] },
    { id: 'campus', label: '默认校区键', keys: ['campus'], required: false, types: ['string', 'number'] },
    { id: 'grade', label: '年级键', keys: ['grade', 'nj'], required: false, types: ['string', 'number'] },
    { id: 'electiveBatch', label: '默认轮次对象', keys: ['electiveBatch'], required: false, types: ['object'] },
  ],
  currentBatch: [
    { id: 'code', label: '轮次代码', keys: ['code'], required: true, types: ['string', 'number'] },
    { id: 'name', label: '轮次名称', keys: ['name'], required: false, types: ['string'] },
    { id: 'typeCode', label: '轮次类型码(01预选/02正选)', keys: ['typeCode'], required: false, types: ['string', 'number'] },
  ],
  currentCampus: [
    { id: 'code', label: '校区代码', keys: ['code'], required: true, types: ['string', 'number'] },
    { id: 'name', label: '校区名称', keys: ['name'], required: false, types: ['string'] },
  ],
};

function valueType(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

function collectSampleFieldTypes(samples) {
  const typeMap = new Map(); // key -> Set<type>
  const visit = obj => {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      for (const el of obj) visit(el);
      return;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (!typeMap.has(k)) typeMap.set(k, new Set());
      typeMap.get(k).add(valueType(v));
      if (k === 'tcList' && Array.isArray(v)) {
        for (const tc of v) visit(tc);
      }
    }
  };
  for (const s of samples || []) visit(s);
  return typeMap;
}

function loadAdapterParser() {
  const ctx = vm.createContext({ window: {}, console, URL, URLSearchParams, AbortController });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/config.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'adapters/xjtu/constants.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'adapters/xjtu/parser.js'), 'utf8'), ctx);
  return ctx.NX;
}

function compareSessionStorage(ssSchema) {
  const res = {
    available: Boolean(ssSchema?.available),
    tokenPresent: Boolean(ssSchema?.token?.present),
    matched: [],
    missingRequired: [],
    missingOptional: [],
    unknownKeys: [],
    typeMismatches: [],
  };
  if (!ssSchema || !ssSchema.available) {
    res.missingRequired.push('sessionStorage 不可用或为空');
    return res;
  }
  if (!ssSchema.token?.present) {
    res.missingRequired.push('sessionStorage.token 缺失（鉴权头依赖此键）');
  } else {
    res.matched.push('token (' + (ssSchema.token.type || 'string') + ')');
  }

  for (const [bucket, groups] of Object.entries(EXPECTED_SESSION_KEYS)) {
    const info = ssSchema[bucket];
    if (!info?.present || !info.schema || typeof info.schema !== 'object') {
      if (bucket === 'studentInfo') res.missingRequired.push(`sessionStorage.${bucket} 未检测到`);
      else res.missingOptional.push(`sessionStorage.${bucket} 未检测到`);
      continue;
    }
    const schemaObj = info.schema;
    const knownInBucket = new Set();
    for (const g of groups) {
      g.keys.forEach(k => knownInBucket.add(k));
      const hitKey = g.keys.find(k => Object.prototype.hasOwnProperty.call(schemaObj, k));
      if (!hitKey) {
        const desc = `${bucket}.${g.keys.join('|')} (${g.label})`;
        if (g.required) res.missingRequired.push(desc);
        else res.missingOptional.push(desc);
      } else {
        const observedType = typeof schemaObj[hitKey] === 'object'
          ? (Array.isArray(schemaObj[hitKey]) ? 'array' : 'object')
          : String(schemaObj[hitKey]);
        if (g.types && !g.types.includes(observedType) && observedType !== 'null') {
          res.typeMismatches.push({
            field: `${bucket}.${hitKey}`,
            expected: g.types.join('|'),
            observed: observedType,
            note: g.label + ' 类型与 parser.js 预期不一致',
          });
        } else {
          res.matched.push(`${bucket}.${hitKey} (${observedType})`);
        }
      }
    }
    for (const k of Object.keys(schemaObj)) {
      if (!knownInBucket.has(k)) res.unknownKeys.push(`${bucket}.${k}`);
    }
  }
  return res;
}

function compareEndpoint(epKey, entry, NX) {
  const spec = EXPECTED_ENDPOINTS[epKey] || null;
  const observedKeys = new Set([
    ...(entry.courseItemKeys || []),
    ...(entry.tcItemKeys || []),
  ]);
  const allObserved = new Set([
    ...(entry.topLevelKeys || []),
    ...observedKeys,
  ]);
  const sampleTypes = collectSampleFieldTypes(entry.samples || []);

  const out = {
    endpoint: epKey,
    knownSpec: Boolean(spec),
    kind: spec?.kind || 'unknown',
    itemCount: entry.itemCount ?? 0,
    hasTcList: Boolean(entry.hasTcList),
    expectedHasTcList: spec ? Boolean(spec.expectHasTcList) : null,
    matched: [],
    missingRequired: [],
    missingOptional: [],
    unknownFields: [],
    typeMismatches: [],
    parserDryRun: null,
  };

  if (spec) {
    // 1. tcList nesting check
    if (spec.kind === 'catalog' && entry.itemCount > 0 && Boolean(entry.hasTcList) !== Boolean(spec.expectHasTcList)) {
      out.typeMismatches.push({
        field: 'tcList',
        expected: spec.expectHasTcList ? 'nested (hasTcList=true)' : 'flat (hasTcList=false)',
        observed: entry.hasTcList ? 'nested (hasTcList=true)' : 'flat (hasTcList=false)',
        note: `请在 adapters/xjtu/constants.js 中核对 ${spec.category} 的 hasTcList 标记（parser.js 已兼容平铺与嵌套）`,
      });
    }

    // 2. Group-by-group field & type comparison
    const knownKeys = new Set(EXTRA_KNOWN_KEYS);
    for (const g of spec.groups) {
      g.keys.forEach(k => knownKeys.add(k));
      const matchedKeys = g.keys.filter(k => observedKeys.has(k) || (spec.kind === 'batches' && allObserved.has(k)) || (spec.kind === 'dictionary' && allObserved.has(k)));
      if (!matchedKeys.length) {
        if (entry.itemCount === 0 && spec.kind !== 'capacity') {
          out.missingOptional.push(`${g.keys[0]} (${g.label}，当前样本为空列表无法判定)`);
        } else if (g.required) {
          out.missingRequired.push(`${g.keys.join(' | ')} (${g.label})`);
        } else {
          out.missingOptional.push(`${g.keys[0]} (${g.label})`);
        }
      } else {
        const hit = matchedKeys[0];
        const obsTypes = sampleTypes.has(hit) ? Array.from(sampleTypes.get(hit)).filter(t => t !== 'null' && t !== 'undefined') : [];
        const badTypes = obsTypes.filter(t => g.types && !g.types.includes(t));
        if (badTypes.length) {
          out.typeMismatches.push({
            field: hit,
            expected: g.types.join('|'),
            observed: obsTypes.join('|'),
            note: g.label + ' 样本值类型与 parser.js 预期不符',
          });
        } else {
          out.matched.push(`${hit}` + (obsTypes.length ? ` (${obsTypes.join('|')})` : ''));
        }
      }
    }

    // 3. Unknown / newly discovered fields
    for (const k of observedKeys) {
      if (!knownKeys.has(k)) out.unknownFields.push(k);
    }
    out.unknownFields.sort();

    // 4. Dry-run actual adapters/xjtu/parser.js on captured samples
    if (NX && Array.isArray(entry.samples) && entry.samples.length > 0) {
      if (spec.kind === 'catalog') {
        try {
          const parsed = NX._xjtu.parseCatalogResponse({ dataList: entry.samples }, spec.category);
          const withSched = parsed.filter(c => NX._xjtu.parseSchedule(c, 'winter').length > 0).length;
          out.parserDryRun = {
            ok: parsed.length > 0,
            inputSamples: entry.samples.length,
            parsedCourses: parsed.length,
            parsedWithSchedule: withSched,
            sampleIds: parsed.slice(0, 3).map(c => c.id),
          };
          if (parsed.length === 0) {
            out.typeMismatches.push({
              field: 'parserDryRun',
              expected: '>= 1 StandardCourse',
              observed: '0 StandardCourse',
              note: `adapters/xjtu/parser.js 未能从 ${epKey} 的样本中解析出有效教学班`,
            });
          }
        } catch (err) {
          out.parserDryRun = { ok: false, error: err.message };
        }
      } else if (spec.kind === 'selected') {
        try {
          const parsed = entry.samples.map(s => NX._xjtu.normalizeCourse(s, s.teachingClassType || s.courseType || 'TJKC', null)).filter(c => c.id);
          out.parserDryRun = {
            ok: parsed.length > 0,
            inputSamples: entry.samples.length,
            parsedCourses: parsed.length,
            withRank: parsed.filter(c => c.selectedRank != null).length,
          };
        } catch (err) {
          out.parserDryRun = { ok: false, error: err.message };
        }
      }
    }
  } else {
    out.unknownFields = Array.from(observedKeys).sort();
  }

  return out;
}

function compareDiagnosticReport(report) {
  if (!report || typeof report !== 'object') {
    throw new Error('诊断报告不是有效的 JSON 对象');
  }
  const NX = loadAdapterParser();
  const env = report.pageEnvironment || {};
  const webvpnCheck = {
    hostname: env.hostname || '',
    pathTemplate: env.pathTemplate || '',
    hasWebvpnPrefix: Boolean(env.hasWebvpnPrefix),
    prefixCompatible: !env.hasWebvpnPrefix || /^\/https?\/<WEBVPN_HEX_\d+>/.test(String(env.pathTemplate || '')),
  };

  const sessionDiff = compareSessionStorage(report.sessionStorageSchema);
  const endpointsObj = report.endpoints && typeof report.endpoints === 'object' ? report.endpoints : {};
  const endpointDiffs = Object.entries(endpointsObj).map(([k, v]) => compareEndpoint(k, v, NX));

  const missingEndpoints = Object.keys(EXPECTED_ENDPOINTS).filter(k => !Object.prototype.hasOwnProperty.call(endpointsObj, k));

  const nativeWrites = Array.isArray(report.nativeWriteObservations) ? report.nativeWriteObservations : [];
  const writeProbes = Array.isArray(report.writeProbes) ? report.writeProbes : [];

  const summary = {
    capturedEndpoints: endpointDiffs.length,
    unvisitedEndpoints: missingEndpoints.length,
    nativeWriteCount: nativeWrites.length,
    writeProbeCount: writeProbes.length,
    totalMatched: sessionDiff.matched.length + endpointDiffs.reduce((s, e) => s + e.matched.length, 0),
    totalMissingRequired: sessionDiff.missingRequired.length + endpointDiffs.reduce((s, e) => s + e.missingRequired.length, 0),
    totalMissingOptional: sessionDiff.missingOptional.length + endpointDiffs.reduce((s, e) => s + e.missingOptional.length, 0),
    totalUnknownFields: sessionDiff.unknownKeys.length + endpointDiffs.reduce((s, e) => s + e.unknownFields.length, 0),
    totalTypeMismatches: sessionDiff.typeMismatches.length + endpointDiffs.reduce((s, e) => s + e.typeMismatches.length, 0),
    capturedErrors: Array.isArray(report.errors) ? report.errors.length : 0,
  };

  return {
    meta: report.meta || {},
    webvpnCheck,
    sessionDiff,
    endpointDiffs,
    missingEndpoints,
    nativeWrites,
    writeProbes,
    errors: Array.isArray(report.errors) ? report.errors : [],
    summary,
  };
}

function formatDiffReport(diff) {
  const lines = [];
  lines.push('═══════════════════════════════════════════════════════════════════');
  lines.push(' XJTU Courses 真机脱敏诊断 JSON 自动比对报告 (vs adapters/xjtu/parser.js)');
  lines.push('═══════════════════════════════════════════════════════════════════');
  lines.push(`报告版本: ${diff.meta.version || 'unknown'} | 生成时间: ${diff.meta.generatedAt || 'unknown'}`);
  lines.push(`页面环境: ${diff.webvpnCheck.hostname || '(未记录)'}${diff.webvpnCheck.pathTemplate || ''}`);
  if (diff.webvpnCheck.hasWebvpnPrefix) {
    lines.push(`WebVPN 前缀兼容: ${diff.webvpnCheck.prefixCompatible ? '✅ 匹配现有 /http(s)/<hex>/ 规则' : '⚠️ 不匹配，需更新 WEBVPN_PREFIX_RE'}`);
  }
  lines.push('');

  // SessionStorage
  lines.push('── [1] sessionStorage 结构比对 ────────────────────────────────────');
  lines.push(`  ✅ 匹配项 (${diff.sessionDiff.matched.length}): ${diff.sessionDiff.matched.join(', ') || '无'}`);
  if (diff.sessionDiff.missingRequired.length) {
    lines.push(`  ❌ 缺失必填字段 (${diff.sessionDiff.missingRequired.length}): ${diff.sessionDiff.missingRequired.join('; ')}`);
  }
  if (diff.sessionDiff.missingOptional.length) {
    lines.push(`  ⚪ 未出现可选字段 (${diff.sessionDiff.missingOptional.length}): ${diff.sessionDiff.missingOptional.join('; ')}`);
  }
  if (diff.sessionDiff.unknownKeys.length) {
    lines.push(`  🆕 新增未知字段 (${diff.sessionDiff.unknownKeys.length}): ${diff.sessionDiff.unknownKeys.join(', ')}`);
  }
  if (diff.sessionDiff.typeMismatches.length) {
    lines.push(`  ⚠️ 类型不符项 (${diff.sessionDiff.typeMismatches.length}):`);
    for (const tm of diff.sessionDiff.typeMismatches) {
      lines.push(`     - ${tm.field}: 期望 ${tm.expected}，实测 ${tm.observed}（${tm.note}）`);
    }
  }
  lines.push('');

  // Endpoints
  lines.push('── [2] 各核心只读接口字段逐项比对 ─────────────────────────────────');
  for (const ep of diff.endpointDiffs) {
    const tcNote = ep.expectedHasTcList !== null ? ` | hasTcList=${ep.hasTcList} (期望 ${ep.expectedHasTcList})` : '';
    lines.push(`\n▶ ${ep.endpoint}  [样本数=${ep.itemCount}${tcNote}]`);
    lines.push(`  ✅ 匹配项 (${ep.matched.length}): ${ep.matched.join(', ') || '无'}`);
    if (ep.missingRequired.length) {
      lines.push(`  ❌ 缺失必填字段 (${ep.missingRequired.length}): ${ep.missingRequired.join('; ')}`);
    }
    if (ep.missingOptional.length) {
      lines.push(`  ⚪ 未出现可选字段 (${ep.missingOptional.length}): ${ep.missingOptional.join(', ')}`);
    }
    if (ep.unknownFields.length) {
      lines.push(`  🆕 新增未知字段 (${ep.unknownFields.length}): ${ep.unknownFields.join(', ')}`);
    }
    if (ep.typeMismatches.length) {
      lines.push(`  ⚠️ 类型/结构不符项 (${ep.typeMismatches.length}):`);
      for (const tm of ep.typeMismatches) {
        lines.push(`     - ${tm.field}: 期望 ${tm.expected}，实测 ${tm.observed}（${tm.note}）`);
      }
    }
    if (ep.parserDryRun) {
      const dr = ep.parserDryRun;
      lines.push(dr.ok
        ? `  🧪 parser.js 试跑: ✅ 解析出 ${dr.parsedCourses} 个标准教学班（含有效课表时段 ${dr.parsedWithSchedule ?? '-'} 个）`
        : `  🧪 parser.js 试跑: ❌ 解析失败（${dr.error || '产出 0 条有效教学班'}）`);
    }
  }

  if (diff.missingEndpoints.length) {
    lines.push('');
    lines.push(`── [3] 本次报告未采集到的接口 (${diff.missingEndpoints.length}) ────────────────────────`);
    for (const m of diff.missingEndpoints) lines.push(`  - ${m}`);
  }

  if (diff.errors.length) {
    lines.push('');
    lines.push(`── [4] 前端/接口异常摘要 (${diff.errors.length}) ──────────────────────────────`);
    for (const e of diff.errors.slice(0, 10)) {
      lines.push(`  - [${e.source}] (${e.code || e.status || 'ERR'}) ${e.message}`);
    }
  }

  if (diff.nativeWrites && diff.nativeWrites.length) {
    lines.push('');
    lines.push(`── [5] 原生写接口旁听摘要 (${diff.nativeWrites.length} 条) ──────────────────────────────`);
    for (const w of diff.nativeWrites) {
      const ct = w.requestHeaders?.contentType || '(none)';
      const tokFlag = w.requestHeaders?.hasTokenHeader ? 'token-header=yes' : 'token-header=no';
      lines.push(`\n▶ [${w.actionGuess || 'other'}] ${w.method} ${w.pathTemplate}  (${w.transport} | ${tokFlag} | CT: ${ct})`);
      if (w.query && w.query.keys?.length) {
        lines.push(`  Query 键 (${w.query.keys.length}): ${w.query.keys.join(', ')}`);
        lines.push(`  Query Schema: ${JSON.stringify(w.query.schema)}`);
      }
      if (w.body && (w.body.keys?.length || w.body.schema)) {
        lines.push(`  Body (${w.body.kind || 'raw'}) Schema: ${JSON.stringify(w.body.schema)}`);
      }
      if (w.response) {
        lines.push(`  Response HTTP ${w.response.status}: ${JSON.stringify(w.response.sanitized ?? w.response.schema)}`);
      }
    }
  }

  if (diff.writeProbes && diff.writeProbes.length) {
    lines.push('');
    lines.push(`── [6] 工作台选/退课与志愿口径探测 (${diff.writeProbes.length} 条) ────────────────────────`);
    for (const p of diff.writeProbes) {
      const slots = p.allowedSlotGrades ? ` | 可选档=[${p.allowedSlotGrades.join(',')}]` : '';
      const deltaStr = p.delta != null ? ` | 已报人数 ${p.beforeCount}->${p.afterCount} (Δ=${p.delta >= 0 ? '+' : ''}${p.delta})` : '';
      lines.push(`  - [${p.action}] rank=${p.rank ?? '-'} ok=${p.ok}${deltaStr}${slots} | 判定=${p.inferredCountScope} | ${p.msg}`);
    }
  }

  lines.push('');
  lines.push('── 汇总 ───────────────────────────────────────────────────────────');
  lines.push(
    `  已比对接口: ${diff.summary.capturedEndpoints} | 未覆盖接口: ${diff.summary.unvisitedEndpoints} | ` +
    `原生写旁听: ${diff.summary.nativeWriteCount || 0} | ` +
    `匹配项: ${diff.summary.totalMatched} | 缺失必填: ${diff.summary.totalMissingRequired} | ` +
    `新增未知字段: ${diff.summary.totalUnknownFields} | 类型/结构不符: ${diff.summary.totalTypeMismatches}`
  );
  lines.push('═══════════════════════════════════════════════════════════════════');
  return lines.join('\n');
}

function main() {
  const args = process.argv.slice(2);
  const fileArg = args.find(a => !a.startsWith('--'));
  const jsonMode = args.includes('--json');
  const strictMode = args.includes('--strict');

  if (!fileArg || args.includes('--help') || args.includes('-h')) {
    console.log('用法: node scripts/diff-diagnostic.cjs <sanitized-report.json> [--json] [--strict]');
    console.log('说明: 自动将真机导出的脱敏诊断 JSON 与 adapters/xjtu/parser.js 期望字段做逐项比对。');
    process.exit(fileArg ? 0 : 1);
  }

  const absPath = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(absPath)) {
    console.error('错误: 找不到诊断文件:', absPath);
    process.exit(1);
  }
  const report = JSON.parse(fs.readFileSync(absPath, 'utf8'));
  const diff = compareDiagnosticReport(report);
  if (jsonMode) {
    console.log(JSON.stringify(diff, null, 2));
  } else {
    console.log(formatDiffReport(diff));
  }
  if (strictMode && (diff.summary.totalMissingRequired > 0 || diff.summary.totalTypeMismatches > 0)) {
    process.exit(2);
  }
}

if (require.main === module) main();
module.exports = {
  EXPECTED_ENDPOINTS,
  EXPECTED_SESSION_KEYS,
  compareDiagnosticReport,
  formatDiffReport,
};
