// ═══════════════════════════════════════════════════════════════
// XJTU Courses — Core Render: 课程列表、多维筛选、动态时间轴课表、志愿优化、人工关注清单
// 仅消费统一标准模型 (StandardCourse) 与 NX.adapter 元数据，零硬编码教务字段
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));

NX.RENDER_CHUNK = 60;
NX.GROUP_RENDER_CHUNK = 40;

const _PV_PALETTE = [
  '#005bac', '#0f766e', '#2563eb', '#4f46e5',
  '#0369a1', '#0d9488', '#6d28d9', '#b45309',
  '#047857', '#be185d', '#1d4ed8', '#334155',
];

NX.pvColorOf = function (name) {
  let h = 0;
  const s = String(name || '');
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return _PV_PALETTE[Math.abs(h) % _PV_PALETTE.length];
};

// ─── Campus Color Pill & Graceful Degradation Helpers ─────────
NX.campusBadgeHtml = function (codeOrName, opts = {}) {
  const st = NX.campusStyleOf(codeOrName);
  if (!st || !st.name) return '';
  const label = opts.short ? (st.short || st.name) : st.name;
  return '<span class="nx-cp-pill' + (opts.mini ? ' is-mini' : '') + '" style="--cp-c:' + NX.esc(st.color) +
    ';--cp-bg:' + NX.esc(st.bg) + ';--cp-dc:' + NX.esc(st.darkColor || st.color) +
    ';--cp-dbg:' + NX.esc(st.darkBg || st.bg) + '">' +
    '<i class="nx-cp-dot" aria-hidden="true"></i>' + NX.esc(label) + '</span>';
};

NX.degradedCardHtml = function (opts = {}) {
  const title = opts.title || '该模块暂不可用（已安全降级）';
  const reason = opts.reason || '接口返回结构与当前适配版本存在差异，不影响其他模块正常使用。';
  const retryAttr = opts.retryCat ? (' data-nx-retry-cat="' + NX.esc(opts.retryCat) + '"') : '';
  const canExportDiag = (NX.isReadOnly?.() || NX.DIAG_EXPORT_ENABLED) && typeof NX.showDiagnosticsModal === 'function';
  const diagBtn = canExportDiag
    ? '<button type="button" class="nx-stage-btn is-primary" data-nx-open-diag="1">导出脱敏诊断 JSON</button>'
    : '';
  const retryBtn = opts.retryCat
    ? '<button type="button" class="nx-stage-btn"' + retryAttr + '>重新加载</button>'
    : '';
  const collapseBtn = '<button type="button" class="nx-stage-btn" data-nx-collapse="1">收起回原页 (Esc)</button>';

  if (opts.compact) {
    return '<div class="nx-degraded-strip" role="alert">' +
      '<div class="nx-degraded-text"><strong>⚠ ' + NX.esc(title) + '</strong><span>' + NX.esc(reason) + '</span></div>' +
      '<div class="nx-degraded-acts">' + retryBtn + diagBtn + '</div>' +
    '</div>';
  }
  return '<div class="nx-degraded-card" role="alert">' +
    '<div class="nx-degraded-title">⚠ ' + NX.esc(title) + '</div>' +
    '<div class="nx-degraded-reason">' + NX.esc(reason) + '</div>' +
    '<div class="nx-degraded-hint">本模块已自动隔离降级，您仍可继续使用其他标签页或一键回到原生选课页。</div>' +
    '<div class="nx-degraded-acts">' + retryBtn + diagBtn + collapseBtn + '</div>' +
  '</div>';
};

NX.safeRender = function (moduleName, containerEl, renderFn, opts = {}) {
  try {
    return renderFn();
  } catch (err) {
    console.warn(NX.TAG, '[safeRender:' + moduleName + ']', err);
    NX.diag?.recordError?.('ui:' + moduleName, err);
    if (containerEl) {
      containerEl.innerHTML = NX.degradedCardHtml({
        title: (opts.title || moduleName) + ' 渲染遇到兼容异常（已隔离降级）',
        reason: NX.diag?.scrubString ? NX.diag.scrubString(err?.message || String(err)) : (err?.message || '未知渲染错误'),
        retryCat: opts.retryCat || '',
        compact: Boolean(opts.compact),
      });
    }
    return null;
  }
};

NX.weekdayFilter = function () {
  const $ = NX.state.$;
  const box = $?.('nx-filter-weekdays');
  if (!box) return { days: [], mode: 'include' };
  const days = Array.from(box.querySelectorAll('input[type="checkbox"]:checked')).map(el => parseInt(el.value, 10)).filter(Boolean);
  const mode = $?.('nx-filter-day-mode')?.value || 'include';
  return { days, mode };
};

NX.filterCourses = function () {
  const { state, lc, findPreviewConflicts } = NX;
  const $ = state.$;
  if (!$) return [];

  const q = lc(($('xjtucourses-search')?.value || '').trim());
  const defaultCat = NX.adapter?.categories?.[0]?.code || 'ALL';
  const chip = state.shadow?.querySelector('.nx-chip.on')?.dataset.f || state.activeCategory || defaultCat;
  const campusF = ($('nx-filter-campus')?.value || '').trim();
  const sectionF = ($('nx-filter-section')?.value || '').trim();
  const conflictF = ($('nx-filter-conflict')?.value || '').trim();
  const creditsF = ($('nx-filter-credits')?.value || '').trim();
  const periodF = ($('nx-filter-period')?.value || '').trim();
  const availF = ($('nx-filter-avail')?.value || '').trim();
  const sortBy = ($('nx-sort-by')?.value || '').trim();
  const remarkF = lc(($('nx-filter-remark')?.value || '').trim());
  const wd = NX.weekdayFilter();

  let list;
  if (chip === 'favorites') {
    list = Array.from(state.favorites.values()).map(f => NX.getCourseById(f.id) || f);
  } else if (chip === 'pinned') {
    list = (state.pinnedCourses || []).map(w => NX.getCourseById(w.id) || w);
  } else if (chip === 'selected') {
    list = state.allCourses.filter(c => c.selected);
  } else if (chip === 'available') {
    list = state.allCourses.filter(c => NX.occupancyOf(c).remaining > 0);
  } else if (chip === 'ALL') {
    list = state.allCourses.slice();
  } else {
    list = state.allCourses.filter(c => c.category === chip);
  }

  if (q) {
    list = list.filter(c =>
      lc(c.name).includes(q) ||
      lc(c.teacher).includes(q) ||
      lc(c.courseCode).includes(q) ||
      lc(c.id).includes(q) ||
      lc(c.location).includes(q) ||
      lc(c.department).includes(q) ||
      lc(c.section).includes(q)
    );
  }
  if (campusF) list = list.filter(c => String(c.campusId) === campusF || c.campusName === campusF);
  if (sectionF) list = list.filter(c => c.section === sectionF);
  if (availF === 'only') list = list.filter(c => NX.occupancyOf(c).remaining > 0);
  if (creditsF) {
    list = list.filter(c => {
      const cr = Number(c.credits) || 0;
      return creditsF === '5+' ? cr >= 5 : Math.abs(cr - Number(creditsF)) < 0.01;
    });
  }
  if (wd.days.length) {
    list = list.filter(c => {
      const ranges = NX.scheduleRanges(c);
      if (!ranges.length) return false;
      const days = new Set(ranges.map(r => r.day));
      return wd.mode === 'exclude' ? wd.days.every(d => !days.has(d)) : wd.days.some(d => days.has(d));
    });
  }
  if (periodF) {
    const [pb, pe] = periodF.split('-').map(Number);
    list = list.filter(c => NX.scheduleRanges(c).some(r => r.beginSec != null && r.endSec != null && r.beginSec <= pe && r.endSec >= pb));
  }
  if (conflictF === 'noconflict') list = list.filter(c => findPreviewConflicts(c).length === 0);
  else if (conflictF === 'conflict') list = list.filter(c => findPreviewConflicts(c).length > 0);
  if (remarkF) list = list.filter(c => lc((c.remark || '') + ' ' + (c.location || '') + ' ' + (c.categoryLabel || '')).includes(remarkF));

  if (sortBy === 'rem_desc') list = list.slice().sort((a, b) => NX.occupancyOf(b).remaining - NX.occupancyOf(a).remaining);
  else if (sortBy === 'ratio_asc') list = list.slice().sort((a, b) => NX.occupancyOf(a).ratio - NX.occupancyOf(b).ratio);
  else if (sortBy === 'credits_desc') list = list.slice().sort((a, b) => (Number(b.credits) || 0) - (Number(a.credits) || 0));

  state._lastFiltered = list;
  NX.renderCourses(list, chip);
  return list;
};

// ─── Rich Course Metadata Badges & Smart Volunteer Dropdown ───
NX.courseMetaBadgesHtml = function (c, opts = {}) {
  const { esc } = NX;
  const out = [];
  if (c.section && !opts.skipSection) {
    out.push('<span class="nx-tag nx-tag-ele" title="通识课程板块">' + esc(c.section) + '</span>');
  }
  if (c.examType) {
    out.push('<span class="nx-tag nx-tag-muted" title="考核方式">' + esc(c.examType) + '</span>');
  }
  if (c.language && !/汉语|中文/.test(c.language)) {
    out.push('<span class="nx-tag nx-tag-opt" title="授课语言">🌐 ' + esc(c.language) + '</span>');
  }
  if (c.examTime) {
    out.push('<span class="nx-tag nx-tag-muted" title="考试时间：' + esc(c.examTime) + '">📝 ' + esc(c.examTime) + '</span>');
  }
  if (Array.isArray(c.prerequisites) && c.prerequisites.length) {
    out.push('<span class="nx-tag nx-tag-opt" title="先修课程要求：' + esc(c.prerequisites.join('、')) + '">📌 先修：' + esc(c.prerequisites.join(' / ')) + '</span>');
  }
  if (c.genderQuota?.limited) {
    const g = c.genderQuota;
    const parts = [];
    if (g.maleCap != null && g.maleCap > 0) parts.push('男' + (g.maleUsed ?? 0) + '/' + g.maleCap);
    if (g.femaleCap != null && g.femaleCap > 0) parts.push('女' + (g.femaleUsed ?? 0) + '/' + g.femaleCap);
    out.push('<span class="nx-tag nx-tag-opt" title="性别名额限制">👥 限性别' + (parts.length ? (' · ' + esc(parts.join(' '))) : '') + '</span>');
  }
  if (c.waitlist?.enabled) {
    const capTxt = c.waitlist.capacity ? ('(' + c.waitlist.capacity + '席)') : '';
    out.push('<span class="nx-tag nx-tag-sel" title="满员后支持候补排队">⏳ 可候补' + esc(capTxt) + '</span>');
  }
  if (c.serverConflict) {
    out.push('<span class="nx-tag nx-tag-no" title="' + esc(c.serverConflict) + '">⚠ ' + esc(c.serverConflict) + '</span>');
  }
  return out.length ? '<div class="nx-meta-pills">' + out.join('') + '</div>' : '';
};

NX.buildVolunteerOptionsHtml = function (course, preferredRank) {
  const { esc } = NX;
  const options = NX.getCourseVolunteerOptions ? NX.getCourseVolunteerOptions(course) : [];
  if (!options.length) return '';
  let chosen = preferredRank != null ? String(preferredRank) : '';
  const chosenItem = options.find(o => o.grade === chosen && !o.disabled);
  if (!chosenItem) {
    const firstAvail = options.find(o => !o.disabled) || options[0];
    chosen = firstAvail ? firstAvail.grade : '1';
  }
  return options.map(o =>
    '<option value="' + esc(o.grade) + '"' +
    (o.disabled ? ' disabled' : '') +
    (o.grade === chosen ? ' selected' : '') + '>' +
    esc(o.name + (o.reason ? (' (' + o.reason + ')') : '')) +
    '</option>'
  ).join('');
};

NX.buildVolunteerSelectHtml = function (course, extraCls = '') {
  const { esc, state } = NX;
  if (!state.isPreselectPhase || course.selected) return '';
  const optsHtml = NX.buildVolunteerOptionsHtml(course);
  if (!optsHtml) return '';
  return '<select class="nx-zy-select nx-card-vol-sel' + (extraCls ? (' ' + extraCls) : '') + '" data-id="' + esc(course.id) + '" aria-label="选择志愿等级">' + optsHtml + '</select>';
};

