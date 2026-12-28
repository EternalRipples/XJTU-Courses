// ═══════════════════════════════════════════════════════════════
// XJTU Courses — Core AI Studio: 三协议适配 + AI 课程搜索与排课
// （仅消费 StandardCourse 与 NX.adapter.schoolName，与教务接口解耦）
// ═══════════════════════════════════════════════════════════════
'use strict';

var NX = (typeof window !== 'undefined' ? (window.NX = window.NX || {}) : (globalThis.NX = globalThis.NX || {}));

NX.AI_FORMATS = {
  chat_completions: {
    id: 'chat_completions',
    label: 'OpenAI Chat Completions',
    suffix: '/chat/completions',
    defaultModel: 'gpt-4o-mini',
    placeholderAuto: 'API Base URL（如 https://api.openai.com/v1 或 https://api.deepseek.com）',
    placeholderExact: '完整接口 URL（如 https://.../v1/chat/completions?api-version=...）',
  },
  responses: {
    id: 'responses',
    label: 'OpenAI Responses API',
    suffix: '/responses',
    defaultModel: 'gpt-4o-mini',
    placeholderAuto: 'API Base URL（如 https://api.openai.com/v1）',
    placeholderExact: '完整接口 URL（如 https://.../v1/responses?api-version=...）',
  },
  anthropic_messages: {
    id: 'anthropic_messages',
    label: 'Anthropic Messages API',
    suffix: '/messages',
    defaultModel: 'claude-sonnet-4-5',
    placeholderAuto: 'API Base URL（如 https://api.anthropic.com 或反代地址）',
    placeholderExact: '完整接口 URL（如 https://api.anthropic.com/v1/messages）',
  },
};

NX.normAiFormat = function (fmt) {
  const f = String(fmt || '').trim().toLowerCase();
  if (f === 'responses' || f === 'response') return 'responses';
  if (f === 'anthropic_messages' || f === 'anthropic' || f === 'messages') return 'anthropic_messages';
  return 'chat_completions';
};

NX.normAiUrlMode = function (mode) {
  return String(mode || '').trim().toLowerCase() === 'exact' ? 'exact' : 'auto';
};

NX.resolveAiEndpoint = function (rawUrl, format, urlMode) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const fmt = NX.normAiFormat(format);
  const mode = NX.normAiUrlMode(urlMode);
  if (mode === 'exact') return trimmed;

  const base = trimmed.replace(/\/+$/, '');
  let pathname = '';
  let hasQueryOrHash = false;
  try {
    const u = new URL(base);
    pathname = u.pathname.replace(/\/+$/, '');
    hasQueryOrHash = Boolean(u.search || u.hash);
  } catch (e) {
    const stripped = base.replace(/^[a-z]+:\/\/[^/]+/i, '');
    pathname = stripped.split(/[?#]/)[0].replace(/\/+$/, '');
    hasQueryOrHash = /[?#]/.test(base);
  }
  if (hasQueryOrHash) return trimmed;

  if (fmt === 'chat_completions') {
    if (/\/chat\/completions$/i.test(pathname)) return base;
    return !pathname ? (base + '/v1/chat/completions') : (base + '/chat/completions');
  }
  if (fmt === 'responses') {
    if (/\/responses$/i.test(pathname)) return base;
    return !pathname ? (base + '/v1/responses') : (base + '/responses');
  }
  if (/\/messages$/i.test(pathname)) return base;
  if (!pathname) return base + '/v1/messages';
  return base + '/messages';
};

NX.buildAiRequest = function (opts) {
  const fmt = NX.normAiFormat(opts.format);
  const mode = NX.normAiUrlMode(opts.urlMode);
  const url = NX.resolveAiEndpoint(opts.api, fmt, mode);
  const meta = NX.AI_FORMATS[fmt];
  const model = String(opts.model || '').trim() || meta.defaultModel;
  const token = String(opts.token || '').trim();
  const systemPrompt = String(opts.systemPrompt || '你是高校选课排课助手，只返回合法 JSON。');
  const userPrompt = String(opts.userPrompt || '');
  const temperature = typeof opts.temperature === 'number' ? opts.temperature : 0.3;

  if (fmt === 'responses') {
    return {
      url,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ model, instructions: systemPrompt, input: userPrompt, temperature }),
      },
    };
  }
  if (fmt === 'anthropic_messages') {
    return {
      url,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': token,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model, max_tokens: 4096, temperature, system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      },
    };
  }
  return {
    url,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
        temperature,
      }),
    },
  };
};

