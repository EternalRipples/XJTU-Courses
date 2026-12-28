// ═══════════════════════════════════════════════════════════════
// XJTU Courses — Local Timetable Export: 高清 PNG 图片 & 标准 .ics 日历文件
// 纯本地零依赖导出模块，仅消费 StandardCourse 与 NX.adapter 元数据
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));

function _pad2(n) {
  return String(Math.floor(Math.abs(Number(n) || 0))).padStart(2, '0');
}

function _safeFilenamePart(label) {
  return String(label || 'timetable')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'timetable';
}

function _icsEscape(text) {
  return String(text == null ? '' : text)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function _utf8CharBytes(ch) {
  const cp = ch.codePointAt(0);
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  if (cp <= 0xffff) return 3;
  return 4;
}

// 严格按 RFC 5545 §3.1 规定以 UTF-8 75 字节 (octets) 折行，且绝不在多字节字符中间截断
function _foldIcsLine(line) {
  const chars = Array.from(String(line || ''));
  const parts = [];
  let cur = '';
  let curBytes = 0;
  const maxBytes = 75;
  for (const ch of chars) {
    const chBytes = _utf8CharBytes(ch);
    if (curBytes + chBytes > maxBytes && cur.length > 0) {
      parts.push(cur);
      cur = ' ' + ch;
      curBytes = 1 + chBytes;
    } else {
      cur += ch;
      curBytes += chBytes;
    }
  }
  if (cur) parts.push(cur);
  return parts.join('\r\n');
}

// 计算某一周次的默认学期第 1 周周一日期（YYYY-MM-DD）
NX.defaultTermStartDate = function (now) {
  const d = now instanceof Date ? new Date(now.getTime()) : new Date();
  const dow = (d.getDay() + 6) % 7; // Monday=0 .. Sunday=6
  d.setDate(d.getDate() - dow);
  return d.getFullYear() + '-' + _pad2(d.getMonth() + 1) + '-' + _pad2(d.getDate());
};

// 将升序周次整数数组拆分为最简等差连续段（支持全周 interval=1 / 单双周 interval=2 / 分段周次）
NX.splitWeekSegments = function (weeksInput) {
  const sorted = Array.from(new Set(
    (weeksInput || []).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 30)
  )).sort((a, b) => a - b);
  if (!sorted.length) return [{ startWeek: 1, count: 16, interval: 1 }];

  // 整体等差（如全周 1-16 或单周 1,3,5,7 或双周 2,4,6,8）直接合成单段
  if (sorted.length >= 2) {
    const step = sorted[1] - sorted[0];
    if ((step === 1 || step === 2) && sorted.every((w, i) => i === 0 || (w - sorted[i - 1]) === step)) {
      return [{ startWeek: sorted[0], count: sorted.length, interval: step }];
    }
  }

  const segments = [];
  let i = 0;
  while (i < sorted.length) {
    let start = sorted[i];
    if (i + 1 < sorted.length) {
      const step = sorted[i + 1] - sorted[i];
      if (step === 1 || step === 2) {
        let count = 2;
        while (i + count < sorted.length && (sorted[i + count] - sorted[i + count - 1]) === step) {
          count++;
        }
        segments.push({ startWeek: start, count, interval: step });
        i += count;
        continue;
      }
    }
    segments.push({ startWeek: start, count: 1, interval: 1 });
    i += 1;
  }
  return segments;
};

function _parseYmdUtc(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!m) return null;
  const y = parseInt(m[1], 10), mo = parseInt(m[2], 10), da = parseInt(m[3], 10);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
  return new Date(Date.UTC(y, mo - 1, da));
}

function _formatIcsLocalDateTime(baseUtcDate, offsetDays, minuteOfDay) {
  const dt = new Date(baseUtcDate.getTime() + offsetDays * 86400000);
  const y = dt.getUTCFullYear();
  const m = _pad2(dt.getUTCMonth() + 1);
  const d = _pad2(dt.getUTCDate());
  const hh = _pad2(Math.floor(minuteOfDay / 60));
  const mm = _pad2(minuteOfDay % 60);
  return `${y}${m}${d}T${hh}${mm}00`;
}