NX.cardHtml = function (c, ctx) {
  const { esc, state } = NX;
  const id = c.id;
  const catMeta = NX.categoryMetaOf(c.category);
  const occ = NX.occupancyOf(c);
  const heat = NX.heatColor(c);
  const conflicts = NX.findPreviewConflicts(c);
  const campWarns = NX.findPreviewCampusWarnings(c);
  const isFav = ctx.favSet.has(id);
  const isStaged = ctx.stageSet.has(id);
  const isPinned = ctx.pinSet.has(id);
  const isPre = state.isPreselectPhase;

  const statusTag = c.selected
    ? '<span class="nx-tag nx-tag-sel">' + (isPre && c.selectedRank ? ('已选 · ' + c.selectedRank + '志愿') : '已选') + '</span>'
    : occ.cap > 0
      ? (isPre && occ.isVolunteerBased
        ? (occ.applied >= occ.cap
          ? '<span class="nx-tag nx-tag-no">1志超容 ' + occ.applied + '/' + occ.cap + '</span>'
          : (occ.ratio >= 0.85
            ? '<span class="nx-tag nx-tag-opt">1志紧张 ' + occ.applied + '/' + occ.cap + '</span>'
            : '<span class="nx-tag nx-tag-ok">1志已报 ' + occ.applied + '/' + occ.cap + '</span>'))
        : (occ.remaining > 0
          ? '<span class="nx-tag nx-tag-ok">余 ' + occ.remaining + '/' + occ.cap + '</span>'
          : '<span class="nx-tag nx-tag-no">已满 ' + occ.applied + '/' + occ.cap + '</span>'))
      : '<span class="nx-tag nx-tag-muted">容量待查</span>';

  const conflictStrip = conflicts.length
    ? '<div class="nx-conflict-strip"><span>⚠ 时间冲突：</span>' +
      conflicts.slice(0, 3).map(cf => '<span class="nx-conflict-chip">' + esc(cf.day + ' ' + cf.slot + ' · ' + cf.name) + '</span>').join('') +
      '</div>'
    : '';

  const campusWarnStrip = !conflicts.length && campWarns.length
    ? '<div class="nx-campus-strip' + (campWarns.some(w => w.severity === 'high') ? ' is-high' : '') + '"><span>' +
      (campWarns.some(w => w.severity === 'high') ? '🚨 跨校区通勤预警：' : '🚌 跨校区紧邻提醒：') + '</span>' +
      campWarns.slice(0, 2).map(w => '<span class="nx-campus-chip" title="' + esc(w.routeLabel || '') + '">' +
        esc(w.day + ' ' + (w.slotA ? w.slotA + '↔' + w.slotB + ' · ' : '') + '与「' + w.otherName + '」(' + w.campusB + ') 仅隔 ' + w.gapMin + ' 分钟') +
      '</span>').join('') +
      '</div>'
    : '';

  const volSelector = NX.buildVolunteerSelectHtml(c);

  const readOnly = NX.isReadOnly();
  const dropLocked = c.canDelete === false;
  const primaryBtn = c.selected
    ? '<button type="button" class="nx-drop-btn" data-act="drop" data-id="' + esc(id) + '"' +
      ((readOnly || dropLocked) ? ' disabled aria-disabled="true" title="' + esc(readOnly ? NX.READ_ONLY_MSG : '教务系统标注该课程当前不可退选') + '"' : '') + '>' +
      (readOnly ? '退选 (只读已锁)' : (dropLocked ? '不可退选' : '退选')) + '</button>'
    : '<button type="button" class="nx-select-btn" data-act="select" data-id="' + esc(id) + '"' +
      (readOnly ? ' disabled aria-disabled="true" title="' + esc(NX.READ_ONLY_MSG) + '"' : '') + '>' +
      (readOnly ? ((isPre ? '填报志愿' : '选课') + ' (只读已锁)') : (isPre ? '填报志愿' : '选课')) + '</button>';

  const stageBtn = '<button type="button" class="nx-stage-btn' + (isStaged ? ' is-open' : '') + '" data-act="stage" data-id="' + esc(id) + '">' +
    (isStaged ? '已在暂存' : '＋ 暂存') + '</button>';

  const pinBtn = !c.selected
    ? '<button type="button" class="nx-stage-btn' + (isPinned ? ' is-watching' : '') + '" data-act="pin" data-id="' + esc(id) + '">' +
      (isPinned ? '📌 已关注' : '📌 关注余量') + '</button>'
    : '';

  const statsBlock = isPre
    ? '<div class="nx-occ-row"><div class="nx-occ-track"><div class="nx-occ-fill" style="width:' + heat.pct.toFixed(0) + '%;background:' + heat.color + '"></div></div>' +
      '<span class="nx-occ-txt" style="color:' + heat.color + '">' + (occ.isVolunteerBased ? '1志已报 ' : '') + occ.applied + '/' + (occ.cap || '?') + ' · ' + heat.label + '</span>' +
      '<button type="button" class="nx-detail-btn" data-act="cap" data-id="' + esc(id) + '" style="padding:1px 7px;font-size:10.5px" title="手动查询最新课容与第一志愿人数">' + (occ.isVolunteerBased ? '刷新人数' : '查余量') + '</button></div>' +
      NX.fullProbGrid(c, c.selected ? c.selectedRank : null)
    : '<div class="nx-occ-row"><div class="nx-occ-track"><div class="nx-occ-fill" style="width:' + heat.pct.toFixed(0) + '%;background:' + heat.color + '"></div></div>' +
      '<span class="nx-occ-txt" style="color:' + heat.color + '">已选 ' + occ.applied + '/' + (occ.cap || '?') + '</span></div>' +
      '<div class="nx-queue-meta">' +
        '<span class="nx-vol-line">当前余量：<b>' + (occ.cap ? occ.remaining : '?') + '</b> 席</span>' +
        '<button type="button" class="nx-detail-btn" data-act="cap" data-id="' + esc(id) + '" style="padding:2px 8px;font-size:11px">手动查余量</button>' +
      '</div>';

  return '<article class="nx-card' + (c.selected ? ' nx-selected' : '') + '" data-id="' + esc(id) + '" data-code="' + esc(c.courseCode) + '">' +
    '<div class="nx-card-shell">' +
      '<div class="nx-card-top">' +
        '<div class="nx-card-title-group">' +
          '<span class="nx-card-name">' + esc(c.name) + '</span>' +
          '<span class="nx-card-credit">' + esc(c.credits) + ' 学分</span>' +
          '<span class="nx-tag ' + (catMeta.tagCls || 'nx-tag-muted') + '">' + esc(c.categoryLabel || catMeta.short) + '</span>' +
          (c.campusName ? NX.campusBadgeHtml(c.campusId || c.campusName) : '') +
          '<span class="nx-card-code">' + esc(c.courseCode) + '</span>' +
        '</div>' +
        '<div class="nx-card-status">' +
          statusTag +
          '<button type="button" class="nx-detail-btn nx-favorite" data-act="fav" data-id="' + esc(id) + '" aria-pressed="' + (isFav ? 'true' : 'false') + '">' + (isFav ? '★ 已收藏' : '☆ 收藏') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="nx-card-facts">' +
        '<span class="nx-fact-teacher">👤 ' + esc(c.teacher || '待定') + '</span>' +
        (c.timeText ? '<span class="nx-fact-time">🕒 ' + esc(c.timeText) + '</span>' : '<span class="nx-tag nx-tag-muted">时间待定</span>') +
        (c.location ? '<span class="nx-fact-dept">📍 ' + esc(c.location) + '</span>' : '') +
        (c.department ? '<span class="nx-fact-dept">' + esc(c.department) + '</span>' : '') +
      '</div>' +
      conflictStrip +
      campusWarnStrip +
      NX.courseMetaBadgesHtml(c) +
      '<div class="nx-card-mid">' +
        '<div class="nx-card-desc">' +
          (c.remark ? '<div class="nx-course-note"><b>说明：</b>' + esc(c.remark) + '</div>' : '<div class="nx-course-note">教学班号：<code>' + esc(id) + '</code>' + (c.courseNature ? ' · ' + esc(c.courseNature) : '') + '</div>') +
          '<div class="nx-card-desc-acts">' +
            '<button type="button" class="nx-detail-btn" data-act="detail" data-id="' + esc(id) + '">课程详情</button>' +
          '</div>' +
        '</div>' +
        '<div class="nx-card-stats">' + statsBlock + '</div>' +
      '</div>' +
      '<div class="nx-card-actions">' +
        '<div class="nx-controls-left">' + volSelector + primaryBtn + '</div>' +
        '<div class="nx-controls-right">' + pinBtn + stageBtn + '</div>' +
      '</div>' +
    '</div>' +
  '</article>';
};

NX.courseGroupKey = function (c) {
  return String(c?.courseCode || c?.name || c?.id || '').trim();
};

NX.groupCoursesByCourse = function (list, ctx = {}) {
  const favSet = ctx.favSet || new Set(NX.state?.favorites?.keys?.() || []);
  const stageSet = ctx.stageSet || new Set((NX.state?.stageCart || []).map(s => s.id));
  const groups = [];
  const map = new Map();

  for (const c of list || []) {
    if (!c) continue;
    const key = NX.courseGroupKey(c);
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        courseCode: c.courseCode || '',
        name: c.name || c.courseCode || c.id || '未命名课程',
        credits: Number(c.credits) || 0,
        category: c.category || '',
        categoryLabel: c.categoryLabel || NX.categoryMetaOf(c.category).short,
        courseNature: c.courseNature || '',
        department: c.department || '',
        sections: [],
        availableCount: 0,
        selectedCount: 0,
        stagedCount: 0,
        favCount: 0,
        noConflictCount: 0,
        conflictCount: 0,
        campuses: [],
        _campusSeen: new Set(),
        teachers: [],
        _teacherSeen: new Set(),
        days: [],
        _daySeen: new Set(),
        representative: c,
      };
      map.set(key, g);
      groups.push(g);
    }
    g.sections.push(c);
    if (!g.department && c.department) g.department = c.department;
    if (!g.courseNature && c.courseNature) g.courseNature = c.courseNature;

    const occ = NX.occupancyOf(c);
    if (occ.remaining > 0) g.availableCount++;
    if (c.selected) g.selectedCount++;
    if (stageSet.has(c.id)) g.stagedCount++;
    if (favSet.has(c.id)) g.favCount++;

    const confs = NX.findPreviewConflicts(c);
    if (confs.length === 0) g.noConflictCount++;
    else g.conflictCount++;

    const cpName = c.campusName || NX.campusNameOf(c.campusId);
    if (cpName && !g._campusSeen.has(cpName)) {
      g._campusSeen.add(cpName);
      g.campuses.push({ id: c.campusId || cpName, name: cpName });
    }
    const tName = String(c.teacher || '').trim();
    if (tName && tName !== '待定' && !g._teacherSeen.has(tName)) {
      g._teacherSeen.add(tName);
      g.teachers.push(tName);
    }
    for (const r of NX.scheduleRanges(c)) {
      if (r.day >= 1 && r.day <= 7 && !g._daySeen.has(r.day)) {
        g._daySeen.add(r.day);
        g.days.push(r.day);
      }
    }
  }

  for (const g of groups) {
    g.sectionCount = g.sections.length;
    g.singleSection = g.sections.length === 1;
    g.days.sort((a, b) => a - b);
    delete g._campusSeen;
    delete g._teacherSeen;
    delete g._daySeen;
  }
  return groups;
};

NX.compactProbGridHtml = function (c, curRank) {
  const { esc } = NX;
  const cells = [1, 2, 3, 4, 5].map(r => {
    const p = NX.calcProb(c, r, curRank);
    const isCur = curRank != null && Number(curRank) === r;
    const tone = p.prob < 0 ? 'is-muted' : NX.probToneCls(p.prob);
    const tip = '第' + r + '志愿 · ' + p.label + (p.note ? '（' + p.note + '）' : '');
    return '<div class="nx-pm-mini-cell' + (isCur ? ' is-cur' : '') + '"' + (isCur ? ' aria-current="true"' : '') + ' title="' + esc(tip) + '">' +
      '<span class="h">' + r + '志</span>' +
      '<span class="v ' + tone + '">' + esc(p.prob >= 0 ? p.label : '—') + '</span>' +
    '</div>';
  }).join('');
  return '<div class="nx-prob-mini">' + cells + '</div>';
};

NX.compactSectionRowHtml = function (c, ctx, groupMeta) {
  const { esc, state } = NX;
  const id = c.id;
  const occ = NX.occupancyOf(c);
  const heat = NX.heatColor(c);
  const conflicts = NX.findPreviewConflicts(c);
  const campWarns = NX.findPreviewCampusWarnings(c);
  const isFav = ctx.favSet.has(id);
  const isStaged = ctx.stageSet.has(id);
  const isPinned = ctx.pinSet.has(id);
  const isPre = state.isPreselectPhase;
  const readOnly = NX.isReadOnly();
  const multiCampus = (groupMeta?.campuses?.length || 0) > 1;

  const statusPill = c.selected
    ? '<span class="nx-tag nx-tag-sel">' + (isPre && c.selectedRank ? ('已选 · ' + c.selectedRank + '志愿') : '已选') + '</span>'
    : (isStaged ? '<span class="nx-tag nx-tag-ele">已在暂存</span>' : '');

  const conflictPill = conflicts.length
    ? '<span class="nx-tag nx-tag-no" title="' + esc(conflicts.map(cf => cf.day + ' ' + cf.slot + ' · ' + cf.name).join('\n')) + '">⚠ 与「' + esc(conflicts[0].name) + '」冲突' + (conflicts.length > 1 ? (' +' + (conflicts.length - 1)) : '') + '</span>'
    : (campWarns.length
      ? '<span class="nx-tag nx-tag-opt" title="' + esc(campWarns.map(w => w.day + ' ' + w.slotA + '↔' + w.slotB + ' 仅隔' + w.gapMin + '分').join('\n')) + '">' + (campWarns.some(w => w.severity === 'high') ? '🚨' : '🚌') + ' 跨校区隔' + campWarns[0].gapMin + '分</span>'
      : '<span class="nx-tag nx-tag-ok">无冲突</span>');

  const remText = occ.cap > 0
    ? (isPre && occ.isVolunteerBased
      ? (occ.applied >= occ.cap
        ? '<span class="nx-sec-rem is-full">1志超容 ' + occ.applied + '/' + occ.cap + '</span>'
        : '<span class="nx-sec-rem is-ok">1志已报 ' + occ.applied + '/' + occ.cap + '</span>')
      : (occ.remaining > 0
        ? '<span class="nx-sec-rem is-ok">余 ' + occ.remaining + '/' + occ.cap + '</span>'
        : '<span class="nx-sec-rem is-full">已满 ' + occ.applied + '/' + occ.cap + '</span>'))
    : '<span class="nx-sec-rem">容量待查</span>';

  const volSelector = NX.buildVolunteerSelectHtml(c, 'nx-sec-vol-sel');

  const dropLocked = c.canDelete === false;
  const primaryBtn = c.selected
    ? '<button type="button" class="nx-drop-btn nx-btn-xs" data-act="drop" data-id="' + esc(id) + '"' +
      ((readOnly || dropLocked) ? ' disabled aria-disabled="true" title="' + esc(readOnly ? NX.READ_ONLY_MSG : '教务系统标注该课程当前不可退选') + '"' : '') + '>' +
      (readOnly ? '退选 (只读)' : (dropLocked ? '不可退选' : '退选')) + '</button>'
    : '<button type="button" class="nx-select-btn nx-btn-xs" data-act="select" data-id="' + esc(id) + '"' +
      (readOnly ? ' disabled aria-disabled="true" title="' + esc(NX.READ_ONLY_MSG) + '"' : '') + '>' +
      (readOnly ? ((isPre ? '填报志愿' : '选课') + ' (只读)') : (isPre ? '填报志愿' : '选课')) + '</button>';

  const rightStats = isPre
    ? NX.compactProbGridHtml(c, c.selected ? c.selectedRank : null)
    : '<div class="nx-sec-rt-cap">' +
        '<div class="nx-occ-row" style="flex:1;min-width:95px"><div class="nx-occ-track"><div class="nx-occ-fill" style="width:' + heat.pct.toFixed(0) + '%;background:' + heat.color + '"></div></div>' +
        '<span class="nx-occ-txt" style="color:' + heat.color + '">' + occ.applied + '/' + (occ.cap || '?') + '</span></div>' +
        '<button type="button" class="nx-detail-btn nx-btn-xs" data-act="cap" data-id="' + esc(id) + '">查余量</button>' +
      '</div>';

  return '<div class="nx-sec-row' + (c.selected ? ' is-selected' : '') + (isStaged ? ' is-staged' : '') + (conflicts.length ? ' is-conflict-row' : '') + '" data-id="' + esc(id) + '" data-code="' + esc(c.courseCode) + '">' +
    '<div class="nx-sec-left">' +
      '<div class="nx-sec-line1">' +
        '<span class="nx-fact-teacher">👤 ' + esc(c.teacher || '待定') + '</span>' +
        (c.timeText ? '<span class="nx-fact-time">🕒 ' + esc(c.timeText) + '</span>' : '<span class="nx-tag nx-tag-muted">时间待定</span>') +
        (multiCampus && c.campusName ? NX.campusBadgeHtml(c.campusId || c.campusName, { short: true, mini: true }) : '') +
        statusPill +
        conflictPill +
      '</div>' +
      '<div class="nx-sec-line2">' +
        (c.location ? '<span>📍 ' + esc(c.location) + '</span>' : '') +
        '<span>班号 <code>' + esc(id) + '</code></span>' +
        remText +
      '</div>' +
      NX.courseMetaBadgesHtml(c, { skipSection: Boolean(groupMeta?.representative?.section) }) +
      (c.remark ? '<div class="nx-sec-remark" title="' + esc(c.remark) + '"><b>说明：</b>' + esc(c.remark) + '</div>' : '') +
    '</div>' +
    '<div class="nx-sec-right">' +
      rightStats +
      '<div class="nx-sec-acts">' +
        '<button type="button" class="nx-detail-btn nx-btn-xs" data-act="detail" data-id="' + esc(id) + '">详情</button>' +
        (isPre ? '<button type="button" class="nx-detail-btn nx-btn-xs" data-act="cap" data-id="' + esc(id) + '" title="手动查询最新课容与1志愿报名人数">' + (occ.isVolunteerBased ? '刷新人数' : '查余量') + '</button>' : '') +
        '<button type="button" class="nx-detail-btn nx-btn-xs nx-favorite" data-act="fav" data-id="' + esc(id) + '" aria-pressed="' + (isFav ? 'true' : 'false') + '" title="收藏">' + (isFav ? '★' : '☆') + '</button>' +
        (!c.selected ? '<button type="button" class="nx-stage-btn nx-btn-xs' + (isPinned ? ' is-watching' : '') + '" data-act="pin" data-id="' + esc(id) + '" title="关注余量">' + (isPinned ? '📌 已关注' : '📌') + '</button>' : '') +
        '<button type="button" class="nx-stage-btn nx-btn-xs' + (isStaged ? ' is-open' : '') + '" data-act="stage" data-id="' + esc(id) + '">' + (isStaged ? '已在暂存' : '＋ 暂存') + '</button>' +
        volSelector +
        primaryBtn +
      '</div>' +
    '</div>' +
  '</div>';
};