NX.extractAiText = function (data, format) {
  if (!data || typeof data !== 'object') return '';
  const fmt = NX.normAiFormat(format);

  const fromChat = () => {
    const content = data.choices?.[0]?.message?.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map(p => (typeof p === 'string' ? p : (p?.text || ''))).join('');
    return '';
  };
  const fromResponses = () => {
    if (typeof data.output_text === 'string' && data.output_text.trim()) return data.output_text;
    if (Array.isArray(data.output)) {
      const parts = [];
      for (const item of data.output) {
        if (!item) continue;
        if (typeof item.text === 'string') { parts.push(item.text); continue; }
        if (Array.isArray(item.content)) {
          for (const c of item.content) if (typeof c?.text === 'string') parts.push(c.text);
        }
      }
      if (parts.length) return parts.join('\n');
    }
    return '';
  };
  const fromAnthropic = () => {
    if (Array.isArray(data.content)) {
      const parts = data.content.filter(b => b && (b.type === 'text' || typeof b.text === 'string')).map(b => b.text || '');
      if (parts.length) return parts.join('\n');
    }
    return typeof data.completion === 'string' ? data.completion : '';
  };

  const order = fmt === 'responses' ? [fromResponses, fromChat, fromAnthropic]
    : fmt === 'anthropic_messages' ? [fromAnthropic, fromChat, fromResponses]
      : [fromChat, fromResponses, fromAnthropic];
  for (const fn of order) { const out = fn(); if (out && out.trim()) return out; }
  return '';
};

NX.parseAiJson = function (rawText) {
  const cleaned = String(rawText || '').replace(/```json?\s*/gi, '').replace(/```/g, '').trim();
  try { return JSON.parse(cleaned); }
  catch (e) {
    const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('AI 返回内容不是有效 JSON');
  }
};

NX.readAiConfig = function () {
  const $ = NX.state?.$;
  const apiFormat = NX.normAiFormat($?.('xjtucourses-ai-format')?.value);
  const apiUrlMode = NX.normAiUrlMode($?.('xjtucourses-ai-url-mode')?.value);
  const meta = NX.AI_FORMATS[apiFormat];
  const rawModel = ($?.('xjtucourses-model')?.value || '').trim();
  return {
    api: ($?.('xjtucourses-api')?.value || '').trim(),
    apiFormat, apiUrlMode,
    model: rawModel || meta.defaultModel,
    rawModel,
    token: ($?.('xjtucourses-token')?.value || '').trim(),
    pref: ($?.('xjtucourses-pref')?.value || '').trim(),
  };
};

NX.syncAiConfigUi = function () {
  const $ = NX.state?.$;
  if (!$) return;
  const apiEl = $('xjtucourses-api'), fmtEl = $('xjtucourses-ai-format'), modeEl = $('xjtucourses-ai-url-mode');
  const modelEl = $('xjtucourses-model'), prevEl = $('xjtucourses-ai-url-preview');
  const fmt = NX.normAiFormat(fmtEl?.value), mode = NX.normAiUrlMode(modeEl?.value);
  const meta = NX.AI_FORMATS[fmt];

  if (apiEl) apiEl.placeholder = mode === 'exact' ? meta.placeholderExact : meta.placeholderAuto;
  if (modelEl) {
    modelEl.placeholder = fmt === 'anthropic_messages'
      ? '模型名称（如 claude-sonnet-4-5、claude-3-7-sonnet-latest）'
      : '模型名称（如 gpt-4o-mini、deepseek-chat、qwen-plus）';
  }
  if (prevEl) {
    const raw = (apiEl?.value || '').trim();
    if (!raw) {
      prevEl.textContent = mode === 'exact'
        ? '完整地址模式：按输入的完整 URL 原样发送，不自动追加路径'
        : '自动补全模式：将按协议自动补齐 ' + meta.suffix + '（裸域名自动补 /v1）';
    } else {
      prevEl.textContent = (mode === 'exact' ? '原样请求：' : '实际请求：') + NX.resolveAiEndpoint(raw, fmt, mode);
    }
  }
};