// ─── RFC 5545 .ics Calendar Builder (100% Pure & Unit-Testable) ─
NX.buildTimetableIcs = function (coursesInput, opts = {}) {
  const courses = Array.isArray(coursesInput) ? coursesInput : [];
  const includeManual = opts.includeManual !== false;
  const manualEvents = includeManual ? (opts.manualEvents || NX.state?.manualEvents || []) : [];
  const season = opts.season || NX.state?.season || 'winter';
  const calName = String(opts.label || 'XJTU Courses 课表').trim();
  const termStartStr = opts.termStartDate || NX.defaultTermStartDate(opts.now);
  const baseDate = _parseYmdUtc(termStartStr) || _parseYmdUtc(NX.defaultTermStartDate());
  const stampDate = opts.now instanceof Date ? opts.now : new Date();
  const dtStamp = stampDate.getUTCFullYear() + _pad2(stampDate.getUTCMonth() + 1) + _pad2(stampDate.getUTCDate()) +
    'T' + _pad2(stampDate.getUTCHours()) + _pad2(stampDate.getUTCMinutes()) + _pad2(stampDate.getUTCSeconds()) + 'Z';

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//XJTU Courses//Timetable Export//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:' + _icsEscape(calName),
    'X-WR-TIMEZONE:Asia/Shanghai',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Shanghai',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'TZNAME:CST',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  let eventIdx = 0;
  const allItems = courses.concat(manualEvents);
  for (const c of allItems) {
    const ranges = NX.scheduleRanges(c, season);
    for (const r of ranges) {
      const weeks = r.weeks && r.weeks.size ? Array.from(r.weeks) : Array.from({ length: 16 }, (_, idx) => idx + 1);
      const segments = NX.splitWeekSegments(weeks);
      const campusName = r.campusName || c.campusName || '';
      const campusShort = campusName ? NX.campusStyleOf(campusName).short : '';
      const summary = c.manual
        ? ('[自定义] ' + (c.name || '日程'))
        : ((c.name || c.courseCode || '课程') + (campusShort ? (' · ' + campusShort) : ''));
      const locText = [campusName, r.location || c.location].filter(Boolean).join(' ');
      const descParts = [];
      if (!c.manual) {
        if (c.teacher) descParts.push('授课教师：' + c.teacher);
        if (c.courseCode) descParts.push('课程号：' + c.courseCode);
        if (c.id) descParts.push('教学班：' + c.id);
        if (c.credits) descParts.push('学分：' + c.credits);
        if (r.slot) descParts.push('节次：' + r.slot);
      }
      if (r.weekText) descParts.push('周次：' + r.weekText);
      if (c.remark) descParts.push('说明：' + c.remark);

      for (const seg of segments) {
        eventIdx++;
        const offsetDays = (seg.startWeek - 1) * 7 + (r.day - 1);
        const dtStart = _formatIcsLocalDateTime(baseDate, offsetDays, r.begin);
        const dtEnd = _formatIcsLocalDateTime(baseDate, offsetDays, r.end);
        const uidBase = String(c.id || c.name || 'evt').replace(/[^A-Za-z0-9_-]/g, '');
        const uid = `nx-${uidBase}-${r.day}-${r.begin}-${seg.startWeek}-${eventIdx}@xjtu-courses.local`;

        lines.push('BEGIN:VEVENT');
        lines.push('UID:' + uid);
        lines.push('DTSTAMP:' + dtStamp);
        lines.push('DTSTART;TZID=Asia/Shanghai:' + dtStart);
        lines.push('DTEND;TZID=Asia/Shanghai:' + dtEnd);
        if (seg.count > 1) {
          const rrule = seg.interval > 1
            ? `FREQ=WEEKLY;INTERVAL=${seg.interval};COUNT=${seg.count}`
            : `FREQ=WEEKLY;COUNT=${seg.count}`;
          lines.push('RRULE:' + rrule);
        }
        lines.push(_foldIcsLine('SUMMARY:' + _icsEscape(summary)));
        if (locText) lines.push(_foldIcsLine('LOCATION:' + _icsEscape(locText)));
        if (descParts.length) lines.push(_foldIcsLine('DESCRIPTION:' + _icsEscape(descParts.join('\n'))));
        const alarmMin = parseInt(opts.alarmMinutes, 10) || 0;
        if (alarmMin > 0) {
          lines.push('BEGIN:VALARM');
          lines.push('ACTION:DISPLAY');
          lines.push(_foldIcsLine('DESCRIPTION:' + _icsEscape('即将上课：' + summary)));
          lines.push('TRIGGER:-PT' + alarmMin + 'M');
          lines.push('END:VALARM');
        }
        lines.push('END:VEVENT');
      }
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
};

// ─── Timetable Export Layout Planner (Pure & Unit-Testable) ───
NX.planTimetableExportLayout = function (coursesInput, opts = {}) {
  const courses = Array.isArray(coursesInput) ? coursesInput : [];
  const manualEvents = opts.includeManual !== false ? (opts.manualEvents || NX.state?.manualEvents || []) : [];
  const season = opts.season || NX.state?.season || 'winter';
  const hideWeekends = Boolean(opts.hideWeekends);
  const daysShown = hideWeekends ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 7];

  const conflicts = NX.detectConflicts(courses, { season, includeManual: opts.includeManual !== false });
  const campWarns = NX.detectCrossCampusWarnings(courses, { season });
  const isSlotConflicting = (courseObj, range) => conflicts.some(cf => {
    const matchCourse = cf.idA || cf.idB
      ? (cf.idA === courseObj.id || cf.idB === courseObj.id)
      : (cf.a === (courseObj.name || courseObj.courseCode) || cf.b === (courseObj.name || courseObj.courseCode));
    if (!matchCourse) return false;
    if (cf.dayNum != null && cf.dayNum !== range.day) return false;
    if (cf.begin != null && cf.end != null) return range.begin < cf.end && cf.begin < range.end;
    return true;
  });
  const warnCourseIds = new Set();
  for (const w of campWarns) { if (w.idA) warnCourseIds.add(w.idA); if (w.idB) warnCourseIds.add(w.idB); }

  const allItems = courses.concat(manualEvents);
  const rawBlocks = [];
  const unscheduled = [];
  const activeCampuses = new Map();

  for (const c of allItems) {
    const ranges = NX.scheduleRanges(c, season);
    if (!ranges.length) {
      if (!c.manual) unscheduled.push(c);
      continue;
    }
    const campName = c.campusName || NX.campusNameOf(c.campusId);
    const campStyle = campName ? NX.campusStyleOf(c.campusId || campName) : null;
    if (!c.manual && campStyle && campStyle.name) activeCampuses.set(campStyle.name, campStyle);
    for (const r of ranges) {
      if (!daysShown.includes(r.day)) continue;
      rawBlocks.push({
        course: c,
        day: r.day,
        begin: r.begin,
        end: r.end,
        slot: r.slot || (NX.formatClock(r.begin) + '-' + NX.formatClock(r.end)),
        weekText: r.weekText || '',
        location: r.location || c.location || '',
        campusName: r.campusName || campName || '',
        campusStyle: campStyle,
        isConflict: isSlotConflicting(c, r),
        isCampusWarn: !c.manual && warnCourseIds.has(c.id),
      });
    }
  }

  let minStart = 480;
  let maxEnd = season === 'summer' ? 1340 : 1310;
  for (const b of rawBlocks) {
    if (b.begin < minStart) minStart = Math.floor(b.begin / 30) * 30;
    if (b.end > maxEnd) maxEnd = Math.ceil(b.end / 30) * 30;
  }

  const byDay = new Map(daysShown.map(d => [d, []]));
  for (const b of rawBlocks) byDay.get(b.day)?.push(b);

  const blocks = [];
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
        item.lane = lane;
      }
      for (const item of cl.items) { item.lanes = laneEnds.length; blocks.push(item); }
    }
  }

  const load = NX.summarizeCourseLoad ? NX.summarizeCourseLoad(courses) : {
    uniqueCourseCount: courses.length,
    sectionCount: courses.length,
    credits: courses.reduce((s, c) => s + (Number(c.credits) || 0), 0),
  };
  return {
    daysShown,
    minStart,
    maxEnd,
    blocks,
    unscheduled,
    conflicts,
    campWarns,
    campuses: Array.from(activeCampuses.values()),
    courseCount: load.uniqueCourseCount,
    sectionCount: load.sectionCount,
    totalCredits: load.credits,
    season,
    seasonLabel: NX.adapter?.seasons?.[season]?.label || season,
    ticks: NX.adapter?.getPeriodTicks ? NX.adapter.getPeriodTicks(season) : [
      { min: 480, label: '08:00' }, { min: 610, label: '10:10' },
      { min: 840, label: '14:00' }, { min: 970, label: '16:10' }, { min: 1150, label: '19:10' },
    ],
  };
};