NX.courseGroupHtml = function (g, ctx, opts = {}) {
  const { esc, state } = NX;
  const catMeta = NX.categoryMetaOf(g.category);
  const isExpanded = g.singleSection || Boolean(opts.forceExpand) || Boolean(state.expandedCourses?.has?.(g.key));
  const gf = state.groupFilters?.[g.key] || {};

  const campusHtml = g.campuses.slice(0, 3).map(cp => NX.campusBadgeHtml(cp.id || cp.name, { mini: g.campuses.length > 1 })).join('');
  const statusBadges =
    (g.selectedCount ? '<span class="nx-tag nx-tag-sel">已选 ' + g.selectedCount + ' 班</span>' : '') +
    (g.stagedCount ? '<span class="nx-tag nx-tag-ele">已暂存 ' + g.stagedCount + ' 班</span>' : '');

  const singleOcc = g.singleSection ? NX.occupancyOf(g.sections[0]) : null;
  const isPreVolGroup = Boolean(state.isPreselectPhase && g.sections.some(s => NX.occupancyOf(s).isVolunteerBased));
  const availTag = g.singleSection && singleOcc
    ? (isPreVolGroup && singleOcc.isVolunteerBased
      ? (singleOcc.applied >= singleOcc.cap
        ? '<span class="nx-tag nx-tag-no">1志超容 ' + singleOcc.applied + '/' + singleOcc.cap + '</span>'
        : '<span class="nx-tag nx-tag-ok">1志已报 ' + singleOcc.applied + '/' + singleOcc.cap + '</span>')
      : (singleOcc.remaining > 0
        ? '<span class="nx-tag nx-tag-ok">余 ' + singleOcc.remaining + '/' + singleOcc.cap + '</span>'
        : '<span class="nx-tag nx-tag-no">已满</span>'))
    : (g.availableCount > 0
      ? '<span class="nx-tag nx-tag-ok">' + g.availableCount + '/' + g.sectionCount + (isPreVolGroup ? ' 班未超容' : ' 班有余量') + '</span>'
      : '<span class="nx-tag nx-tag-no">0/' + g.sectionCount + (isPreVolGroup ? ' 班未超容' : ' 班有余量') + '</span>');

  const expandBtn = g.singleSection
    ? ''
    : '<button type="button" class="nx-expand-pill" data-toggle-group="' + esc(g.key) + '" aria-expanded="' + (isExpanded ? 'true' : 'false') + '">' +
        (isExpanded ? ('收起 ' + g.sectionCount + ' 班 ▴') : ('展开 ' + g.sectionCount + ' 班 ▾')) +
      '</button>';

  const teacherSummary = g.teachers.length
    ? ('👤 ' + g.teachers.slice(0, 3).join('、') + (g.teachers.length > 3 ? (' 等 ' + g.teachers.length + ' 位教师') : ''))
    : '👤 教师待定';

  const daysHtml = g.days.length
    ? '<span class="nx-cgroup-days">' + g.days.map(d => '<span class="nx-day-mini">' + NX.dayLabel(d) + '</span>').join('') + '</span>'
    : '';

  let bodyHtml = '';
  if (isExpanded) {
    let visibleSections = g.sections;
    if (!g.singleSection) {
      if (gf.hideConflict) visibleSections = visibleSections.filter(s => NX.findPreviewConflicts(s).length === 0);
      if (gf.availOnly) visibleSections = visibleSections.filter(s => NX.occupancyOf(s).remaining > 0);
    }
    const subbarHtml = !g.singleSection
      ? '<div class="nx-cgroup-subbar">' +
          '<span>共 ' + g.sectionCount + ' 个平行教学班' + (visibleSections.length < g.sectionCount ? (' · 当前显示 ' + visibleSections.length + ' 班') : '') + '</span>' +
          '<div class="nx-subbar-filters">' +
            '<label><input type="checkbox" data-gf-key="' + esc(g.key) + '" data-gf-type="hideConflict"' + (gf.hideConflict ? ' checked' : '') + '> 隐藏冲突班 (' + g.conflictCount + ')</label>' +
            '<label><input type="checkbox" data-gf-key="' + esc(g.key) + '" data-gf-type="availOnly"' + (gf.availOnly ? ' checked' : '') + '> 仅看有余量</label>' +
          '</div>' +
        '</div>'
      : '';
    const rowsHtml = visibleSections.length
      ? visibleSections.map(s => NX.compactSectionRowHtml(s, ctx, g)).join('')
      : '<div class="nx-cgroup-empty">组内筛选已隐藏全部教学班，取消上方勾选即可重新显示。</div>';
    bodyHtml = subbarHtml + '<div class="nx-sec-list">' + rowsHtml + '</div>';
  }

  return '<article class="nx-cgroup' + (isExpanded ? ' is-open' : '') + (g.selectedCount ? ' has-selected' : '') + '" data-group-key="' + esc(g.key) + '">' +
    '<div class="nx-cgroup-head"' + (g.singleSection ? '' : (' data-toggle-group="' + esc(g.key) + '"')) + '>' +
      '<div class="nx-cgroup-top">' +
        '<div class="nx-cgroup-title">' +
          '<span class="nx-card-name">' + esc(g.name) + '</span>' +
          '<span class="nx-card-credit">' + esc(g.credits) + ' 学分</span>' +
          '<span class="nx-tag ' + (catMeta.tagCls || 'nx-tag-muted') + '">' + esc(g.categoryLabel || catMeta.short) + '</span>' +
          campusHtml +
          '<span class="nx-card-code">' + esc(g.courseCode) + '</span>' +
          (g.singleSection ? '<span class="nx-tag nx-tag-muted">仅 1 班</span>' : '') +
          statusBadges +
        '</div>' +
        '<div class="nx-cgroup-right">' + availTag + expandBtn + '</div>' +
      '</div>' +
      '<div class="nx-cgroup-meta">' +
        '<span>' + esc(teacherSummary) + '</span>' +
        daysHtml +
        (!g.singleSection ? ('<span>' + g.noConflictCount + ' 班无冲突</span>') : '') +
        (g.department ? '<span class="nx-fact-dept">' + esc(g.department) + (g.courseNature ? (' · ' + esc(g.courseNature)) : '') + '</span>' : '') +
        (g.representative?.section ? '<span class="nx-tag nx-tag-ele">' + esc(g.representative.section) + '</span>' : '') +
      '</div>' +
    '</div>' +
    bodyHtml +
  '</article>';
};

NX._currentRenderContextKey = function (chip, viewMode) {
  const $ = NX.state?.$;
  if (!$) return chip + '|' + viewMode;
  const wd = NX.weekdayFilter();
  return [
    chip,
    viewMode,
    ($('xjtucourses-search')?.value || '').trim(),
    ($('nx-filter-campus')?.value || '').trim(),
    ($('nx-filter-section')?.value || '').trim(),
    ($('nx-filter-conflict')?.value || '').trim(),
    ($('nx-filter-credits')?.value || '').trim(),
    ($('nx-filter-period')?.value || '').trim(),
    ($('nx-filter-avail')?.value || '').trim(),
    ($('nx-sort-by')?.value || '').trim(),
    ($('nx-filter-remark')?.value || '').trim(),
    wd.mode,
    wd.days.join(','),
  ].join('|');
};

NX.renderCourses = function (list, chip) {
  const { state } = NX;
  const listEl = state.$?.('xjtucourses-list');
  if (!listEl) return;

  NX.safeRender('course-list', listEl, () => {
    NX.bindCardDelegation(listEl);

    const deg = state.degradedModules?.['cat:' + chip];
    const catClosed = Boolean(state.enabledCategories && state.enabledCategories[chip] === false);
    const isRealCat = (NX.adapter?.categories || []).some(c => c.code === chip);
    const searchQ = (state.$?.('xjtucourses-search')?.value || '').trim();
    const catMetaInfo = isRealCat ? state.categoryMeta?.[state.batchCode + ':' + state.campusId + ':' + chip] : null;

    if (!list.length) {
      if (catClosed || deg?.kind === 'unavailable') {
        const closedNote = deg?.reason && deg.kind === 'unavailable'
          ? ('当前选课轮次未开放「' + NX.categoryMetaOf(chip).label + '」分类（教务提示：' + deg.reason + '）')
          : ('当前选课轮次未向你开放「' + NX.categoryMetaOf(chip).label + '」分类，可切换其他已开放分类浏览');
        listEl.innerHTML = '<div class="nx-empty">' + NX.esc(closedNote) + '</div>';
        return;
      }
      if (deg) {
        listEl.innerHTML = NX.degradedCardHtml({
          title: '分类「' + NX.categoryMetaOf(chip).label + '」接口暂未完整适配',
          reason: deg.reason,
          retryCat: chip,
        });
        return;
      }
      const hint = chip === 'favorites'
        ? '暂无收藏教学班，点击课程卡片右上角「☆ 收藏」添加'
        : chip === 'pinned'
          ? '暂无关注课程，点击课程卡片上的「📌 关注余量」即可在此集中手动查询'
          : '当前条件下没有匹配的课程，可切换上方分类或清空筛选条件';
      const srvBtn = (searchQ && isRealCat && typeof NX.serverSearchCategory === 'function')
        ? '<div style="margin-top:10px"><button type="button" class="nx-stage-btn is-primary" data-server-search="1">向教务服务端检索「' + NX.esc(searchQ) + '」</button></div>'
        : '';
      listEl.innerHTML = '<div class="nx-empty">' + NX.esc(hint) + srvBtn + '</div>';
      return;
    }

    const ctx = {
      favSet: new Set(state.favorites.keys()),
      stageSet: new Set((state.stageCart || []).map(s => s.id)),
      pinSet: new Set((state.pinnedCourses || []).map(w => w.id)),
    };
    const viewMode = state.listViewMode === 'flat' ? 'flat' : 'grouped';
    const contextKey = NX._currentRenderContextKey(chip, viewMode);
    const sameContext = state._lastRenderContextKey === contextKey;
    const prevScrollTop = sameContext ? listEl.scrollTop : 0;
    const prevCursor = sameContext ? (state._renderCursor || 0) : 0;

    const degBanner = deg
      ? NX.degradedCardHtml({ title: '部分条目已降级跳过', reason: deg.reason, retryCat: chip, compact: true })
      : '';

    let truncBanner = '';
    if (catMetaInfo?.truncated) {
      const isNested = Number(catMetaInfo.rawLoadedCount) > 0 && catMetaInfo.rawLoadedCount < catMetaInfo.loadedCount;
      const countDesc = isNested
        ? ('当前分类共 <b>' + catMetaInfo.totalCount + '</b> 门课程，已礼貌加载前 <b>' + catMetaInfo.rawLoadedCount + '</b> 门（<b>' + catMetaInfo.loadedCount + '</b> 个教学班）')
        : ('当前分类共 <b>' + catMetaInfo.totalCount + '</b> 条，已礼貌加载前 <b>' + catMetaInfo.loadedCount + '</b> 条');
      truncBanner = '<div class="nx-shared-vol-tip" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
        '<span>ℹ ' + countDesc + '；未搜到后面课程时可输入关键词直连教务检索。</span>' +
        '<button type="button" class="nx-stage-btn nx-btn-xs" data-server-search="1">🔍 服务端关键词检索</button>' +
      '</div>';
    }

    let sharedVolBanner = '';
    if (state.isPreselectPhase && NX.isSharedVolunteerCategory?.(chip)) {
      const occItems = NX.getSharedVolunteerOccupancy?.(chip) || [];
      const catLabel = NX.categoryMetaOf(chip).label;
      const occText = occItems.length
        ? ('已占用：' + occItems.map(x => '第' + x.rank + '志愿「' + x.name + '」').join('、') + '，新选本类课程自动顺延后续志愿。')
        : '全分类共用第 1–5 志愿队列（不同公选课依次占用第 1、2、3… 志愿）。';
      sharedVolBanner = '<div class="nx-shared-vol-tip">ℹ <b>' + NX.esc(catLabel) + '共用志愿队列：</b>' + NX.esc(occText) + '</div>';
    }

    state._renderList = list;
    state._renderChip = chip;
    state._renderCtx = ctx;
    state._lastRenderContextKey = contextKey;

    if (viewMode === 'grouped') {
      const groups = NX.groupCoursesByCourse(list, ctx);
      const q = searchQ;
      const forceExpand = Boolean((q && groups.length <= 3) || chip === 'selected' || chip === 'favorites' || chip === 'pinned');
      state._renderGroups = groups;
      state._renderForceExpand = forceExpand;
      // 保留同一列表上下文中的已翻页游标，避免点击展开/暂存/组内筛选后第 41+ 门课原地消失！
      state._renderCursor = Math.min(groups.length, Math.max(prevCursor, NX.GROUP_RENDER_CHUNK));

      const multiGroups = groups.filter(g => !g.singleSection);
      const anyOpen = multiGroups.some(g => state.expandedCourses?.has?.(g.key));
      const toolbar =
        '<div class="nx-list-toolbar">' +
          '<span class="nx-list-summary">共 <b>' + groups.length + '</b> 门课程 · <b>' + list.length + '</b> 个教学班' +
            (groups.length > state._renderCursor ? ('（已显示前 ' + state._renderCursor + ' 门）') : '') + '</span>' +
          '<div class="nx-view-controls">' +
            '<div class="nx-view-seg" role="group" aria-label="列表视图切换">' +
              '<button type="button" class="active" data-view-mode="grouped">按课程分组</button>' +
              '<button type="button" data-view-mode="flat">全部平铺</button>' +
            '</div>' +
            (multiGroups.length > 0 && !forceExpand
              ? '<button type="button" class="nx-mini-link" data-group-all="' + (anyOpen ? 'collapse' : 'expand') + '">' + (anyOpen ? '全部收起' : '全部展开') + '</button>'
              : '') +
          '</div>' +
        '</div>';

      const cards = groups.slice(0, state._renderCursor).map(g => NX.courseGroupHtml(g, ctx, { forceExpand })).join('');
      const moreBtn = groups.length > state._renderCursor
        ? '<button type="button" class="nx-stage-btn" id="nx-load-more" style="align-self:center;margin:6px 0">加载更多课程（剩余 ' + (groups.length - state._renderCursor) + ' 门）</button>'
        : '';
      listEl.innerHTML = degBanner + truncBanner + toolbar + sharedVolBanner + cards + moreBtn;
    } else {
      state._renderGroups = null;
      state._renderCursor = Math.min(list.length, Math.max(prevCursor, NX.RENDER_CHUNK));

      const toolbar =
        '<div class="nx-list-toolbar">' +
          '<span class="nx-list-summary">共匹配 <b>' + list.length + '</b> 个教学班' +
            (list.length > state._renderCursor ? ('（已显示前 ' + state._renderCursor + ' 班）') : '') + '</span>' +
          '<div class="nx-view-controls">' +
            '<div class="nx-view-seg" role="group" aria-label="列表视图切换">' +
              '<button type="button" data-view-mode="grouped">按课程分组</button>' +
              '<button type="button" class="active" data-view-mode="flat">全部平铺</button>' +
            '</div>' +
          '</div>' +
        '</div>';

      const cards = list.slice(0, state._renderCursor).map(c => NX.cardHtml(c, ctx)).join('');
      const moreBtn = list.length > state._renderCursor
        ? '<button type="button" class="nx-stage-btn" id="nx-load-more" style="align-self:center;margin:6px 0">加载更多（剩余 ' + (list.length - state._renderCursor) + ' 班）</button>'
        : '';
      listEl.innerHTML = degBanner + truncBanner + toolbar + sharedVolBanner + cards + moreBtn;
    }

    if (sameContext && prevScrollTop > 0) listEl.scrollTop = prevScrollTop;
    const moreEl = state.$('nx-load-more');
    if (moreEl) moreEl.onclick = () => NX.renderMoreCourses();
  }, { title: '课程列表', retryCat: chip });
};