NX.saveAiConfig = function () {
  if (!NX.store || !NX.state?.$) return;
  const c = NX.readAiConfig();
  NX.store.set('aiConfig', {
    api: c.api, apiFormat: c.apiFormat, apiUrlMode: c.apiUrlMode,
    model: c.rawModel, token: c.token, pref: c.pref,
  });
};

NX.requestAiJson = async function (opts) {
  const { url, init } = NX.buildAiRequest({
    api: opts.api, format: opts.apiFormat, urlMode: opts.apiUrlMode,
    model: opts.model, token: opts.token,
    systemPrompt: opts.systemPrompt, userPrompt: opts.userPrompt,
    temperature: opts.temperature ?? 0.3,
  });
  if (!url) throw new Error('API 地址无效');
  const resp = await fetch(url, init);
  const rawBody = await resp.text();
  if (!resp.ok) {
    let errDetail = '';
    try { const errObj = JSON.parse(rawBody); errDetail = errObj?.error?.message || errObj?.message || errObj?.detail || ''; }
    catch (e) { errDetail = rawBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
    throw new Error('API HTTP ' + resp.status + (errDetail ? '：' + errDetail.slice(0, 160) : ''));
  }
  let data;
  try { data = JSON.parse(rawBody); } catch (e) { throw new Error('API 响应不是合法 JSON'); }
  const content = NX.extractAiText(data, opts.apiFormat);
  if (!content) throw new Error('API 返回内容为空（请检查协议格式）');
  return NX.parseAiJson(content);
};

NX.aiCourseJson = function (c) {
  const occ = NX.occupancyOf ? NX.occupancyOf(c) : { applied: c.enrolled || 0, cap: c.capacity || 0, remaining: c.remaining || 0 };
  return {
    id: c.id,
    courseCode: c.courseCode,
    name: c.name,
    teacher: c.teacher || '',
    credits: c.credits || 0,
    category: c.category,
    categoryLabel: c.categoryLabel || '',
    section: c.section || undefined,
    campus: c.campusName || '',
    timeText: c.timeText || '',
    location: c.location || '',
    capacity: occ.cap,
    enrolled: occ.applied,
    remaining: occ.remaining,
    volunteers: c.volunteers || undefined,
    selected: !!c.selected,
    selectedRank: c.selectedRank || undefined,
    remark: c.remark || undefined,
  };
};

NX.aiOccupied = function (previewCourses) {
  const out = [];
  const seen = new Set();
  for (const c of (previewCourses || []).concat(NX.state?.manualEvents || [])) {
    for (const r of NX.scheduleRanges(c)) {
      const k = NX.dayLabel(r.day) + ' ' + r.slot + ' (' + (c.name || c.courseCode) + (r.campusName ? '·' + r.campusName : '') + ')';
      if (!seen.has(k)) { seen.add(k); out.push(k); }
    }
  }
  return out;
};

NX.aiSearch = async function () {
  const { esc, state, findPreviewConflicts, addToStage } = NX;
  const $ = state.$;
  const cfg = NX.readAiConfig();
  const prompt = $('xjtucourses-ai-search-prompt')?.value?.trim() || '';
  const st = $('xjtucourses-ai-search-st');
  const results = $('xjtucourses-ai-search-results');
  const btn = $('xjtucourses-ai-search');
  const school = NX.adapter?.schoolName || '高校';

  if (!cfg.api || !cfg.token) { st.className = 'nx-st err'; st.textContent = '请先填写 API 地址与 Token'; return; }
  if (!prompt) { st.className = 'nx-st err'; st.textContent = '请输入你想寻找的课程描述'; return; }

  NX.saveAiConfig();
  st.className = 'nx-st';
  st.innerHTML = '<span class="nx-spin"></span> AI 正在检索推荐（' + esc(NX.AI_FORMATS[cfg.apiFormat].label) + '）…';
  btn.disabled = true;
  results.innerHTML = '';

  try {
    const candidates = (state._lastFiltered && state._lastFiltered.length) ? state._lastFiltered : state.allCourses;
    const occupied = NX.aiOccupied(NX.getPreviewCourses());
    const payloadList = candidates.slice(0, 160).map(c => {
      const conf = findPreviewConflicts(c);
      return Object.assign(NX.aiCourseJson(c), { conflict: conf.length > 0, conflictWith: conf.map(x => x.name).join(', ') });
    });

    const userPrompt = '你是' + school + '选课 AI 助手。\n\n' +
      '## 当前轮次与校区\n- 轮次：' + (state.batchName || state.batchCode) + '（' + (state.isPreselectPhase ? '预选志愿阶段' : '即选即得阶段') + '）\n' +
      '- 默认校区：' + NX.campusNameOf(state.campusId) + '\n\n' +
      '## 当前预览课表已占用时段\n' + (occupied.length ? occupied.join('、') : '无') + '\n\n' +
      '## 候选教学班（共 ' + payloadList.length + ' 门）\n' + JSON.stringify(payloadList) + '\n\n' +
      '## 学生需求\n' + prompt + '\n\n## 学生偏好\n' + (cfg.pref || '无特殊偏好') + '\n\n' +
      '请优先推荐不冲突、避免跨校区赶课、余量充足或口碑较好的教学班。\n' +
      '返回纯 JSON（不要 markdown 围栏）：\n' +
      '{"recommendations":[{"id":"教学班ID","name":"课名","reason":"推荐理由","conflict":false,"conflictWith":""}],"summary":"总体建议"}\n最多推荐 8 门。';

    const result = await NX.requestAiJson({ ...cfg, systemPrompt: '你是' + school + '选课助手，只返回合法 JSON。', userPrompt, temperature: 0.3 });
    const recs = result.recommendations || [];
    if (!recs.length) {
      results.innerHTML = '<div class="nx-st">未找到匹配课程</div>';
    } else {
      results.innerHTML = (result.summary ? '<div class="nx-st ok" style="margin-bottom:8px">' + esc(result.summary) + '</div>' : '') +
        recs.map(r => {
          const rid = r.id || r.teachingClassID;
          const course = NX.getCourseById(rid);
          const isConflict = r.conflict || (course && findPreviewConflicts(course).length > 0);
          const warnHtml = isConflict ? '<div class="nx-ai-rec-warn">与 ' + esc(r.conflictWith || '预览课表') + ' 时间冲突</div>' : '';
          const addBtn = course && !course.selected ? '<button type="button" class="nx-stage-btn" data-ai-stage="' + esc(course.id) + '" style="margin-top:6px;font-size:11px">＋ 加入暂存</button>' : '';
          return '<div class="nx-ai-rec ' + (isConflict ? 'is-conflict' : 'is-safe') + '">' +
            '<div class="nx-ai-rec-head"><strong>' + esc(r.name || course?.name || '') + '</strong><span>' + esc(course?.courseCode || rid || '') + '</span></div>' +
            (course ? '<div class="nx-ai-rec-meta">' + esc([course.teacher, course.campusName, course.timeText].filter(Boolean).join(' · ')) + '</div>' : '') +
            '<div class="nx-ai-rec-reason">' + esc(r.reason || '') + '</div>' + warnHtml + addBtn + '</div>';
        }).join('');
      results.querySelectorAll('[data-ai-stage]').forEach(b => { b.onclick = () => addToStage(b.dataset.aiStage); });
    }
    st.className = 'nx-st ok';
    st.textContent = '已生成 ' + recs.length + ' 条推荐';
  } catch (e) {
    st.className = 'nx-st err'; st.textContent = e.message || 'AI 请求失败';
  } finally { btn.disabled = false; }
};

NX.callAI = async function () {
  const { esc, state, detectConflicts, detectCrossCampusWarnings } = NX;
  const $ = state.$;
  const cfg = NX.readAiConfig();
  const st = $('xjtucourses-ai-st');
  const btn = $('xjtucourses-ai');
  const school = NX.adapter?.schoolName || '高校';
  if (!cfg.api || !cfg.token) { st.className = 'nx-st err'; st.textContent = '请先填写 API 地址与 Token'; return; }

  NX.saveAiConfig();
  st.className = 'nx-st';
  st.innerHTML = '<span class="nx-spin"></span> AI 正在编排课表方案（' + esc(NX.AI_FORMATS[cfg.apiFormat].label) + '）…';
  btn.disabled = true;

  try {
    const selected = state.allCourses.filter(c => c.selected).map(NX.aiCourseJson);
    const pool = state.allCourses.slice(0, 220).map(NX.aiCourseJson);
    const occupied = NX.aiOccupied(NX.getPreviewCourses());
    const gradeLabel = state.GRADE ? ['', '大一', '大二', '大三', '大四', '大五'][state.GRADE] : '未填写';

    const userPrompt = '你是' + school + '智能排课助手。请基于以下候选数据生成一套无时间冲突、避免跨校区赶课的推荐选课方案。\n\n' +
      '## 学生信息\n- 年级：' + gradeLabel + '\n- 默认校区：' + NX.campusNameOf(state.campusId) + '\n- 当前轮次：' + (state.batchName || state.batchCode) + '\n\n' +
      '## 当前已选\n' + (selected.length ? JSON.stringify(selected) : '无') + '\n\n' +
      '## 已占用时段\n' + (occupied.length ? occupied.join('、') : '无') + '\n\n' +
      '## 已加载候选课程\n' + JSON.stringify(pool) + '\n\n' +
      '## 偏好\n' + (cfg.pref || '均衡学分与作息') + '\n\n' +
      '返回纯 JSON（不要 markdown 围栏）：\n' +
      '{"courses":[{"id":"教学班ID","selectedRank":1,"reason":"理由"}],"total_credits":24,"summary":"方案说明","suggestions":["建议"]}';

    const schedule = await NX.requestAiJson({ ...cfg, systemPrompt: '你是' + school + '智能排课助手，只返回合法 JSON。', userPrompt, temperature: 0.3 });
    const chosen = [];
    for (const item of schedule.courses || []) {
      const live = NX.getCourseById(item.id || item.teachingClassID);
      if (live) chosen.push(NX.snapshotCourseForStage(live, item.selectedRank ?? item.chooseVolunteer ?? 1));
    }
    if (!chosen.length) { st.className = 'nx-st err'; st.textContent = 'AI 未匹配到已加载的候选教学班，请先加载更多分类后重试'; return; }

    state.stageCart = chosen;
    await NX.store.set('stageCart', state.stageCart);
    NX.invalidatePreview();
    NX.renderStageCart?.();
    NX.renderPreviewTT?.(state.stageCart, 'AI 推荐方案');
    NX.updateStudioStats?.();
    await NX.saveDraftByName('AI 推荐方案', chosen);

    const confs = detectConflicts(chosen);
    const campWarn = detectCrossCampusWarnings(chosen);
    st.className = confs.length ? 'nx-st err' : 'nx-st ok';
    const aiLoadText = NX.formatCourseLoadText ? NX.formatCourseLoadText(chosen) : (chosen.length + ' 门课 · ' + chosen.reduce((s, c) => s + (Number(c.credits) || 0), 0) + ' 学分');
    let msg = 'AI 方案已生成并写入暂存箱与草稿：共 ' + aiLoadText;
    if (confs.length) msg += '\n⚠ 检测到 ' + confs.length + ' 处时间冲突，请微调';
    if (campWarn.length) msg += '\n🚌 检测到 ' + campWarn.length + ' 处跨校区紧邻提醒';
    if (schedule.summary) msg += '\n' + schedule.summary;
    if (Array.isArray(schedule.suggestions) && schedule.suggestions.length) msg += '\n建议：' + schedule.suggestions.join('；');
    st.textContent = msg;
  } catch (e) {
    st.className = 'nx-st err'; st.textContent = e.message || 'AI 排课失败';
  } finally { btn.disabled = false; }
};