function _drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function _wrapLines(ctx, text, maxW, maxLines) {
  const chars = Array.from(String(text || ''));
  const lines = [];
  let cur = '';
  for (const ch of chars) {
    const test = cur + ch;
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = ch;
      if (lines.length >= maxLines) break;
    } else {
      cur = test;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && chars.join('').length > lines.join('').length) {
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
  }
  return lines;
}

// ─── HD Retina Canvas PNG Renderer ────────────────────────────
NX.renderTimetableCanvas = function (canvas, coursesInput, opts = {}) {
  const layout = NX.planTimetableExportLayout(coursesInput, opts);
  const isDark = opts.theme === 'dark';
  const label = String(opts.label || '周课表方案').trim();

  const dpr = Math.max(2, Math.min(3, opts.scale || 2));
  const W = 1520;
  const pad = 34;
  const headerH = 82;
  const dayHeadH = 38;
  const footerH = (layout.campWarns.length || layout.unscheduled.length) ? 68 : 40;
  const gridH = 820;
  const H = pad * 2 + headerH + dayHeadH + gridH + footerH;

  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const font = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif';
  const bgPaper = isDark ? '#11141a' : '#f4f6fa';
  const bgCard = isDark ? '#1a1e27' : '#ffffff';
  const bgSoft = isDark ? '#212632' : '#f6f8fb';
  const ink = isDark ? '#f1f5f9' : '#141821';
  const inkSoft = isDark ? '#b6c0ce' : '#4b5563';
  const faint = isDark ? '#8490a3' : '#7c8594';
  const line = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.09)';

  ctx.fillStyle = bgPaper;
  ctx.fillRect(0, 0, W, H);

  // Outer card frame
  _drawRoundedRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 20);
  ctx.fillStyle = bgCard;
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Header (先测算右上角校区图例总宽度，防止草稿名略长或校区多时标题与图例重叠)
  const innerX = pad + 26;
  const innerW = W - (pad + 26) * 2;
  let legendTotalW = 0;
  if (layout.campuses.length) {
    ctx.font = '600 12px ' + font;
    for (const cp of layout.campuses) {
      legendTotalW += ctx.measureText(cp.name).width + 28 + 8;
    }
  }
  const titleMaxW = Math.max(240, innerW - legendTotalW - (legendTotalW > 0 ? 16 : 0));
  ctx.fillStyle = ink;
  ctx.font = '700 22px ' + font;
  const safeTitle = _wrapLines(ctx, 'XJTU Courses · ' + label, titleMaxW, 1)[0] || ('XJTU Courses · ' + label);
  ctx.fillText(safeTitle, innerX, pad + 38);

  const countLabel = layout.sectionCount > layout.courseCount
    ? (layout.courseCount + ' 门课程 (' + layout.sectionCount + ' 志愿) · ' + layout.totalCredits + ' 学分')
    : (layout.courseCount + ' 门课程 · ' + layout.totalCredits + ' 学分');
  const subMeta = [
    countLabel,
    layout.seasonLabel,
    NX.state?.batchName || '',
    layout.conflicts.length ? ('⚠ ' + layout.conflicts.length + ' 处冲突') : '无时间冲突',
  ].filter(Boolean).join('   |   ');
  ctx.fillStyle = inkSoft;
  ctx.font = '500 13px ' + font;
  ctx.fillText(subMeta, innerX, pad + 64);

  // Campus Color Legend (right-aligned in header)
  if (layout.campuses.length) {
    let lx = pad + (W - pad * 2) - 26;
    ctx.font = '600 12px ' + font;
    for (let i = layout.campuses.length - 1; i >= 0; i--) {
      const cp = layout.campuses[i];
      const textW = ctx.measureText(cp.name).width;
      const pillW = textW + 28;
      lx -= pillW;
      _drawRoundedRect(ctx, lx, pad + 22, pillW, 24, 12);
      ctx.fillStyle = isDark ? cp.darkBg : cp.bg;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lx + 11, pad + 34, 4, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? cp.darkColor : cp.color;
      ctx.fill();
      ctx.fillStyle = isDark ? cp.darkColor : cp.color;
      ctx.fillText(cp.name, lx + 20, pad + 38);
      lx -= 8;
    }
  }

  // Timetable grid geometry
  const gutterW = 62;
  const boardX = innerX;
  const boardY = pad + headerH;
  const boardW = innerW;
  const colAreaX = boardX + gutterW;
  const colAreaW = boardW - gutterW;
  const colW = colAreaW / layout.daysShown.length;
  const gridY = boardY + dayHeadH;
  const pxPerMin = gridH / Math.max(60, layout.maxEnd - layout.minStart);

  // Day header row
  _drawRoundedRect(ctx, boardX, boardY, boardW, dayHeadH + gridH, 14);
  ctx.strokeStyle = line;
  ctx.stroke();

  ctx.fillStyle = bgSoft;
  ctx.fillRect(boardX + 1, boardY + 1, boardW - 2, dayHeadH - 1);
  ctx.strokeStyle = line;
  ctx.beginPath();
  ctx.moveTo(boardX, gridY);
  ctx.lineTo(boardX + boardW, gridY);
  ctx.stroke();

  ctx.font = '600 13.5px ' + font;
  ctx.textAlign = 'center';
  layout.daysShown.forEach((d, idx) => {
    const cx = colAreaX + idx * colW;
    ctx.fillStyle = inkSoft;
    ctx.fillText(NX.dayLabel(d), cx + colW / 2, boardY + 24);
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(cx, boardY);
      ctx.lineTo(cx, gridY + gridH);
      ctx.strokeStyle = line;
      ctx.stroke();
    }
  });
  ctx.beginPath();
  ctx.moveTo(colAreaX, boardY);
  ctx.lineTo(colAreaX, gridY + gridH);
  ctx.strokeStyle = line;
  ctx.stroke();

  // Horizontal time ticks
  ctx.textAlign = 'right';
  ctx.font = '500 11.5px ' + font;
  for (const t of layout.ticks) {
    const ty = gridY + Math.round((t.min - layout.minStart) * pxPerMin);
    if (ty < gridY || ty > gridY + gridH) continue;
    ctx.fillStyle = faint;
    ctx.fillText(t.label, colAreaX - 10, ty + 4);
    ctx.beginPath();
    ctx.moveTo(colAreaX, ty);
    ctx.lineTo(boardX + boardW, ty);
    ctx.strokeStyle = line;
    ctx.stroke();
  }

  // Course Blocks
  ctx.textAlign = 'left';
  for (const b of layout.blocks) {
    const c = b.course;
    const dayIdx = layout.daysShown.indexOf(b.day);
    if (dayIdx < 0) continue;
    const laneW = colW / (b.lanes || 1);
    const bx = colAreaX + dayIdx * colW + (b.lane || 0) * laneW + 4;
    const bw = laneW - 8;
    const by = gridY + Math.round((b.begin - layout.minStart) * pxPerMin) + 2;
    const bh = Math.max(32, Math.round((b.end - b.begin) * pxPerMin) - 4);

    const fillColor = c.manual ? '#6d28d9' : (NX.pvColorOf ? NX.pvColorOf(c.name) : '#005bac');
    const stripeColor = b.campusStyle ? b.campusStyle.color : '#ffffff';

    _drawRoundedRect(ctx, bx, by, bw, bh, 9);
    ctx.fillStyle = fillColor;
    ctx.fill();

    // Campus color left stripe
    if (!c.manual && b.campusStyle) {
      ctx.save();
      _drawRoundedRect(ctx, bx, by, bw, bh, 9);
      ctx.clip();
      ctx.fillStyle = stripeColor;
      ctx.fillRect(bx, by, 6, bh);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(bx + 6, by, 1, bh);
      ctx.restore();
    }

    if (b.isConflict) {
      _drawRoundedRect(ctx, bx + 1, by + 1, bw - 2, bh - 2, 8);
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.lineWidth = 1;
    } else if (b.isCampusWarn) {
      _drawRoundedRect(ctx, bx + 1, by + 1, bw - 2, bh - 2, 8);
      ctx.save();
      ctx.setLineDash([5, 3]);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    const tx = bx + (c.manual ? 8 : 11);
    const textMaxW = Math.max(36, bw - (c.manual ? 14 : 18));
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 12.5px ' + font;
    const titleLines = _wrapLines(ctx, c.name || c.courseCode || '', textMaxW, bh >= 64 ? 2 : 1);
    let cy = by + 17;
    for (const ln of titleLines) {
      ctx.fillText(ln, tx, cy);
      cy += 15;
    }

    if (bh >= 46) {
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = '500 10.5px ' + font;
      const meta1 = [c.teacher, b.campusStyle?.short ? ('[' + b.campusStyle.short + ']') : '', b.slot].filter(Boolean).join(' · ');
      const metaLines = _wrapLines(ctx, meta1, textMaxW, 1);
      if (metaLines[0]) { ctx.fillText(metaLines[0], tx, cy); cy += 14; }
    }
    if (bh >= 66) {
      ctx.fillStyle = 'rgba(255,255,255,0.84)';
      ctx.font = '400 10px ' + font;
      const meta2 = [b.location, b.weekText].filter(Boolean).join(' · ');
      const locLines = _wrapLines(ctx, meta2, textMaxW, 1);
      if (locLines[0]) ctx.fillText(locLines[0], tx, cy);
    }
  }

  // Footer: Cross-campus warnings & watermark
  const footY = gridY + gridH + 22;
  ctx.font = '500 11.5px ' + font;
  if (layout.campWarns.length) {
    ctx.fillStyle = isDark ? '#fcd34d' : '#9a5b08';
    const extraCount = layout.campWarns.length > 2 ? (' 等共 ' + layout.campWarns.length + ' 处') : '';
    const warnSummary = '🚌 跨校区通勤预警：' + layout.campWarns.slice(0, 2)
      .map(w => `${w.day} ${w.a}(${w.campusA})→${w.b}(${w.campusB}) 仅隔${w.gapMin}分钟`).join('；') + extraCount;
    ctx.fillText(_wrapLines(ctx, warnSummary, innerW, 1)[0] || '', innerX, footY);
  }
  const footLine2Y = layout.campWarns.length ? (footY + 22) : footY + 4;
  ctx.fillStyle = faint;
  ctx.font = '400 11px ' + font;
  const unschedText = layout.unscheduled.length
    ? ('时间待定课程：' + layout.unscheduled.map(c => c.name).join('、') + '   |   ')
    : '';
  ctx.fillText(unschedText + '由 XJTU Courses 纯本地生成 · ' + new Date().toLocaleDateString('zh-CN'), innerX, footLine2Y);

  return layout;
};