NX.renderMoreCourses = function () {
  const { state } = NX;
  const listEl = state.$?.('xjtucourses-list');
  if (!listEl) return;

  if (state.listViewMode !== 'flat' && Array.isArray(state._renderGroups)) {
    const nextEnd = Math.min(state._renderGroups.length, state._renderCursor + NX.GROUP_RENDER_CHUNK);
    const chunk = state._renderGroups.slice(state._renderCursor, nextEnd)
      .map(g => NX.courseGroupHtml(g, state._renderCtx, { forceExpand: state._renderForceExpand })).join('');
    state._renderCursor = nextEnd;
    state.$('nx-load-more')?.remove();
    listEl.insertAdjacentHTML('beforeend', chunk);
    if (state._renderCursor < state._renderGroups.length) {
      listEl.insertAdjacentHTML('beforeend', '<button type="button" class="nx-stage-btn" id="nx-load-more" style="align-self:center;margin:6px 0">加载更多课程（剩余 ' + (state._renderGroups.length - state._renderCursor) + ' 门）</button>');
      const b = state.$('nx-load-more');
      if (b) b.onclick = () => NX.renderMoreCourses();
    }
    return;
  }

  if (!state._renderList) return;
  const nextEnd = Math.min(state._renderList.length, state._renderCursor + NX.RENDER_CHUNK);
  const chunk = state._renderList.slice(state._renderCursor, nextEnd).map(c => NX.cardHtml(c, state._renderCtx)).join('');
  state._renderCursor = nextEnd;
  state.$('nx-load-more')?.remove();
  listEl.insertAdjacentHTML('beforeend', chunk);
  if (state._renderCursor < state._renderList.length) {
    listEl.insertAdjacentHTML('beforeend', '<button type="button" class="nx-stage-btn" id="nx-load-more" style="align-self:center;margin:6px 0">加载更多（剩余 ' + (state._renderList.length - state._renderCursor) + ' 班）</button>');
    const b = state.$('nx-load-more');
    if (b) b.onclick = () => NX.renderMoreCourses();
  }
};

NX.syncViewModeForSort = function (sortBy) {
  const s = String(sortBy || '').trim();
  const isSectionSort = s === 'rem_desc' || s === 'ratio_asc';
  if (isSectionSort) {
    if (NX.state.listViewMode !== 'flat') {
      NX.state.listViewMode = 'flat';
      NX.state._autoFlatFromSort = true;
      return { changed: true, mode: 'flat', reason: 'section_sort' };
    }
    return { changed: false, mode: 'flat' };
  }
  if (NX.state._autoFlatFromSort) {
    NX.state._autoFlatFromSort = false;
    NX.state.listViewMode = 'grouped';
    return { changed: true, mode: 'grouped', reason: 'sort_reset' };
  }
  return { changed: false, mode: NX.state.listViewMode };
};

NX.bindCardDelegation = function (listEl) {
  if (!listEl || listEl.dataset.nxDelegated) return;
  listEl.dataset.nxDelegated = '1';

  listEl.addEventListener('change', ev => {
    const gfInput = ev.target.closest?.('[data-gf-key]');
    if (!gfInput) return;
    const key = gfInput.dataset.gfKey;
    const type = gfInput.dataset.gfType;
    if (!key || !type) return;
    NX.state.groupFilters = NX.state.groupFilters || {};
    NX.state.groupFilters[key] = { ...(NX.state.groupFilters[key] || {}), [type]: Boolean(gfInput.checked) };
    if (NX.state._renderList) NX.renderCourses(NX.state._renderList, NX.state._renderChip);
  });

  // 预取并在原位更新 <option> 属性，避免弹出原生下拉菜单瞬间重写 innerHTML 导致闪关或跳变
  const syncVolSelect = async selEl => {
    if (!selEl || !NX.state.isPreselectPhase) return;
    const id = selEl.dataset.id;
    const course = NX.getCourseById(id);
    if (!course) return;
    await NX.ensureCourseVolunteerOptions?.(course);
    if (!selEl.isConnected) return;
    const opts = NX.getCourseVolunteerOptions ? NX.getCourseVolunteerOptions(course) : [];
    if (!opts.length) return;
    const optMap = new Map(opts.map(o => [String(o.grade), o]));
    let selectedIsDisabled = false;
    for (const optEl of Array.from(selEl.options || [])) {
      const info = optMap.get(String(optEl.value));
      if (!info) continue;
      optEl.disabled = Boolean(info.disabled);
      const nextText = info.name + (info.reason ? (' (' + info.reason + ')') : '');
      if (optEl.textContent !== nextText) optEl.textContent = nextText;
      if (optEl.selected && optEl.disabled) selectedIsDisabled = true;
    }
    if (selectedIsDisabled) {
      const firstAvail = opts.find(o => !o.disabled);
      if (firstAvail) selEl.value = firstAvail.grade;
    }
  };
  let volHoverTimer = 0;
  let volHoverTarget = null;
  const cancelVolHover = () => {
    if (volHoverTimer) { clearTimeout(volHoverTimer); volHoverTimer = 0; }
    volHoverTarget = null;
  };
  listEl.addEventListener('mouseover', ev => {
    const sel = ev.target.closest?.('.nx-card-vol-sel');
    if (!sel || sel === volHoverTarget) return;
    cancelVolHover();
    if (sel.dataset.volPrefetched) return;
    volHoverTarget = sel;
    volHoverTimer = setTimeout(() => {
      volHoverTimer = 0;
      if (!sel.isConnected || volHoverTarget !== sel) return;
      sel.dataset.volPrefetched = '1';
      syncVolSelect(sel);
    }, 280);
  });
  listEl.addEventListener('mouseout', ev => {
    if (!volHoverTarget) return;
    const sel = ev.target.closest?.('.nx-card-vol-sel');
    if (sel && sel === volHoverTarget && !sel.contains(ev.relatedTarget)) {
      cancelVolHover();
    }
  });
  listEl.addEventListener('focusin', ev => {
    const sel = ev.target.closest?.('.nx-card-vol-sel');
    if (sel) {
      cancelVolHover();
      sel.dataset.volPrefetched = '1';
      syncVolSelect(sel);
    }
  });

  listEl.addEventListener('click', async ev => {
    const srvSearchBtn = ev.target.closest?.('[data-server-search]');
    if (srvSearchBtn) {
      const q = (NX.state.$?.('xjtucourses-search')?.value || '').trim();
      const chip = NX.state._renderChip || NX.state.activeCategory;
      if (!q) {
        NX.showXkResult({ ok: false, msg: '请先在上方搜索框输入课名、教师或课号关键词，再点击服务端检索' });
        NX.state.$?.('xjtucourses-search')?.focus();
        return;
      }
      await NX.serverSearchCategory?.(chip, q);
      return;
    }

    const vmBtn = ev.target.closest?.('[data-view-mode]');
    if (vmBtn) {
      const nextMode = vmBtn.dataset.viewMode === 'flat' ? 'flat' : 'grouped';
      NX.state._autoFlatFromSort = false;
      if (NX.state.listViewMode !== nextMode) {
        NX.state.listViewMode = nextMode;
        NX.store?.set?.('viewMode', nextMode).catch?.(() => {});
        if (NX.state._renderList) NX.renderCourses(NX.state._renderList, NX.state._renderChip);
      }
      return;
    }

    const allBtn = ev.target.closest?.('[data-group-all]');
    if (allBtn) {
      const act = allBtn.dataset.groupAll;
      NX.state.expandedCourses = NX.state.expandedCourses || new Set();
      if (act === 'collapse') {
        NX.state.expandedCourses.clear();
      } else {
        for (const g of NX.state._renderGroups || []) {
          if (!g.singleSection) NX.state.expandedCourses.add(g.key);
        }
      }
      if (NX.state._renderList) NX.renderCourses(NX.state._renderList, NX.state._renderChip);
      return;
    }

    const btn = ev.target.closest('[data-act]');
    if (btn) {
      ev.stopPropagation();
      const act = btn.dataset.act;
      const id = btn.dataset.id;
      const course = NX.getCourseById(id) || NX.state.favorites.get(id) || (NX.state.pinnedCourses || []).find(w => w.id === id);
      if (!course) return;
      const adapter = NX.getAdapter();

      if (act === 'detail') {
        NX.showCourseModal(course);
      } else if (act === 'fav') {
        const nowSaved = !NX.state.favorites.has(id);
        await NX.setFavorite(course, nowSaved);
        btn.setAttribute('aria-pressed', String(nowSaved));
        btn.textContent = btn.classList.contains('nx-btn-xs') ? (nowSaved ? '★' : '☆') : (nowSaved ? '★ 已收藏' : '☆ 收藏');
        if (NX.state.shadow?.querySelector('.nx-chip.on')?.dataset.f === 'favorites') NX.filterCourses();
      } else if (act === 'stage') {
        if (NX.state.stageCart.some(s => s.id === id)) {
          await NX.removeFromStage(id);
          NX.showXkResult({ ok: true, msg: '已从暂存箱移除：' + course.name });
        } else {
          const volSel = btn.closest('.nx-card, .nx-sec-row')?.querySelector('.nx-card-vol-sel');
          await NX.addToStage(course, volSel ? volSel.value : undefined);
        }
      } else if (act === 'pin') {
        if (NX.state.pinnedCourses.some(w => w.id === id)) {
          await NX.unpinCourse(id);
          NX.showXkResult({ ok: true, msg: '已移出关注清单：' + course.name });
        } else {
          await NX.pinCourseForCheck(course);
        }
      } else if (act === 'cap') {
        btn.disabled = true;
        const oldTxt = btn.textContent;
        btn.textContent = '查询中…';
        try {
          const res = await NX.checkSingleCourseCapacity(course);
          if (res) {
            const fresh = NX.getCourseById(course.id) || course;
            const occ = NX.occupancyOf(fresh);
            const p1 = NX.state.isPreselectPhase ? NX.calcProb(fresh, 1) : null;
            const msg = occ.isVolunteerBased
              ? (course.name + ' · 第一志愿已报 ' + occ.applied + '/' + occ.cap + (p1 && p1.prob >= 0 ? ('（1志中签 ' + p1.label + '）') : ''))
              : (course.name + ' 当前余量：' + occ.remaining + '/' + occ.cap);
            NX.showXkResult({ ok: true, msg });
          } else {
            NX.showXkResult({ ok: false, msg: '实时余量接口返回结构与预期不符，已降级保留列表余量' });
          }
          NX.filterCourses();
          NX.renderPinnedPanel?.();
          NX.renderVolunteerList?.();
        } catch (e) {
          NX.setModuleDegraded?.('capacity', { module: 'capacity', kind: 'network', reason: e.message || '余量查询失败' });
          NX.showXkResult({ ok: false, msg: e.message || '查询余量失败（已降级，不影响排课）' });
          btn.disabled = false;
          btn.textContent = oldTxt;
          NX.renderPinnedPanel?.();
        }
      } else if (act === 'select') {
        if (NX.isReadOnly()) { NX.showXkResult({ ok: false, msg: NX.READ_ONLY_MSG }); return; }
        const volSel = btn.closest('.nx-card, .nx-sec-row')?.querySelector('.nx-card-vol-sel');
        if (NX.state.isPreselectPhase && volSel) {
          const hasEnabledOpt = Array.from(volSel.options || []).some(o => !o.disabled);
          if (!hasEnabledOpt) {
            NX.showXkResult({ ok: false, msg: '当前可选志愿档位已全部占满，请先退选 1 门已选课程后再填报' });
            return;
          }
        }
        const parsedVol = volSel ? parseInt(volSel.value, 10) : 1;
        const vol = Number.isInteger(parsedVol) && parsedVol >= 1 && parsedVol <= 5 ? parsedVol : 1;
        btn.disabled = true;
        const oldText = btn.textContent;
        btn.textContent = '提交中…';
        const res = await adapter.selectCourse(course, vol);
        if (res.ok) {
          course.selected = true;
          if (NX.state.isPreselectPhase) course.selectedRank = vol;
          const poolC = NX.getCourseById(course.id);
          if (poolC && poolC !== course) {
            poolC.selected = true;
            if (NX.state.isPreselectPhase) poolC.selectedRank = vol;
          }
          if (res.postCapacity) {
            const pc = res.postCapacity;
            for (const target of [course, poolC]) {
              if (!target) continue;
              target.capacity = pc.capacity;
              target.enrolled = pc.enrolled;
              target.remaining = pc.remaining;
              target.isFull = pc.remaining <= 0;
              target.available = pc.remaining > 0;
              if (pc.volunteers) target.volunteers = pc.volunteers;
            }
          }
          await NX.refreshSelected({ justSelected: { id: course.id, rank: NX.state.isPreselectPhase ? vol : null } }).catch(() => {});
          const hiddenAsBackup = NX.state.isPreselectPhase && NX.state.ttPrimaryOnly !== false &&
            (NX.state.allCourses || []).some(other =>
              other.selected && other.id !== course.id && other.courseCode && other.courseCode === course.courseCode &&
              (Number(other.selectedRank) || 99) < vol
            );
          NX.showXkResult(hiddenAsBackup
            ? { ok: true, msg: (res.msg || '添加选课志愿成功') + '（已归入课表主志愿备选，点左上角「全部志愿」可展开查看）' }
            : res);
          if (!res.postCapacity) {
            NX.checkSingleCourseCapacity(course).then(() => { NX.filterCourses(); NX.renderVolunteerList?.(); }).catch(() => {});
          }
        } else {
          NX.showXkResult(res);
          btn.disabled = false;
          btn.textContent = oldText;
          if (res.uncertain) {
            NX.refreshSelected({ forceFallbackSync: true, bypassCache: true }).catch(() => {});
          }
        }
      } else if (act === 'drop') {
        if (NX.isReadOnly()) { NX.showXkResult({ ok: false, msg: NX.READ_ONLY_MSG }); return; }
        const ok = await NX.confirmDrop(course);
        if (!ok) return;
        btn.disabled = true;
        btn.textContent = '退选中…';
        const res = await adapter.dropCourse(course);
        NX.showXkResult(res);
        if (res.ok) {
          course.selected = false;
          course.selectedRank = null;
          const poolC = NX.getCourseById(course.id);
          if (poolC && poolC !== course) {
            poolC.selected = false;
            poolC.selectedRank = null;
          }
          if (res.postCapacity) {
            const pc = res.postCapacity;
            for (const target of [course, poolC]) {
              if (!target) continue;
              target.capacity = pc.capacity;
              target.enrolled = pc.enrolled;
              target.remaining = pc.remaining;
              target.isFull = pc.remaining <= 0;
              target.available = pc.remaining > 0;
              if (pc.volunteers) target.volunteers = pc.volunteers;
            }
          }
          NX.invalidatePreview();
          await NX.refreshSelected({ justDroppedId: course.id }).catch(() => {
            NX.filterCourses();
            NX.renderPreviewTT(NX.getPreviewCourses());
            NX.updateStudioStats();
          });
          if (!res.postCapacity) {
            NX.checkSingleCourseCapacity(course).then(() => { NX.filterCourses(); NX.renderVolunteerList?.(); }).catch(() => {});
          }
        } else {
          btn.disabled = false;
          btn.textContent = '退选';
          if (res.uncertain) {
            NX.refreshSelected({ forceFallbackSync: true, bypassCache: true }).catch(() => {});
          }
        }
      }
      return;
    }

    const toggleEl = ev.target.closest?.('[data-toggle-group]');
    if (toggleEl) {
      const key = toggleEl.dataset.toggleGroup;
      if (!key) return;
      NX.state.expandedCourses = NX.state.expandedCourses || new Set();
      if (NX.state.expandedCourses.has(key)) NX.state.expandedCourses.delete(key);
      else NX.state.expandedCourses.add(key);
      if (NX.state._renderList) NX.renderCourses(NX.state._renderList, NX.state._renderChip);
    }
  });
};

