// ═══════════════════════════════════════════════════════════════
// XJTU Courses — Core Suggest: 搜索即时联想与键盘导航
// （纯本地检索当前已加载的标准课程模型，零外部请求）
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));

NX._sgIdx = -1;
NX._sgItems = [];

NX.suggestHide = function () {
  const el = NX.state.$?.('xjtucourses-suggest');
  if (el) el.classList.remove('show');
  NX._sgIdx = -1;
  NX._sgItems = [];
};

NX.suggestUpdate = function () {
  const $ = NX.state.$;
  if (!$) return;
  const inp = $('xjtucourses-search');
  const panel = $('xjtucourses-suggest');
  if (!inp || !panel) return;
  const q = inp.value.trim();
  if (!q) { NX.suggestHide(); return; }
  const ql = NX.lc(q);

  const scored = [];
  const seen = new Set();
  for (const c of NX.state.allCourses || []) {
    const key = c.courseCode + '|' + c.teacher;
    if (seen.has(key)) continue;
    const nm = NX.lc(c.name);
    const tc = NX.lc(c.teacher);
    const cd = NX.lc(c.courseCode || c.id);
    const sec = NX.lc(c.section || '');
    let score = 0;
    if (nm.startsWith(ql)) score = 100;
    else if (nm.includes(ql)) score = 80;
    else if (cd.startsWith(ql)) score = 70;
    else if (tc.startsWith(ql)) score = 60;
    else if (tc.includes(ql)) score = 50;
    else if (sec && sec.includes(ql)) score = 45;
    else if (cd.includes(ql)) score = 40;
    if (score > 0) {
      if (c.available) score += 2;
      seen.add(key);
      scored.push({ course: c, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 8);
  NX._sgItems = top;
  NX._sgIdx = -1;
  if (!top.length) { NX.suggestHide(); return; }

  panel.innerHTML = top.map((it, i) => {
    const c = it.course;
    const rightText = c.section || c.campusName || '';
    return '<div class="nx-sg-item" data-sg-i="' + i + '">' +
      '<div class="nx-sg-name">' + NX.esc(c.name) + '</div>' +
      '<div class="nx-sg-meta">' + NX.esc([c.teacher, c.courseCode, c.timeText].filter(Boolean).join(' · ')) + '</div>' +
      '<span class="nx-sg-norev">' + NX.esc(rightText) + '</span>' +
    '</div>';
  }).join('');
  panel.classList.add('show');

  panel.onpointerdown = e => {
    e.preventDefault();
    const row = e.target.closest('.nx-sg-item');
    if (!row) return;
    const idx = parseInt(row.dataset.sgI, 10);
    const hit = NX._sgItems[idx]?.course;
    if (hit) {
      inp.value = hit.name;
      NX.suggestHide();
      NX.updateSearchClear?.();
      NX.filterCourses?.();
    }
  };
};

NX.suggestKey = function (e) {
  const panel = NX.state.$?.('xjtucourses-suggest');
  if (!panel || !panel.classList.contains('show') || !NX._sgItems.length) return false;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    NX._sgIdx = (NX._sgIdx + 1) % NX._sgItems.length;
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    NX._sgIdx = (NX._sgIdx - 1 + NX._sgItems.length) % NX._sgItems.length;
  } else if (e.key === 'Escape') {
    NX.suggestHide();
    return true;
  } else if (e.key === 'Enter' && NX._sgIdx >= 0) {
    e.preventDefault();
    const hit = NX._sgItems[NX._sgIdx]?.course;
    if (hit) {
      const inp = NX.state.$('xjtucourses-search');
      if (inp) inp.value = hit.name;
      NX.suggestHide();
      NX.updateSearchClear?.();
      NX.filterCourses?.();
    }
    return true;
  } else {
    return false;
  }
  panel.querySelectorAll('.nx-sg-item').forEach((el, i) => el.classList.toggle('on', i === NX._sgIdx));
  return true;
};