NX.triggerBlobDownload = function (blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
};

NX.exportTimetablePng = async function (courses, opts = {}) {
  const list = Array.isArray(courses) ? courses : NX.getPreviewCourses();
  if (!list.length && !(NX.state?.manualEvents || []).length) {
    NX.showXkResult?.({ ok: false, msg: '当前课表为空，无法导出 PNG 图片' });
    return false;
  }
  const label = opts.label || '周课表';
  const theme = opts.theme || NX.state?.$?.('xjtucourses-inner')?.dataset?.theme || 'light';
  const canvas = document.createElement('canvas');
  NX.renderTimetableCanvas(canvas, list, {
    label,
    theme,
    season: opts.season || NX.state?.season || 'winter',
    hideWeekends: opts.hideWeekends ?? Boolean(NX.state?.$?.('nx-pv-hide-weekends')?.checked),
  });
  const filename = 'xjtu-courses-' + _safeFilenamePart(label) + '-' + new Date().toISOString().slice(0, 10) + '.png';
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    NX.showXkResult?.({ ok: false, msg: 'PNG 图片生成失败' });
    return false;
  }
  NX.triggerBlobDownload(blob, filename);
  NX.showXkResult?.({ ok: true, msg: '已导出高清课表 PNG：' + filename });
  return true;
};