NX.jumpToCourse = function (id, courseName) {
  const { state } = NX;
  const $ = state.$;
  if (!$) return;
  const course = NX.getCourseById(id);
  const pulseTarget = () => {
    const targetEl = state.shadow.querySelector('.nx-card[data-id="' + CSS.escape(id) + '"], .nx-sec-row[data-id="' + CSS.escape(id) + '"]');
    if (!targetEl) return false;
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    targetEl.classList.remove('nx-jump-target');
    void targetEl.offsetWidth;
    targetEl.classList.add('nx-jump-target');
    return true;
  };

  // 若目标课程已在当前筛选结果中，直接展开对应分组并定位，不粗暴清空用户现有的搜索与筛选条件
  const inCurrentList = Array.isArray(state._lastFiltered) && state._lastFiltered.some(c => c.id === id);
  if (course && inCurrentList) {
    const gKey = NX.courseGroupKey(course);
    state.expandedCourses = state.expandedCourses || new Set();
    state.expandedCourses.add(gKey);
    if (state.groupFilters?.[gKey]) delete state.groupFilters[gKey];
    if (state.listViewMode !== 'flat' && Array.isArray(state._renderGroups)) {
      const gIdx = state._renderGroups.findIndex(g => g.key === gKey);
      if (gIdx >= 0 && gIdx >= (state._renderCursor || 0)) state._renderCursor = gIdx + 5;
    } else if (Array.isArray(state._renderList)) {
      const cIdx = state._renderList.findIndex(c => c.id === id);
      if (cIdx >= 0 && cIdx >= (state._renderCursor || 0)) state._renderCursor = cIdx + 5;
    }
    NX.renderCourses(state._renderList || state._lastFiltered, state._renderChip);
    if (pulseTarget()) return;
  }

  // 目标不在当前筛选视图内时，才切到对应分类并定位
  const targetChip = course?.category || 'ALL';
  state.shadow.querySelectorAll('.nx-chip').forEach(c => c.classList.toggle('on', c.dataset.f === targetChip));
  state.activeCategory = targetChip;
  const secSel = $('nx-filter-section');
  if (secSel && secSel.value && course?.section !== secSel.value) secSel.value = '';
  const confSel = $('nx-filter-conflict');
  if (confSel && confSel.value) confSel.value = '';
  if (course) {
    const gKey = NX.courseGroupKey(course);
    state.expandedCourses = state.expandedCourses || new Set();
    state.expandedCourses.add(gKey);
    if (state.groupFilters?.[gKey]) delete state.groupFilters[gKey];
  }
  const search = $('xjtucourses-search');
  if (search) search.value = course?.courseCode || courseName || '';
  NX.updateSearchClear?.();
  NX.filterCourses();
  pulseTarget();
};