NX.downloadTimetableIcs = function (courses, opts = {}) {
  const list = Array.isArray(courses) ? courses : NX.getPreviewCourses();
  if (!list.length && !(NX.state?.manualEvents || []).length) {
    NX.showXkResult?.({ ok: false, msg: '当前课表为空，无法导出 .ics 日历文件' });
    return '';
  }
  const label = opts.label || '周课表';
  const ics = NX.buildTimetableIcs(list, {
    label,
    season: opts.season || NX.state?.season || 'winter',
    termStartDate: opts.termStartDate,
    includeManual: opts.includeManual !== false,
    alarmMinutes: opts.alarmMinutes ?? 0,
  });
  const filename = 'xjtu-courses-' + _safeFilenamePart(label) + '-' + new Date().toISOString().slice(0, 10) + '.ics';
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  NX.triggerBlobDownload(blob, filename);
  NX.showXkResult?.({ ok: true, msg: '已导出标准日历文件：' + filename });
  return ics;
};

NX.alignToMondayYmd = function (ymd) {
  const dt = _parseYmdUtc(ymd);
  if (!dt) return NX.defaultTermStartDate();
  const dow = (dt.getUTCDay() + 6) % 7; // Monday=0..Sunday=6
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.getUTCFullYear() + '-' + _pad2(dt.getUTCMonth() + 1) + '-' + _pad2(dt.getUTCDate());
};