// ─── Dynamic Timeline Timetable Preview ───────────────────────
NX.renderPreviewTT = function (coursesInput, label) {
  const { state, esc } = NX;
  const $ = state.$;
  if (!$) return;
  const container = $('xjtucourses-preview-tt');
  if (!container) return;

  NX.safeRender('timetable', container, () => {
    const rawCourses = Array.isArray(coursesInput) ? coursesInput : NX.getPreviewCourses();
    const displayInfo = NX.getTimetableDisplayCourses(rawCourses);
    const courses = displayInfo.courses;
    const mode = state.previewMode || 'selected';
    const season = state.season || 'winter';
    const hideWeekends = Boolean($('nx-pv-hide-weekends')?.checked);
    const daysShown = hideWeekends ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 7];

    $('nx-pv-mode-selected')?.classList.toggle('active', mode === 'selected');
    $('nx-pv-mode-stage')?.classList.toggle('active', mode === 'stage');
    $('nx-pv-mode-draft')?.classList.toggle('active', mode === 'draft');
    const resetBtn = $('xjtucourses-preview-reset');
    if (resetBtn) resetBtn.style.display = mode !== 'selected' ? '' : 'none';
    const infoEl = $('xjtucourses-preview-info');
    if (infoEl && label) {
      infoEl.textContent = label;
      infoEl.style.display = mode !== 'selected' ? 'inline-flex' : 'none';
    }
    const volSeg = $('nx-pv-vol-seg');
    if (volSeg) {
      volSeg.style.display = displayInfo.hasMultiVol ? '' : 'none';
      $('nx-pv-vol-primary')?.classList.toggle('active', displayInfo.isPrimaryOnly);
      $('nx-pv-vol-all')?.classList.toggle('active', !displayInfo.isPrimaryOnly);
    }
    const sumEl = $('nx-pv-summary');
    if (sumEl) sumEl.textContent = NX.formatCourseLoadText(rawCourses);

    const conflicts = NX.detectConflicts(courses);
    const campWarns = NX.detectCrossCampusWarnings(courses);
    const pill = $('nx-pv-conflict-pill');
    if (pill) {
      if (conflicts.length) {
        pill.className = 'nx-conflict-pill is-err';
        pill.textContent = '⚠ ' + conflicts.length + ' 处时间冲突';
        pill.title = conflicts.map(c => c.day + ' ' + c.slot + '：' + c.a + ' ↔ ' + c.b).join('\n');
      } else if (campWarns.length) {
        pill.className = 'nx-conflict-pill is-warn';
        pill.textContent = '🚌 ' + campWarns.length + ' 处跨校区预警';
        pill.title = campWarns.map(w => w.day + ' ' + w.slotA + '→' + w.slotB + '：' + w.a + '(' + w.campusA + ') → ' + w.b + '(' + w.campusB + ') 仅隔 ' + w.gapMin + ' 分钟').join('\n');
      } else {
        pill.className = 'nx-conflict-pill is-ok';
        pill.textContent = '无时间冲突';
        pill.title = '';
      }
    }

    const selDeg = mode === 'selected' ? state.degradedModules?.selected : null;
    const degNoticeHtml = selDeg
      ? NX.degradedCardHtml({ title: '已选课表接口返回异常（已安全降级）', reason: selDeg.reason, compact: true })
      : '';

    const allItems = courses.concat(state.manualEvents || []);
    const blocks = [];
    const unscheduled = [];
    const isBlockConflicting = (courseObj, blk) => conflicts.some(cf => {
      const matchCourse = cf.idA || cf.idB
        ? (cf.idA === courseObj.id || cf.idB === courseObj.id)
        : (cf.a === (courseObj.name || courseObj.courseCode) || cf.b === (courseObj.name || courseObj.courseCode));
      if (!matchCourse) return false;
      if (cf.dayNum != null && cf.dayNum !== blk.day) return false;
      if (cf.begin != null && cf.end != null) return blk.begin < cf.end && cf.begin < blk.end;
      return true;
    });

    const activeCampuses = new Map();
    for (const c of allItems) {
      const ranges = NX.scheduleRanges(c, season);
      if (!ranges.length) { if (!c.manual) unscheduled.push(c); continue; }
      if (!c.manual) {
        const cpStyle = NX.campusStyleOf(c.campusId || c.campusName);
        if (cpStyle?.name) activeCampuses.set(cpStyle.name, cpStyle);
      }
      for (const r of ranges) {
        if (!daysShown.includes(r.day)) continue;
        blocks.push({ course: c, ...r });
      }
    }

    if (!blocks.length && !unscheduled.length) {
      container.innerHTML = degNoticeHtml + '<div class="nx-pv-empty">暂无排课数据，可在左侧选课或加入暂存箱预览周课表</div>';
      return;
    }

    let minStart = 480;
    let maxEnd = season === 'summer' ? 1350 : 1320;
    for (const b of blocks) {
      if (b.begin < minStart) minStart = Math.floor(b.begin / 30) * 30;
      if (b.end > maxEnd) maxEnd = Math.ceil(b.end / 30) * 30;
    }
    const pxPerMin = 0.68;
    const totalHeight = Math.round((maxEnd - minStart) * pxPerMin);

    const byDay = new Map(daysShown.map(d => [d, []]));
    for (const b of blocks) byDay.get(b.day)?.push(b);

    const placed = [];
    for (const list of byDay.values()) {
      list.sort((a, b) => a.begin - b.begin || a.end - b.end);
      const clusters = [];
      let cur = null;
      for (const item of list) {
        if (!cur || item.begin >= cur.maxEnd) { cur = { items: [item], maxEnd: item.end }; clusters.push(cur); }
        else { cur.items.push(item); cur.maxEnd = Math.max(cur.maxEnd, item.end); }
      }
      for (const cl of clusters) {
        const laneEnds = [];
        for (const item of cl.items) {
          let lane = laneEnds.findIndex(end => end <= item.begin);
          if (lane < 0) { lane = laneEnds.length; laneEnds.push(item.end); }
          else laneEnds[lane] = item.end;
          item._lane = lane;
        }
        for (const item of cl.items) { item._lanes = laneEnds.length; placed.push(item); }
      }
    }

    const todayDow = (new Date().getDay() + 6) % 7 + 1;
    const colW = 100 / daysShown.length;
    const dayHeaders = daysShown.map(d =>
      '<div class="nx-pv-day-cell' + (d === todayDow ? ' is-today' : '') + '">' + NX.dayLabel(d) + '</div>'
    ).join('');

    const tickMarks = NX.adapter?.getPeriodTicks
      ? NX.adapter.getPeriodTicks(season)
      : [{ min: 480, label: '08:00' }, { min: 600, label: '10:00' }, { min: 840, label: '14:00' }, { min: 960, label: '16:00' }, { min: 1140, label: '19:00' }];

    const gutterHtml = tickMarks.map(t =>
      '<div class="nx-pv-gutter-label" style="top:' + Math.max(0, Math.round((t.min - minStart) * pxPerMin) - 6) + 'px">' + t.label + '</div>'
    ).join('');
    const hlinesHtml = tickMarks.map(t =>
      '<div class="nx-pv-hline" style="top:' + Math.round((t.min - minStart) * pxPerMin) + 'px"></div>'
    ).join('');
    const colsHtml = daysShown.map((d, i) =>
      '<div class="nx-pv-col' + (d === todayDow ? ' is-today' : '') + '" style="left:' + (i * colW) + '%;width:' + colW + '%"></div>'
    ).join('');

    const blocksHtml = placed.map(b => {
      const c = b.course;
      const dayIdx = daysShown.indexOf(b.day);
      const top = Math.round((b.begin - minStart) * pxPerMin);
      const height = Math.max(26, Math.round((b.end - b.begin) * pxPerMin) - 2);
      const laneW = colW / b._lanes;
      const left = dayIdx * colW + b._lane * laneW;
      const isConf = isBlockConflicting(c, b);
      const isCampWarn = NX.isBlockCrossCampusWarn ? NX.isBlockCrossCampusWarn(c, b, campWarns) : false;
      const isCompact = height < 44;
      const cpStyle = !c.manual ? NX.campusStyleOf(b.campusId || c.campusId || b.campusName || c.campusName) : null;

      let styleBg = '';
      let toneAttr = '';
      let statusBadge = '';
      if (c.manual) {
        statusBadge = NX.formatClock(b.begin) + '-' + NX.formatClock(b.end);
      } else if (mode === 'stage' || mode === 'draft') {
        if (state.isPreselectPhase) {
          const p = NX.calcProb(c, c.selectedRank || 1);
          if (p.prob >= 0.8) toneAttr = ' data-tone="success"';
          else if (p.prob >= 0.5) toneAttr = ' data-tone="warning"';
          else if (p.prob >= 0) toneAttr = ' data-tone="error"';
          else styleBg = 'background:' + NX.pvColorOf(c.name) + ';';
          statusBadge = (c.selectedRank ? (c.selectedRank + '志愿 ') : '') + (p.prob >= 0 ? p.label : '');
        } else {
          const occ = NX.occupancyOf(c);
          if (c.selected) { toneAttr = ' data-tone="success"'; statusBadge = '已选'; }
          else if (occ.cap > 0 && occ.remaining > 0) { styleBg = 'background:' + NX.pvColorOf(c.name) + ';'; statusBadge = '余' + occ.remaining; }
          else if (occ.cap > 0) { toneAttr = ' data-tone="error"'; statusBadge = '已满'; }
          else { styleBg = 'background:' + NX.pvColorOf(c.name) + ';'; }
        }
      } else {
        styleBg = 'background:' + NX.pvColorOf(c.name) + ';';
        statusBadge = state.isPreselectPhase && c.selectedRank ? ('第' + c.selectedRank + '志愿') : (b.slot || '');
      }
      if (!c.manual && c._backupCount > 0) {
        statusBadge = (statusBadge ? (statusBadge + ' ') : '') + '(+' + c._backupCount + '备选)';
      }

      const cpBarStyle = cpStyle?.color ? ('--nx-cp-bar:' + cpStyle.color + ';') : '';
      const cpChipHtml = cpStyle?.short ? '<span class="nx-pv-block-cp">' + esc(cpStyle.short) + '</span>' : '';
      const showRemoveBtn = c.manual || mode === 'stage' || mode === 'draft' || !NX.isReadOnly();
      const sub = [c.teacher, b.location || c.location, b.weekText].filter(Boolean).join(' · ');
      const backupTip = c._backupCount > 0 && Array.isArray(c._allSections)
        ? ('含 ' + c._backupCount + ' 个备选志愿：' + c._allSections.slice(1).map(x => '第' + (x.selectedRank || '?') + '志愿 ' + (x.teacher || '待定')).join(' / '))
        : '';
      const titleTip = [c.name, c.teacher, b.weekText, b.slot, b.location || c.location, c.campusName, backupTip].filter(Boolean).join(' | ');
      return '<div class="nx-tta-b' + (c.manual ? ' is-manual' : ' has-campus-bar') + (isConf ? ' is-conflict' : '') + (isCampWarn ? ' is-campus-warn' : '') + (isCompact ? ' is-compact' : '') + '"' +
        toneAttr +
        ' data-pv-id="' + esc(c.id || '') + '" data-pv-manual="' + (c.manual ? '1' : '0') + '"' +
        ' title="' + esc(titleTip) + '"' +
        ' style="top:' + top + 'px;height:' + height + 'px;left:calc(' + left.toFixed(3) + '% + 2px);width:calc(' + laneW.toFixed(3) + '% - 4px);' + styleBg + cpBarStyle + '">' +
        '<div class="nx-pv-block-head"><div class="nx-pv-block-title">' + esc(c.name) + '</div>' + cpChipHtml + '</div>' +
        (statusBadge ? '<div class="nx-pv-block-status">' + esc(statusBadge) + '</div>' : '') +
        (!isCompact && sub ? '<div class="nx-pv-block-sub">' + esc(sub) + '</div>' : '') +
        (showRemoveBtn ? '<span class="nx-tta-x" data-pv-rm="' + esc(c.id || '') + '" data-pv-manual="' + (c.manual ? '1' : '0') + '" title="移除">✕</span>' : '') +
      '</div>';
    }).join('');

    const legendItems = activeCampuses.size > 0
      ? Array.from(activeCampuses.values())
      : Object.values(NX.adapter?.campusThemes || {});
    const campusLegendHtml = legendItems.length
      ? '<div class="nx-campus-legend"><span class="nx-pv-strip-lbl">校区色标：</span>' +
        legendItems.map(cp => NX.campusBadgeHtml(cp.code || cp.name, { mini: true })).join('') +
        '</div>'
      : '';

    const commuteBannerHtml = campWarns.length
      ? '<div class="nx-pv-commute-banner' + (campWarns.some(w => w.severity === 'high') ? ' is-high' : '') + '">' +
        '<div class="nx-pv-commute-title">' +
          (campWarns.some(w => w.severity === 'high') ? '🚨 跨校区通勤高风险预警' : '🚌 跨校区紧邻排课预警') +
          '<span>（同一天相邻/紧邻节次跨校区，建议调整班次）</span>' +
        '</div>' +
        '<div class="nx-pv-commute-list">' +
          campWarns.map(w =>
            '<div class="nx-pv-commute-item">' +
              '<b>' + esc(w.day) + '</b> ' +
              esc(w.slotA + '「' + w.a + '」') + NX.campusBadgeHtml(w.campusA, { short: true, mini: true }) +
              ' → ' +
              esc(w.slotB + '「' + w.b + '」') + NX.campusBadgeHtml(w.campusB, { short: true, mini: true }) +
              ' <span class="nx-commute-gap">仅隔 ' + w.gapMin + ' 分钟 · ' + esc(w.routeLabel || '') + '</span>' +
            '</div>'
          ).join('') +
        '</div></div>'
      : '';

    const undetStrip = unscheduled.length
      ? '<div class="nx-pv-strip"><span class="nx-pv-strip-lbl">时间未定：</span>' +
        unscheduled.map(c => '<button type="button" class="nx-tt-undet" data-pv-jump="' + esc(c.id) + '">' + esc(c.name) + ' <i>' + esc(c.teacher || '') + '</i></button>').join('') +
        '</div>'
      : '';
    const manualStrip = (state.manualEvents || []).length
      ? '<div class="nx-pv-strip"><span class="nx-pv-strip-lbl">自定义占用：</span>' +
        state.manualEvents.map(e => '<button type="button" class="nx-manual-chip" data-manual-rm="' + esc(e.id) + '" title="点击删除">' + esc(e.name + ' · ' + NX.dayLabel(e.day) + ' ' + e.begin + '-' + e.end) + ' ✕</button>').join('') +
        '</div>'
      : '';

    container.innerHTML =
      degNoticeHtml +
      commuteBannerHtml +
      campusLegendHtml +
      '<div class="nx-pv-board">' +
        '<div class="nx-pv-weekdays"><div class="nx-pv-head-gutter"></div><div class="nx-pv-day-strip">' + dayHeaders + '</div></div>' +
        '<div class="nx-pv-body">' +
          '<div class="nx-pv-gutter" style="height:' + totalHeight + 'px">' + gutterHtml + '</div>' +
          '<div class="nx-pv-canvas" style="height:' + totalHeight + 'px">' + colsHtml + hlinesHtml + blocksHtml + '</div>' +
        '</div>' +
      '</div>' + undetStrip + manualStrip;

    container.querySelectorAll('[data-pv-rm]').forEach(btn => {
      btn.onclick = async e => {
        e.stopPropagation();
        const id = btn.dataset.pvRm;
        if (btn.dataset.pvManual === '1') { await NX.removeManualEvent(id); return; }
        if (mode === 'stage') {
          await NX.removeFromStage(id);
        } else if (mode === 'draft' && state.previewDraftIdx >= 0) {
          const d = state.savedDrafts[state.previewDraftIdx];
          if (d) {
            d.courses = d.courses.filter(x => x.id !== id);
            await NX.saveScoped('drafts', state.savedDrafts);
            NX.invalidatePreview();
            NX.renderDrafts();
            NX.renderPreviewTT(d.courses, '草稿「' + d.name + '」');
          }
        } else {
          if (NX.isReadOnly()) { NX.showXkResult({ ok: false, msg: NX.READ_ONLY_MSG }); return; }
          const c = NX.getCourseById(id);
          if (!c) return;
          const ok = await NX.confirmDrop(c);
          if (!ok) return;
          const res = await NX.getAdapter().dropCourse(c);
          NX.showXkResult(res);
          if (res.ok) {
            c.selected = false;
            c.selectedRank = null;
            await NX.refreshSelected({ justDroppedId: c.id });
          } else if (res.uncertain) {
            await NX.refreshSelected({ forceFallbackSync: true, bypassCache: true }).catch(() => {});
          }
        }
      };
    });
    container.querySelectorAll('.nx-tta-b[data-pv-manual="0"]').forEach(blk => {
      blk.onclick = () => {
        const id = blk.dataset.pvId;
        NX.jumpToCourse(id, NX.getCourseById(id)?.name || '');
      };
    });
    container.querySelectorAll('[data-pv-jump]').forEach(btn => { btn.onclick = () => NX.jumpToCourse(btn.dataset.pvJump, ''); });
    container.querySelectorAll('[data-manual-rm]').forEach(btn => { btn.onclick = () => NX.removeManualEvent(btn.dataset.manualRm); });
  }, { title: '周课表预览' });
};

// ─── Volunteer Optimizer Board ────────────────────────────────
NX.renderVolunteerList = function () {
  const { state, esc } = NX;
  const $ = state.$;
  const listEl = $?.('nx-volunteer-list');
  const cntEl = $?.('nx-volunteer-count');
  const volCard = $?.('nx-vol-card');
  if (!listEl) return;

  NX.safeRender('volunteer', listEl, () => {
    const selected = (state.allCourses || []).filter(c => c.selected);
    if (cntEl) cntEl.textContent = selected.length ? (selected.length + ' 个已选教学班') : '';
    if (volCard) volCard.style.order = state.isPreselectPhase ? '0' : '2';

    if (!state.isPreselectPhase) {
      listEl.innerHTML = '<div class="nx-vol-empty-all">当前轮次为「即选即得」模式（无需分配志愿序号）。切换至预选轮次后自动启用多志愿概率分析与优化建议。</div>';
      return;
    }
    if (!selected.length) {
      listEl.innerHTML = '<div class="nx-vol-empty-all">暂无已选预选课程，填报志愿后将自动计算综合中签率与最优排序建议。</div>';
      return;
    }

    const plan = NX.volunteerPlan(selected);
    const canChgVol = NX.canChangeVolunteer();
    const volBlockTip = NX.isReadOnly() ? NX.READ_ONLY_MSG : NX.CHANGE_VOL_LOCK_MSG;
    let summaryHtml = '';
    if (plan.current != null) {
      const improved = plan.changes.length > 0;
      let curLabel;
      let bestLabel;
      if (plan.hasSharedPool && plan.sharedSummary) {
        const sh = plan.sharedSummary;
        const estTag = plan.hasEstimated ? '（参考）' : '';
        if (plan.nonSharedCurrent == null) {
          curLabel = '共用队列期望中签 ' + sh.curExp.toFixed(1) + '/' + sh.count + ' 门' + estTag;
          bestLabel = improved
            ? ('调整后约 ' + sh.bestExp.toFixed(1) + ' 门（更优）')
            : '当前排序已较优';
        } else {
          const nsCur = plan.hasEstimated
            ? ('主修/方案：' + NX.formatProbBand(plan.nonSharedCurrent))
            : ('主修/方案全中 ' + NX.formatJointProb(plan.nonSharedCurrent));
          curLabel = nsCur + ' · 公选期望 ' + sh.curExp.toFixed(1) + ' 门';
          if (improved) {
            const bestParts = [];
            if (plan.nonSharedBest != null && plan.nonSharedBest > plan.nonSharedCurrent + 1e-6) {
              bestParts.push(plan.hasEstimated ? '主修/方案更优' : ('主修/方案全中 ' + NX.formatJointProb(plan.nonSharedBest)));
            }
            if (sh.bestExp > sh.curExp + 1e-6) {
              bestParts.push('公选约 ' + sh.bestExp.toFixed(1) + ' 门');
            }
            bestLabel = bestParts.length ? ('调整后 ' + bestParts.join(' · ')) : '调整后预期更优';
          } else {
            bestLabel = '当前排序已较优';
          }
        }
      } else {
        curLabel = plan.hasEstimated ? ('综合评估：' + NX.formatProbBand(plan.current)) : ('当前全中概率 ' + NX.formatJointProb(plan.current));
        bestLabel = plan.hasEstimated
          ? (improved ? ('调整后预期更优（参考）') : '当前排序已较优')
          : ('最优配比 ' + NX.formatJointProb(plan.best));
      }
      summaryHtml =
        '<details class="nx-mix"' + (improved ? ' open' : '') + '>' +
          '<summary>' +
            '<span><strong>' + esc(curLabel) + '</strong></span>' +
            '<span class="nx-mix-best"><strong>' + esc(bestLabel) + '</strong></span>' +
            '<span class="nx-mix-toggle">' + (improved ? ('建议调整 ' + plan.changes.length + ' 项') : '已是最优') + '</span>' +
          '</summary>' +
          '<div class="nx-mix-detail">' +
            (improved
              ? plan.changes.map(ch =>
                  '<div class="nx-mix-row"><span>' + esc(ch.name) + ' <small>' + esc(ch.teacher) + '</small></span><b>第' + ch.from + '志愿 → 第' + ch.to + '志愿</b></div>'
                ).join('') +
                '<div class="nx-mix-actions">' +
                  '<span class="nx-mix-note">' + (canChgVol
                    ? '点击后将人工二次确认并按序提交'
                    : ('ℹ ' + esc(volBlockTip) + '（已为你保留具体调整清单，可按上表手动退选后重报）')) + '</span>' +
                  (canChgVol
                    ? '<button type="button" class="nx-mix-apply" id="nx-apply-vol-plan">应用最优配比</button>'
                    : '') +
                '</div>'
              : '<div class="nx-mix-note">当前所有未锁定教学班的志愿顺序已达到最高中签期望。</div>') +
          '</div>' +
        '</details>';
    } else {
      summaryHtml = '<div class="nx-vol-empty-all" style="padding:10px">部分课程缺少志愿等级或容量数据，无法计算联合概率。</div>';
    }

    const byGroup = new Map();
    for (const c of selected) {
      const isShared = NX.isSharedVolunteerCategory?.(c.category);
      const k = isShared ? ('__SHARED__' + c.category) : (c.courseCode || c.id);
      if (!byGroup.has(k)) {
        byGroup.set(k, {
          isShared,
          title: isShared ? (NX.categoryMetaOf(c.category).label + '（共用 1–5 志愿队列）') : c.name,
          subtitle: isShared ? c.category : (c.courseCode || c.id),
          items: [],
        });
      }
      byGroup.get(k).items.push(c);
    }

    const groupsHtml = Array.from(byGroup.values()).map(grp => {
      grp.items.sort((a, b) => (a.selectedRank || 99) - (b.selectedRank || 99));
      const rowsHtml = grp.items.map(c => {
        const curRank = c.selectedRank || 1;
        const locked = state.volunteerLocks.has(c.id);
        const pCur = NX.calcProb(c, curRank, curRank);
        const segs = [1, 2, 3, 4, 5].map(r => {
          const p = NX.calcProb(c, r, curRank);
          const isCur = r === curRank;
          const dis = isCur || !canChgVol;
          return '<button type="button" class="nx-vol-seg' + (isCur ? ' is-current' : ' is-open') + '"' +
            ' data-vol-id="' + esc(c.id) + '" data-vol-to="' + r + '"' +
            (dis ? ' disabled' : '') +
            (!isCur && !canChgVol ? ' title="' + esc(volBlockTip) + '"' : '') + '>' +
            '<span class="nx-vol-seg-label">' + r + '志</span><span class="nx-vol-chance">' + (p.prob >= 0 ? esc(p.label) : '—') + '</span></button>';
        }).join('');
        const headline = grp.isShared ? (c.name + ' · ' + (c.teacher || '待定')) : (c.teacher || '待定');
        return '<div class="nx-vol-row">' +
          '<button type="button" class="nx-vol-course" data-vol-jump="' + esc(c.id) + '">' +
            '<div class="nx-vol-name-line"><strong>' + esc(headline) + '</strong></div>' +
            '<small>' + esc([c.timeText, c.campusName, pCur.prob >= 0 ? ('当前 ' + pCur.label) : ''].filter(Boolean).join(' · ')) + '</small>' +
          '</button>' +
          '<button type="button" class="nx-vol-lock" data-vol-lock="' + esc(c.id) + '" aria-pressed="' + (locked ? 'true' : 'false') + '">' + (locked ? '🔒 已锁' : '🔓 锁定') + '</button>' +
          '<div class="nx-vol-seg-track">' + segs + '</div>' +
        '</div>';
      }).join('');
      return '<div class="nx-vol-cat"><div class="nx-vol-cat-head"><h3>' + esc(grp.title) + '</h3><span class="nx-vol-cat-cnt">' + esc(grp.subtitle) + ' · ' + grp.items.length + (grp.isShared ? ' 门' : ' 班') + '</span></div>' + rowsHtml + '</div>';
    }).join('');

    const volFootNote = '<div class="nx-st" style="margin:6px 0 8px">口径说明：教务系统仅公开「第一志愿人数」（未公布 2–5 志愿人数）；第 1 志愿展示精确中签率，第 1 志愿超容时后续志愿为 0%，未超容时第 2–5 志愿按剩余名额给出风险等级参考。' +
      (plan.missing?.length ? ('（已跳过 ' + plan.missing.length + ' 门无志愿档位或无容量数据的课程）') : '') + '</div>';
    listEl.innerHTML = summaryHtml + volFootNote + '<div style="margin-top:6px">' + groupsHtml + '</div>';

    listEl.querySelectorAll('[data-vol-lock]').forEach(b => {
      b.onclick = async () => { await NX.setVolunteerLock(b.dataset.volLock, !state.volunteerLocks.has(b.dataset.volLock)); NX.renderVolunteerList(); };
    });
    listEl.querySelectorAll('[data-vol-jump]').forEach(b => { b.onclick = () => NX.jumpToCourse(b.dataset.volJump, ''); });
    listEl.querySelectorAll('[data-vol-to]').forEach(b => {
      b.onclick = async () => {
        if (!NX.canChangeVolunteer()) {
          NX.showXkResult({ ok: false, msg: NX.isReadOnly() ? NX.READ_ONLY_MSG : NX.CHANGE_VOL_LOCK_MSG });
          return;
        }
        const c = NX.getCourseById(b.dataset.volId);
        if (!c) return;
        b.disabled = true;
        const res = await NX.getAdapter().changeVolunteer(c, parseInt(b.dataset.volTo, 10));
        NX.showXkResult(res);
        await NX.refreshSelected();
      };
    });
    const applyBtn = $('nx-apply-vol-plan');
    if (applyBtn) {
      applyBtn.onclick = async () => {
        if (!NX.canChangeVolunteer()) {
          NX.showXkResult({ ok: false, msg: NX.isReadOnly() ? NX.READ_ONLY_MSG : NX.CHANGE_VOL_LOCK_MSG });
          return;
        }
        const ok = await NX.confirmModal({
          title: '确认应用最优志愿配比',
          message: '确认向教务系统依次提交以下 ' + plan.changes.length + ' 项志愿调整？\n' +
            plan.changes.map(ch => '• ' + ch.name + ' (' + ch.teacher + '): 第' + ch.from + '志愿 → 第' + ch.to + '志愿').join('\n'),
          okText: '确认提交',
          cancelText: '取消',
        });
        if (!ok || ok === 'cancel') return;
        applyBtn.disabled = true;
        for (const ch of plan.changes) {
          const res = await NX.getAdapter().changeVolunteer(ch.course, ch.to);
          if (!res.ok) { NX.showXkResult(res); break; }
          await new Promise(r => setTimeout(r, 1000));
        }
        await NX.refreshSelected();
      };
    }
  }, { title: '志愿优化面板' });
};

// ─── Manual Pinned Capacity Panel (仅手动查余量，无自动轮询/无自动选课) ───
NX.renderPinnedPanel = function () {
  const { state, esc } = NX;
  const $ = state.$;
  const listEl = $?.('nx-pin-list');
  const logsEl = $?.('nx-pin-logs');
  const cntEl = $?.('nx-pin-count');
  const pinCard = $?.('nx-pin-card');
  if (!listEl) return;

  NX.safeRender('pinned-panel', listEl, () => {
    const list = state.pinnedCourses || [];
    if (cntEl) cntEl.textContent = list.length + ' 门';
    if (pinCard) pinCard.style.order = state.isPreselectPhase ? '1' : '0';

    const capDeg = state.degradedModules?.capacity;
    const capDegHtml = capDeg
      ? NX.degradedCardHtml({ title: '实时余量查询已降级', reason: capDeg.reason, compact: true })
      : '';

    if (!list.length) {
      listEl.innerHTML = capDegHtml + '<div class="nx-st">暂无关注教学班。点击左侧卡片「📌 关注余量」即可加入此清单，需要时手动点击「查询全部余量」。</div>';
    } else {
      listEl.innerHTML = capDegHtml + list.map(w => {
        const hasRoom = w.lastRemaining > 0;
        const badgeCls = hasRoom ? 'nx-tag-ok' : 'nx-tag-muted';
        const statusText = hasRoom ? ('余 ' + w.lastRemaining + '/' + w.lastCapacity) : (w.lastMsg || '待手动查询');
        return '<div class="nx-stage-sec" style="border:1px solid var(--nx-line);border-radius:11px;margin-bottom:6px;background:var(--nx-surface-soft)">' +
          '<div class="nx-stage-sec-top">' +
            '<div class="nx-stage-sec-info" data-pin-jump="' + esc(w.id) + '">' +
              '<span class="nx-stage-teacher">' + esc(w.name) + '</span>' +
              '<span class="nx-stage-info">' + esc(w.teacher || '') + '</span>' +
              (w.campusName ? NX.campusBadgeHtml(w.campusId || w.campusName, { short: true, mini: true }) : '') +
            '</div>' +
            '<span class="nx-tag ' + badgeCls + '">' + esc(statusText) + '</span>' +
            (hasRoom && !NX.isReadOnly() ? '<button type="button" class="nx-select-btn" data-pin-select="' + esc(w.id) + '" style="padding:3px 9px;font-size:11px">手动选课</button>' : '') +
            '<button type="button" class="nx-stage-rm" data-pin-rm="' + esc(w.id) + '" title="移出关注清单">✕</button>' +
          '</div>' +
        '</div>';
      }).join('');
      listEl.querySelectorAll('[data-pin-rm]').forEach(b => { b.onclick = () => NX.unpinCourse(b.dataset.pinRm); });
      listEl.querySelectorAll('[data-pin-jump]').forEach(el => { el.onclick = () => NX.jumpToCourse(el.dataset.pinJump, ''); });
      listEl.querySelectorAll('[data-pin-select]').forEach(b => {
        b.onclick = async () => {
          const c = NX.getCourseById(b.dataset.pinSelect) || list.find(x => x.id === b.dataset.pinSelect);
          if (!c) return;
          b.disabled = true;
          const res = await NX.getAdapter().selectCourse(c, 1);
          NX.showXkResult(res);
          if (res.ok) {
            c.selected = true;
            if (NX.state.isPreselectPhase) c.selectedRank = 1;
            const poolC = NX.getCourseById(c.id);
            if (poolC) { poolC.selected = true; if (NX.state.isPreselectPhase) poolC.selectedRank = 1; }
            await NX.unpinCourse(c.id);
            await NX.refreshSelected({ justSelected: { id: c.id, rank: NX.state.isPreselectPhase ? 1 : null } });
          } else {
            b.disabled = false;
            if (res.uncertain) NX.refreshSelected({ forceFallbackSync: true, bypassCache: true }).catch(() => {});
          }
        };
      });
    }

    if (logsEl) {
      logsEl.textContent = (state.manualCheckLogs || []).slice(0, 10).join('\n') || '暂无手动查询记录（本插件不会在后台自动轮询或自动抢课）';
    }
  }, { title: '关注余量面板' });
};

// ─── Stage Cart & Credit Breakdown ────────────────────────────
NX.renderStageCart = function () {
  const { state, esc } = NX;
  const $ = state.$;
  const listEl = $?.('xjtucourses-stage-list');
  const sumEl = $?.('nx-stage-summary');
  const confEl = $?.('xjtucourses-stage-conflict');
  const brkEl = $?.('nx-credit-breakdown');
  if (!listEl) return;

  NX.safeRender('stage-cart', listEl, () => {
    const cart = state.stageCart || [];
    const cartLoad = NX.summarizeCourseLoad(cart);
    if (sumEl) sumEl.textContent = cartLoad.uniqueCourseCount + ' 门课程 · ' + cartLoad.sectionCount + ' 个班次 · ' + cartLoad.credits + ' 学分';

    if (!cart.length) {
      listEl.innerHTML = '<div class="nx-st">暂无暂存课程，点击课程卡片上的「＋ 暂存」加入对比排课</div>';
    } else {
      const groups = new Map();
      for (const item of cart) {
        const k = item.courseCode || item.id;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(item);
      }
      listEl.innerHTML = Array.from(groups.entries()).map(([code, items]) => {
        const rows = items.map(s => {
          const live = NX.getCourseById(s.id) || s;
          const occ = NX.occupancyOf(live);
          const probHtml = state.isPreselectPhase
            ? (() => { const p = NX.calcProb(live, s.selectedRank || 1); return '<span class="nx-stage-prob ' + NX.probToneCls(p.prob) + '">' + esc(p.label) + '</span>'; })()
            : '<span class="nx-stage-prob ' + (occ.remaining > 0 ? 'is-hi' : 'is-low') + '">' + (occ.cap ? ('余' + occ.remaining + '/' + occ.cap) : '容量未知') + '</span>';
          const volSel = state.isPreselectPhase
            ? '<select class="nx-zy-select" data-stage-vol="' + esc(s.id) + '">' +
              [1, 2, 3, 4, 5].map(r => '<option value="' + r + '"' + (Number(s.selectedRank || 1) === r ? ' selected' : '') + '>第' + r + '志愿</option>').join('') +
              '</select>'
            : '';
          return '<div class="nx-stage-sec"><div class="nx-stage-sec-top">' +
            '<div class="nx-stage-sec-info" data-stage-jump="' + esc(s.id) + '">' +
              '<span class="nx-stage-teacher">' + esc(s.teacher || '待定') + '</span>' +
              '<span class="nx-stage-info">' + esc(s.timeText || '') + '</span>' +
              (s.campusName ? NX.campusBadgeHtml(s.campusId || s.campusName, { short: true, mini: true }) : '') +
              (live.selected ? '<span class="nx-tag nx-tag-sel">已选</span>' : '') +
            '</div>' +
            '<div class="nx-stage-sec-controls">' + volSel + probHtml +
              '<button type="button" class="nx-stage-rm" data-stage-rm="' + esc(s.id) + '" title="移出暂存箱">✕</button>' +
            '</div></div></div>';
        }).join('');
        return '<div class="nx-stage-group"><div class="nx-stage-group-head"><div class="nx-stage-group-title">' +
          '<span class="nx-stage-group-name">' + esc(items[0].name) + '</span>' +
          '<span class="nx-card-credit">' + esc(items[0].credits) + ' 学分</span>' +
          '<span class="nx-card-code">' + esc(code) + '</span></div></div>' + rows + '</div>';
      }).join('');

      listEl.querySelectorAll('[data-stage-rm]').forEach(b => { b.onclick = () => NX.removeFromStage(b.dataset.stageRm); });
      listEl.querySelectorAll('[data-stage-vol]').forEach(sel => { sel.onchange = () => NX.updateStageVolunteer(sel.dataset.stageVol, sel.value); });
      listEl.querySelectorAll('[data-stage-jump]').forEach(el => { el.onclick = () => NX.jumpToCourse(el.dataset.stageJump, ''); });
    }

    if (confEl) {
      const confs = NX.detectConflicts(cart);
      const campW = NX.detectCrossCampusWarnings(cart);
      let html = '';
      if (confs.length) {
        html += '<div class="nx-conflict-strip" style="margin-bottom:6px"><span>⚠ 暂存方案存在 ' + confs.length + ' 处冲突：</span>' +
          confs.map(cf => '<span class="nx-conflict-chip">' + esc(cf.day + ' ' + cf.slot + ' ' + cf.a + ' ↔ ' + cf.b) + '</span>').join('') + '</div>';
      }
      if (campW.length) {
        html += '<div class="nx-campus-strip' + (campW.some(w => w.severity === 'high') ? ' is-high' : '') + '"><span>' +
          (campW.some(w => w.severity === 'high') ? '🚨 跨校区通勤预警：' : '🚌 跨校区赶课提醒：') + '</span>' +
          campW.map(w => '<span class="nx-campus-chip">' + esc(w.day + ' ' + w.slotA + '→' + w.slotB + ' ' + w.a + '(' + w.campusA + ')→' + w.b + '(' + w.campusB + ') 仅隔' + w.gapMin + '分') + '</span>').join('') + '</div>';
      }
      confEl.innerHTML = html;
    }

    if (brkEl) {
      const an = NX.computeCreditAnalytics();
      const cp = an.creditProfile;
      const summaryParts = ['本轮已选 <b>' + an.selectedTotal + '</b> 学分'];
      if (an.stageExtraTotal > 0) summaryParts.push('含暂存预览 <b>' + an.previewTotal + '</b> 学分 (+' + an.stageExtraTotal + ')');
      if (cp?.totalRequired) summaryParts.push('培养方案总要求 <b>' + cp.totalRequired + '</b> 学分');
      if (cp?.earned != null) summaryParts.push('已修 <b>' + cp.earned + '</b> 学分');

      const totalForPct = Math.max(1, an.previewTotal || an.selectedTotal || 1);
      const catCards = an.categories.map(m => {
        const extra = m.stageExtraCredits > 0 ? ('<span class="nx-plan-extra">+' + m.stageExtraCredits + ' 暂存</span>') : '';
        const pct = Math.min(100, Math.round(((m.selectedCredits + m.stageExtraCredits) / totalForPct) * 100));
        return '<div class="nx-plan-card' + ((m.selectedCredits + m.stageExtraCredits) > 0 ? ' is-active' : '') + '">' +
          '<div class="nx-plan-num">' + m.selectedCredits + ' <small>学分</small>' + extra + '</div>' +
          '<div class="nx-plan-lbl">' + esc(m.label) + '</div>' +
          '<div class="nx-plan-bar"><i style="width:' + pct + '%"></i></div>' +
        '</div>';
      }).join('');

      const sectionHtml = an.sections.length
        ? '<div class="nx-sec-credit-box">' +
            '<div class="nx-sec-credit-head"><span>通识板块学分覆盖</span><small>点击可按板块筛选左侧课程</small></div>' +
            '<div class="nx-sec-credit-list">' +
              an.sections.map(s => {
                const hasSel = s.selectedCredits > 0;
                const hasStage = s.stageExtraCredits > 0;
                const badge = hasSel
                  ? ('已选 ' + s.selectedCredits + ' 学分' + (hasStage ? (' · 暂存 +' + s.stageExtraCredits) : ''))
                  : (hasStage ? ('暂存 +' + s.stageExtraCredits + ' 学分') : (s.catalogCount + ' 班可选'));
                return '<button type="button" class="nx-sec-credit-pill' + (hasSel ? ' is-sel' : (hasStage ? ' is-stage' : '')) + '" data-filter-section="' + esc(s.name) + '">' +
                  '<span class="nm">' + esc(s.name) + '</span>' +
                  '<span class="val">' + esc(badge) + '</span>' +
                '</button>';
              }).join('') +
            '</div>' +
          '</div>'
        : '';

      brkEl.innerHTML =
        '<div class="nx-credit-summary">' + summaryParts.join(' · ') + '</div>' +
        '<div class="nx-plans">' + catCards + '</div>' +
        sectionHtml;

      brkEl.querySelectorAll('[data-filter-section]').forEach(btn => {
        btn.onclick = () => {
          const sec = btn.dataset.filterSection;
          const secSel = $('nx-filter-section');
          if (secSel) {
            secSel.style.display = '';
            if (!Array.from(secSel.options).some(o => o.value === sec)) {
              const opt = document.createElement('option');
              opt.value = sec; opt.textContent = sec;
              secSel.appendChild(opt);
            }
            secSel.value = sec;
            secSel.dispatchEvent(new Event('change'));
          }
          const xgxkChip = state.shadow?.querySelector('.nx-chip[data-f="XGXK"]');
          if (xgxkChip && !xgxkChip.classList.contains('on')) xgxkChip.click();
          else NX.filterCourses();
        };
      });
    }
  }, { title: '暂存箱面板' });
};