NX.showIcsExportModal = function (courses, label) {
  const list = Array.isArray(courses) ? courses : NX.getPreviewCourses();
  if (!list.length && !(NX.state?.manualEvents || []).length) {
    NX.showXkResult?.({ ok: false, msg: '当前课表为空，请先选课或将课程加入暂存/草稿' });
    return;
  }
  const $ = NX.state?.$;
  const mask = $?.('xjtucourses-modal');
  const title = $?.('xjtucourses-modal-title');
  const body = $?.('xjtucourses-modal-body');
  if (!mask || !title || !body) {
    NX.downloadTimetableIcs(list, { label });
    return;
  }
  const defStart = NX.state?.termStart || NX.defaultTermStartDate();
  title.textContent = '导出标准日历 (.ics) · ' + (label || '周课表');
  body.innerHTML =
    '<div class="nx-manual-form">' +
      '<label>学期第 1 周周一日期（用于精确对齐 1-16 周与单双周日程）' +
        '<input type="date" id="nx-ics-start" class="nx-inp" value="' + NX.esc(defStart) + '">' +
      '</label>' +
      '<div id="nx-ics-dow-warn" class="nx-st err" style="display:none;margin:0"></div>' +
      '<label>课前提醒（VALARM）' +
        '<select id="nx-ics-alarm" class="nx-inp">' +
          '<option value="15" selected>上课前 15 分钟提醒</option>' +
          '<option value="30">上课前 30 分钟提醒</option>' +
          '<option value="0">不添加课前提醒</option>' +
        '</select>' +
      '</label>' +
      '<label style="display:flex;align-items:center;gap:8px;flex-direction:row;font-weight:500">' +
        '<input type="checkbox" id="nx-ics-manual" checked> 同时包含自定义时间占用' +
      '</label>' +
      '<div class="nx-manual-hint">生成的标准 RFC 5545 .ics 文件（UTF-8 75 字节规范折行）可直接导入 Apple 日历、Outlook、Google Calendar 及手机系统日历（纯本地生成）。</div>' +
      '<button type="button" id="nx-ics-confirm" class="nx-ai-btn">下载 .ics 日历文件</button>' +
    '</div>';
  mask.classList.add('show');

  const startEl = $('nx-ics-start');
  const warnEl = $('nx-ics-dow-warn');
  const checkMonday = () => {
    if (!startEl || !warnEl) return;
    const dt = _parseYmdUtc(startEl.value);
    if (!dt) { warnEl.style.display = 'none'; return; }
    const dow = dt.getUTCDay(); // 1 === Monday
    if (dow !== 1) {
      const cn = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][dow];
      const aligned = NX.alignToMondayYmd(startEl.value);
      warnEl.style.display = '';
      warnEl.innerHTML = '⚠ 所选日期是 <b>' + cn + '</b>（非周一），导出后全学期课程会整体偏移。' +
        '<button type="button" class="nx-stage-btn" id="nx-ics-align-mon" style="margin-left:6px;padding:2px 8px;font-size:11px">对齐至 ' + aligned + ' (周一)</button>';
      const alignBtn = $('nx-ics-align-mon');
      if (alignBtn) alignBtn.onclick = () => { startEl.value = aligned; checkMonday(); };
    } else {
      warnEl.style.display = 'none';
    }
  };
  if (startEl) startEl.onchange = checkMonday;
  checkMonday();

  $('nx-ics-confirm').onclick = () => {
    const startVal = startEl?.value || defStart;
    if (NX.state) NX.state.termStart = startVal;
    NX.store?.set?.('termStart', startVal).catch?.(() => {});
    const incManual = Boolean($('nx-ics-manual')?.checked);
    const alarmMinutes = parseInt($('nx-ics-alarm')?.value || '0', 10) || 0;
    NX.downloadTimetableIcs(list, { label, termStartDate: startVal, includeManual: incManual, alarmMinutes });
    mask.classList.remove('show');
  };
};