// ─── Drafts Panel ─────────────────────────────────────────────
NX.renderDrafts = function () {
  const { state, esc } = NX;
  const $ = state.$;
  const el = $?.('xjtucourses-drafts');
  if (!el) return;

  NX.safeRender('drafts', el, () => {
    const drafts = state.savedDrafts || [];
    if (!drafts.length) {
      el.innerHTML = '<div class="nx-st">暂无已保存草稿。在「暂存箱」编排课表后可存为草稿（最多 5 份），支持对比预览、PNG/.ics/JSON 导出与差量提交。</div>';
      return;
    }

    el.innerHTML = drafts.map((d, idx) => {
      const list = d.courses || [];
      const loadText = NX.formatCourseLoadText(list);
      const expanded = state.expandedDraft === idx;
      const rowsHtml = expanded
        ? '<div class="nx-draft-courses">' + list.map(c =>
            '<div class="nx-draft-row"><span class="nx-draft-cname" data-dr-jump="' + esc(c.id) + '">' + esc(c.name) + ' · ' + esc(c.teacher || '') + ' ' +
            (c.campusName ? NX.campusBadgeHtml(c.campusId || c.campusName, { short: true, mini: true }) : '') + '</span>' +
            '<span class="nx-stage-info">' + esc([c.timeText, state.isPreselectPhase ? ('第' + (c.selectedRank || 1) + '志愿') : ''].filter(Boolean).join(' · ')) + '</span></div>'
          ).join('') + '</div>'
        : '';
      return '<div class="nx-draft-card">' +
        '<div class="nx-draft-head"><span class="nx-draft-name">' + esc(d.name) + '</span><span class="nx-draft-info">' + esc(loadText) + '</span></div>' +
        '<div class="nx-draft-acts">' +
          '<button type="button" data-dr-act="preview" data-dr-i="' + idx + '">课表预览</button>' +
          '<button type="button" data-dr-act="expand" data-dr-i="' + idx + '">' + (expanded ? '收起明细' : '展开明细') + '</button>' +
          '<button type="button" data-dr-act="load" data-dr-i="' + idx + '">载入暂存</button>' +
          '<button type="button" data-dr-act="export-png" data-dr-i="' + idx + '">导出 PNG</button>' +
          '<button type="button" data-dr-act="export-ics" data-dr-i="' + idx + '">导出 .ics</button>' +
          '<button type="button" data-dr-act="export" data-dr-i="' + idx + '">导出 JSON</button>' +
          '<button type="button" class="nx-draft-go" data-dr-act="submit" data-dr-i="' + idx + '"' +
            ((NX.isReadOnly() || !NX.canPromoteDraft()) ? ' disabled aria-disabled="true" title="' + esc(NX.isReadOnly() ? NX.READ_ONLY_MSG : NX.REALTIME_DRAFT_LOCK_MSG) + '"' : '') + '>' +
            (NX.isReadOnly() ? '差量提交 (只读已锁)' : (!NX.canPromoteDraft() ? '差量提交 (正选暂锁)' : '差量提交')) + '</button>' +
          '<button type="button" class="nx-draft-del" data-dr-act="del" data-dr-i="' + idx + '">删除</button>' +
        '</div>' + rowsHtml + '</div>';
    }).join('');

    el.querySelectorAll('[data-dr-act]').forEach(btn => {
      btn.onclick = async () => {
        const idx = parseInt(btn.dataset.drI, 10);
        const act = btn.dataset.drAct;
        const draft = drafts[idx];
        if (!draft) return;
        if (act === 'preview') {
          state.previewMode = 'draft'; state.previewDraftIdx = idx;
          NX.invalidatePreview(); NX.renderPreviewTT(draft.courses, '草稿「' + draft.name + '」'); NX.switchRightTab('preview');
        } else if (act === 'expand') { state.expandedDraft = state.expandedDraft === idx ? -1 : idx; NX.renderDrafts(); }
        else if (act === 'load') await NX.loadDraftToStage(idx);
        else if (act === 'export-png') await NX.exportTimetablePng?.(NX.getTimetableDisplayCourses(draft.courses).courses, { label: draft.name });
        else if (act === 'export-ics') NX.showIcsExportModal?.(NX.getTimetableDisplayCourses(draft.courses).courses, draft.name);
        else if (act === 'export') await NX.exportCoursesJson(draft.courses, draft.name);
        else if (act === 'submit') { btn.disabled = true; await NX.promoteDraft(idx); btn.disabled = false; }
        else if (act === 'del') await NX.deleteDraft(idx);
      };
    });
    el.querySelectorAll('[data-dr-jump]').forEach(s => { s.onclick = () => NX.jumpToCourse(s.dataset.drJump, ''); });
  }, { title: '草稿箱面板' });
};

// ─── Modals ───────────────────────────────────────────────────
NX.showCourseModal = function (course) {
  const { esc } = NX;
  const $ = NX.state.$;
  const mask = $('xjtucourses-modal');
  const title = $('xjtucourses-modal-title');
  const body = $('xjtucourses-modal-body');
  if (!mask || !title || !body) return;

  const occ = NX.occupancyOf(course);
  const ranges = NX.scheduleRanges(course);
  const rows = [
    ['课程名称', course.name],
    ['课程号', course.courseCode],
    ['教学班号', course.id],
    ['授课教师', course.teacher || '待定'],
    ['学分 / 学时', (course.credits || 0) + ' 学分' + (course.hours ? ' · ' + course.hours + ' 学时' : '')],
    ['课程类别', (course.categoryLabel || '') + (course.courseNature ? ' / ' + course.courseNature : '')],
    ...(course.section ? [['通识板块', course.section]] : []),
    ['开课单位', course.department || '—'],
    ['上课校区', course.campusName || '—'],
    ...(course.language || course.teachingMethod ? [['授课语言/方式', [course.language, course.teachingMethod].filter(Boolean).join(' · ')]] : []),
    ...(course.examType || course.examTime ? [['考核与考试', [course.examType, course.examTime].filter(Boolean).join(' · ')]] : []),
    ...(Array.isArray(course.prerequisites) && course.prerequisites.length ? [['先修要求', course.prerequisites.join('；')]] : []),
    ...(course.genderQuota?.limited ? [['性别名额', (() => {
      const g = course.genderQuota;
      const p = [];
      if (g.maleCap != null && g.maleCap > 0) p.push('男生 ' + (g.maleUsed ?? 0) + '/' + g.maleCap);
      if (g.femaleCap != null && g.femaleCap > 0) p.push('女生 ' + (g.femaleUsed ?? 0) + '/' + g.femaleCap);
      return p.length ? p.join(' · ') : '限性别选课';
    })()]] : []),
    ...(course.waitlist?.enabled ? [['候补机制', '支持候补排队' + (course.waitlist.capacity ? ('（候补容量 ' + course.waitlist.capacity + '）') : '')]] : []),
    ['时间地点', ranges.length
      ? ranges.map(r => [r.weekText, NX.dayLabel(r.day), r.slot, '(' + NX.formatClock(r.begin) + '-' + NX.formatClock(r.end) + ')', r.location].filter(Boolean).join(' ')).join('\n')
      : (course.timeText || '待定')],
    [occ.isVolunteerBased ? '课容 / 第一志愿人数' : '课容 / 已选', occ.cap
      ? (occ.isVolunteerBased
        ? (occ.applied + ' / ' + occ.cap + '（1志报录比 ' + (occ.ratio).toFixed(2) + '× · 1志中签 ' + NX.calcProb(course, 1).label + '）')
        : (occ.applied + ' / ' + occ.cap + '（余 ' + occ.remaining + ' 席）'))
      : '未知'],
    ...(course.serverConflict ? [['教务冲突提示', course.serverConflict]] : []),
    ['选课说明', course.remark || '无'],
  ];

  title.textContent = '课程详情 · ' + (course.name || '');
  body.innerHTML = rows.map(([k, v]) =>
    '<div class="nx-modal-row"><div class="nx-modal-label">' + esc(k) + '</div><div class="nx-modal-val" style="white-space:pre-line">' + esc(v) + '</div></div>'
  ).join('') +
    (NX.state.isPreselectPhase ? '<div style="margin-top:12px">' + NX.fullProbGrid(course, course.selected ? course.selectedRank : null) + '</div>' : '');
  mask.classList.add('show');
};

NX.showManualEventModal = function () {
  const $ = NX.state.$;
  const mask = $('xjtucourses-modal');
  const title = $('xjtucourses-modal-title');
  const body = $('xjtucourses-modal-body');
  if (!mask || !title || !body) return;
  title.textContent = '添加自定义时间占用';
  body.innerHTML =
    '<div class="nx-manual-form">' +
      '<label>活动名称<input id="nx-manual-name" class="nx-inp" placeholder="例如：社团例会 / 实验室组会 / 项目讨论"></label>' +
      '<label>星期<select id="nx-manual-day" class="nx-inp"><option value="1">周一</option><option value="2">周二</option><option value="3">周三</option><option value="4">周四</option><option value="5">周五</option><option value="6">周六</option><option value="7">周日</option></select></label>' +
      '<div style="display:flex;gap:8px"><label style="flex:1">开始时间<input id="nx-manual-begin" type="time" class="nx-inp" value="18:00"></label>' +
      '<label style="flex:1">结束时间<input id="nx-manual-end" type="time" class="nx-inp" value="19:30"></label></div>' +
      '<label>周次范围（可选，留空表示全周）<input id="nx-manual-weeks" class="nx-inp" placeholder="例如：1-16周 或 1-8周(单)"></label>' +
      '<div class="nx-manual-hint">保存在浏览器本地，自动参与全部课程的时间冲突检测。</div>' +
      '<button type="button" id="nx-manual-save" class="nx-ai-btn">添加到课表</button>' +
    '</div>';
  mask.classList.add('show');
  $('nx-manual-name')?.focus();
  $('nx-manual-save').onclick = async () => {
    const res = await NX.addManualEvent({
      name: $('nx-manual-name')?.value,
      day: $('nx-manual-day')?.value,
      begin: $('nx-manual-begin')?.value,
      end: $('nx-manual-end')?.value,
      weekText: $('nx-manual-weeks')?.value,
    });
    if (!res.ok) { NX.showXkResult(res); return; }
    mask.classList.remove('show');
    NX.showXkResult({ ok: true, msg: '已添加自定义占用「' + res.entry.name + '」' });
  };
};

NX.showJsonExportModal = function (jsonText, label) {
  const $ = NX.state.$;
  const mask = $('xjtucourses-modal');
  const title = $('xjtucourses-modal-title');
  const body = $('xjtucourses-modal-body');
  if (!mask || !title || !body) return;
  title.textContent = '导出方案 JSON · ' + (label || '');
  body.innerHTML =
    '<div class="nx-st" style="margin-bottom:8px">自动复制受限时，请全选下方内容按 Ctrl+C / Cmd+C 复制分享：</div>' +
    '<textarea class="nx-inp nx-ta" style="min-height:220px;font-family:var(--nx-font-mono);font-size:11.5px" readonly>' + NX.esc(jsonText) + '</textarea>';
  mask.classList.add('show');
};
