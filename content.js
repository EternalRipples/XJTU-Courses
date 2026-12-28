// ═══════════════════════════════════════════════════════════════
// XJTU Courses — Workbench Entry: 通用 Shadow DOM 工作台壳层与事件编排
// 完全经 NX.adapter 驱动：品牌、分类、作息、接口调用均来自注册的适配层
// ═══════════════════════════════════════════════════════════════
(async function () {
'use strict';

if (typeof window === 'undefined' || window.parent !== window) return;
if (!NX.adapter) { console.warn(NX.TAG, 'No adapter registered, aborting.'); return; }

const adapter = NX.adapter;
const env = adapter.detectSiteEnv(location);
if (!env.ok) return;

const { browser: _browser, TAG, store, state, esc } = NX;
state.BASE = env.base;
state.siteEnv = env;

console.log(TAG, NX.BUILD, '[' + adapter.id + '] loading on', location.href);

// ─── Load CSS ─────────────────────────────────────────────────
let cssText = '';
try {
  const cssUrl = _browser?.runtime?.getURL ? _browser.runtime.getURL('content.css') : (state.BASE + '/content.css');
  const resp = await fetch(cssUrl);
  if (resp.ok) cssText = await resp.text();
} catch (e) {
  console.warn(TAG, 'CSS load failed:', e);
}

// 动态渲染来自 adapter 的分类芯片与作息选项
const categoryChipsHtml = (adapter.categories || []).map((c, idx) =>
  '<button type="button" class="nx-chip' + (idx === 0 ? ' on' : '') + '" data-f="' + esc(c.code) + '">' + esc(c.label) + '</button>'
).join('');

const seasonOptionsHtml = Object.values(adapter.seasons || {}).map(s =>
  '<option value="' + esc(s.id) + '">' + esc(s.label) + '</option>'
).join('');

// ─── Workbench HTML Template ──────────────────────────────────
const HTML = `
<div id="xjtucourses-inner">
  <button type="button" id="xjtucourses-launch" title="打开 / 收起 ${esc(adapter.schoolName)} 选课工作台（快捷键 Esc 收起回原页）" aria-expanded="false">
    <span class="xjtu-logo"><span class="tu">${esc(adapter.shortName)}</span><span class="word">Courses</span></span>
    <span class="nx-fab-text">选课工作台</span>
  </button>
  <div id="xjtucourses-toast" class="nx-toast" role="status" aria-live="polite"></div>

  <div id="xjtucourses-dashboard">
    <div class="nx-modal-mask" id="xjtucourses-modal">
      <div class="nx-modal">
        <div class="nx-modal-head">
          <div class="nx-modal-title" id="xjtucourses-modal-title">课程详情</div>
          <button type="button" class="nx-modal-close" id="xjtucourses-modal-close">✕</button>
        </div>
        <div class="nx-modal-body" id="xjtucourses-modal-body"></div>
      </div>
    </div>

    <div class="nx-modal-mask" id="xjtucourses-drop-modal">
      <div class="nx-modal" style="width:430px">
        <div class="nx-modal-head">
          <span class="nx-modal-title" style="color:var(--nx-red)">退选确认</span>
          <button type="button" class="nx-modal-close" id="xjtucourses-drop-no">✕</button>
        </div>
        <div style="padding:22px 24px 6px;text-align:center">
          <div style="font-size:40px;line-height:1;margin-bottom:12px">⚠️</div>
          <div style="font-size:16px;font-weight:700;color:var(--nx-ink);margin-bottom:8px" id="xjtucourses-drop-title2">确认退选该课程？</div>
          <div style="font-size:12px;color:var(--nx-ink-soft);line-height:1.6;white-space:pre-line" id="xjtucourses-drop-sub"></div>
        </div>
        <div style="display:flex;gap:10px;padding:18px 24px 22px;justify-content:center">
          <button type="button" class="nx-stage-btn" id="xjtucourses-drop-no2" style="min-width:116px;height:36px">取消</button>
          <button type="button" class="nx-stage-btn" id="xjtucourses-drop-ok" style="min-width:116px;height:36px;background:var(--nx-red);color:#fff;border:none">确认退选</button>
        </div>
      </div>
    </div>

    <div class="nx-header">
      <div class="nx-logo">
        <span class="xjtu-logo"><span class="tu">${esc(adapter.shortName)}</span><span class="word">Courses</span></span>
        <span id="nx-build-tag">${esc(NX.BUILD)}</span>
        ${NX.isReadOnly() ? '<span id="xjtucourses-readonly-badge" class="nx-ro-badge" title="' + esc(NX.READ_ONLY_MSG) + '">🔒 只读联调模式（已禁止提交/退课）</span>' : ''}
        <span id="xjtucourses-phase-tag" style="display:none"></span>
      </div>
      <div class="nx-header-actions">
        <span id="xjtucourses-cache-info" class="nx-cache-info"></span>
        <div class="nx-pill-group">
          <select id="xjtucourses-batch" class="nx-sem-select" title="切换选课轮次"></select>
          <select id="xjtucourses-campus" class="nx-sem-select" style="max-width:105px" title="切换查询校区"></select>
          <button type="button" id="xjtucourses-grade" class="nx-ghost-btn" title="设置年级（供 AI 排课参考）">年级</button>
          <button type="button" id="xjtucourses-refresh" class="nx-ghost-btn" title="手动刷新当前分类课程与已选课表">刷新</button>
          ${(NX.isReadOnly() || NX.DIAG_EXPORT_ENABLED) ? '<button type="button" id="xjtucourses-export-diag" class="nx-ghost-btn nx-diag-btn" title="导出已脱敏的接口结构与志愿口径实测报告（先预览确认）">导出脱敏诊断</button>' : ''}
          <button type="button" id="xjtucourses-theme" class="nx-ghost-btn" title="切换浅色 / 深色主题">浅色</button>
          <button type="button" id="xjtucourses-check-update" class="nx-ghost-btn">检查更新</button>
          <a class="nx-ghost-btn" href="https://github.com/${esc(NX.GITHUB_REPO)}" target="_blank" rel="noopener noreferrer" title="GitHub 仓库" aria-label="GitHub 仓库">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
          </a>
          <button type="button" class="nx-exit" id="xjtucourses-exit">返回原系统</button>
        </div>
      </div>
    </div>

    <div class="nx-studio-bar">
      <div class="nx-stat-pills">
        <button type="button" class="nx-stat-pill" id="nx-stat-selected">已选 0 门 · 0 学分</button>
        <button type="button" class="nx-stat-pill" id="nx-stat-stage">暂存 0 门 · 草稿 0 份</button>
        <button type="button" class="nx-stat-pill" id="nx-stat-pinned">关注余量 0 门</button>
      </div>
      <div id="nx-unverified-notice" class="nx-round-notice" style="display:none" role="note"></div>
    </div>

    <div class="nx-main" id="nx-two-col">
      <div class="nx-left" id="nx-left-col">
        <div class="nx-search-bar">
          <div class="nx-search-row">
            <div class="nx-search-wrap">
              <input type="text" class="nx-search" id="xjtucourses-search" placeholder="搜索课名、教师、课号、教室或开课学院…">
              <button type="button" class="nx-search-clear" id="xjtucourses-search-clear" aria-label="清空搜索">×</button>
              <div class="nx-suggest" id="xjtucourses-suggest"></div>
            </div>
            <button type="button" id="nx-filter-toggle" class="nx-filter-btn" aria-expanded="false">更多筛选</button>
          </div>
          <div class="nx-filters" id="xjtucourses-filters">
            ${categoryChipsHtml}
            <button type="button" class="nx-chip" data-f="ALL">全部已载</button>
            <button type="button" class="nx-chip" data-f="available">有余量</button>
            <button type="button" class="nx-chip" data-f="selected">已选</button>
            <button type="button" class="nx-chip" data-f="favorites">只看收藏</button>
            <button type="button" class="nx-chip" data-f="pinned">关注余量</button>
          </div>
          <div id="nx-filter-body" class="nx-filter-details" style="display:none">
            <fieldset class="nx-weekday-filter" id="nx-filter-weekdays">
              <legend>上课星期</legend>
              <div class="nx-weekday-options">
                ${[...'一二三四五六日'].map((d, i) => '<label class="nx-weekday-option"><input type="checkbox" value="' + (i + 1) + '"><span>周' + d + '</span></label>').join('')}
                <select id="nx-filter-day-mode" class="nx-zy-select"><option value="include">包含所选</option><option value="exclude">排除所选</option></select>
                <button type="button" id="nx-filter-day-clear" class="nx-stage-btn" disabled>清空</button>
              </div>
            </fieldset>
            <div class="nx-filter-grid">
              <select id="nx-filter-campus" class="nx-zy-select"><option value="">校区：全部</option></select>
              <select id="nx-filter-section" class="nx-zy-select" style="display:none"><option value="">通识板块：全部</option></select>
              <select id="nx-filter-conflict" class="nx-zy-select"><option value="">冲突：不限</option><option value="noconflict">仅无冲突</option><option value="conflict">仅冲突</option></select>
              <select id="nx-filter-credits" class="nx-zy-select"><option value="">学分：全部</option><option value="1">1 学分</option><option value="2">2 学分</option><option value="3">3 学分</option><option value="4">4 学分</option><option value="5+">5+ 学分</option></select>
              <select id="nx-filter-period" class="nx-zy-select"><option value="">节次：不限</option><option value="1-2">1-2 节</option><option value="3-4">3-4 节</option><option value="5-6">5-6 节</option><option value="7-8">7-8 节</option><option value="9-10">9-10 节</option><option value="11-12">11-12 节</option></select>
              <select id="nx-filter-avail" class="nx-zy-select"><option value="">余量：不限</option><option value="only">仅看有余量</option></select>
              <select id="nx-sort-by" class="nx-zy-select"><option value="">排序：默认顺序</option><option value="rem_desc">余量 多→少</option><option value="ratio_asc">竞争比 低→高</option><option value="credits_desc">学分 高→低</option></select>
            </div>
            <input type="text" id="nx-filter-remark" class="nx-inp" style="padding:6px 10px;font-size:12px" placeholder="按教学楼 / 备注 / 课程性质关键词过滤">
            <div class="nx-filter-hint">支持按单双周精确判冲，并自动识别同日跨校区紧邻赶课风险。</div>
          </div>
        </div>
        <div class="nx-list" id="xjtucourses-list"><div class="nx-empty">点击右下角启动按钮打开工作台</div></div>
      </div>

      <div class="nx-col-divider" id="nx-col-divider" role="separator" aria-orientation="vertical" title="拖动调节左右栏宽度 · 双击重置"><span class="nx-col-divider-line"></span></div>

      <div class="nx-right" id="nx-right-col">
        <div class="nx-rtabs-bar">
          <div class="nx-rtabs" id="xjtucourses-rtabs" role="tablist">
            <button type="button" class="nx-rtab active" data-rtab="preview" role="tab" aria-selected="true">课表预览</button>
            <button type="button" class="nx-rtab" data-rtab="volunteer" role="tab" aria-selected="false">志愿/关注<span class="nx-rtab-cnt" id="nx-pin-tab-cnt">0</span></button>
            <button type="button" class="nx-rtab" data-rtab="stage" role="tab" aria-selected="false">暂存箱<span class="nx-rtab-cnt" id="nx-stage-tab-cnt">0</span></button>
            <button type="button" class="nx-rtab" data-rtab="drafts" role="tab" aria-selected="false">草稿<span class="nx-rtab-cnt" id="nx-draft-tab-cnt">0</span></button>
            <button type="button" class="nx-rtab" data-rtab="ai" role="tab" aria-selected="false">AI 助手</button>
          </div>
        </div>

        <div class="nx-right-scroll">
          <div class="nx-rtab-pane active" data-rtab-pane="preview">
            <div class="nx-panel-card">
              <div class="nx-pv-head">
                <div class="nx-pv-title-group">
                  <span class="nx-pv-title">周课表预览</span>
                  <span class="nx-pv-summary" id="nx-pv-summary">0 门 · 0 学分</span>
                  <span id="xjtucourses-preview-info" class="nx-pv-mode-label" style="display:none"></span>
                </div>
                <div class="nx-pv-seg">
                  <button type="button" class="nx-pv-seg-btn active" id="nx-pv-mode-selected">当前已选</button>
                  <button type="button" class="nx-pv-seg-btn" id="nx-pv-mode-stage">预览暂存</button>
                  <button type="button" class="nx-pv-seg-btn" id="nx-pv-mode-draft" style="display:none">草稿</button>
                </div>
              </div>
              <div class="nx-pv-bar">
                <div class="nx-pv-bar-left">
                  <span class="nx-conflict-pill is-ok" id="nx-pv-conflict-pill">无时间冲突</span>
                  <div class="nx-pv-vol-seg" id="nx-pv-vol-seg" style="display:none" role="group" aria-label="多志愿课表显示切换">
                    <button type="button" class="nx-pv-seg-btn active" id="nx-pv-vol-primary" title="每门课仅显示最高优先级志愿，避免同课备选志愿挤占课表">主志愿</button>
                    <button type="button" class="nx-pv-seg-btn" id="nx-pv-vol-all" title="展开显示所有已填报的平行备选志愿">全部志愿</button>
                  </div>
                  <button type="button" class="nx-stage-btn" id="xjtucourses-preview-reset" style="display:none">返回当前已选</button>
                </div>
                <div class="nx-pv-bar-right">
                  <select id="nx-pv-season" class="nx-zy-select" title="切换教学作息时间表">${seasonOptionsHtml}</select>
                  <label class="nx-pv-weekend-option"><input type="checkbox" id="nx-pv-hide-weekends">隐藏周末</label>
                  <button type="button" class="nx-stage-btn" id="nx-pv-export-png" title="导出当前课表为高清 PNG 图片">导出 PNG</button>
                  <button type="button" class="nx-stage-btn" id="nx-pv-export-ics" title="导出当前课表为标准 .ics 日历文件">导出 .ics</button>
                  <button type="button" class="nx-stage-btn" id="xjtucourses-add-manual">＋ 添加占用</button>
                </div>
              </div>
              <div id="xjtucourses-preview-tt"><div class="nx-pv-empty">加载完成后自动生成周课表</div></div>
            </div>
          </div>

          <div class="nx-rtab-pane" data-rtab-pane="volunteer">
            <div class="nx-panel-card" id="nx-vol-card">
              <div class="nx-vol-head">
                <div class="nx-sec-title" style="margin:0">预选志愿优化 <span class="nx-stage-sub" id="nx-volunteer-count"></span></div>
                <span class="nx-vol-head-tip">多志愿级联估算 · 锁定班次不参与重排</span>
              </div>
              <div id="nx-volunteer-list"></div>
            </div>

            <div class="nx-panel-card" id="nx-pin-card">
              <div class="nx-vol-head" style="margin-bottom:10px">
                <div class="nx-sec-title" style="margin:0">关注课程 · 手动查余量 <span class="nx-stage-sub" id="nx-pin-count">0 门</span></div>
                <span class="nx-vol-head-tip">纯人工触发（10 秒冷却，绝不自动轮询或自动抢课）</span>
              </div>
              <div class="nx-watch-controls">
                <button type="button" class="nx-stage-btn is-primary" id="nx-pin-refresh">手动查询全部余量</button>
                <button type="button" class="nx-stage-btn" id="nx-pin-clear">清空关注</button>
              </div>
              <div id="nx-pin-list"></div>
              <div id="nx-pin-logs" class="nx-watch-log">暂无手动查询记录</div>
            </div>
          </div>

          <div class="nx-rtab-pane" data-rtab-pane="stage">
            <div class="nx-panel-card">
              <div class="nx-stage-summary-bar">
                <div class="nx-stage-summary-meta">
                  <span class="nx-sec-title" style="margin:0">暂存箱</span>
                  <span class="nx-stage-sub" id="nx-stage-summary">0 门课程 · 0 个班次</span>
                </div>
                <div class="nx-stage-top-acts">
                  <button type="button" class="nx-stage-btn is-primary" id="xjtucourses-preview-stage">预览暂存</button>
                  <button type="button" class="nx-stage-btn" id="xjtucourses-export">导出 JSON</button>
                  <button type="button" class="nx-stage-btn" id="xjtucourses-import">导入 JSON</button>
                </div>
              </div>
              <div id="xjtucourses-import-area" class="nx-import-box" style="display:none">
                <textarea class="nx-inp nx-ta" id="xjtucourses-import-data" placeholder="粘贴导出的 JSON 课表数据…" style="font-size:11.5px"></textarea>
                <div style="display:flex;gap:6px;margin-top:8px">
                  <button type="button" class="nx-stage-btn is-primary" id="xjtucourses-import-confirm">确认导入</button>
                  <button type="button" class="nx-stage-btn" id="xjtucourses-import-cancel">取消</button>
                </div>
              </div>
              <div id="xjtucourses-stage-list" class="nx-stage-groups"></div>
              <div id="xjtucourses-stage-conflict" style="margin-top:8px"></div>
              <div class="nx-stage-draft-bar">
                <input type="text" class="nx-inp" id="xjtucourses-draft-name" placeholder="输入草稿名称（如：主力方案A）" style="flex:1;min-width:130px">
                <button type="button" class="nx-stage-btn is-primary" id="xjtucourses-save-draft">存为草稿</button>
                <button type="button" class="nx-stage-btn" id="xjtucourses-save-selected">存当前已选</button>
              </div>
            </div>
            <div class="nx-panel-card">
              <div class="nx-sec-title">学分构成与通识板块统计</div>
              <div id="nx-credit-breakdown"></div>
            </div>
          </div>

          <div class="nx-rtab-pane" data-rtab-pane="drafts">
            <div class="nx-panel-card">
              <div class="nx-stage-summary-bar" style="margin-bottom:12px">
                <div class="nx-stage-summary-meta">
                  <span class="nx-sec-title" style="margin:0">选课草稿（最多 5 份）</span>
                  <span class="nx-stage-sub">支持对比预览、JSON 分享与人工确认差量提交</span>
                </div>
                <button type="button" class="nx-stage-btn" id="nx-draft-save-cur">＋ 存当前已选为草稿</button>
              </div>
              <div id="xjtucourses-drafts"></div>
            </div>
          </div>

          <div class="nx-rtab-pane" data-rtab-pane="ai">
            <div class="nx-panel-card">
              <div class="nx-sec-title">AI 接口配置（支持三协议）</div>
              <div class="nx-ai">
                <div class="nx-ai-row">
                  <label class="nx-ai-field">
                    <span>协议格式</span>
                    <select class="nx-zy-select" id="xjtucourses-ai-format">
                      <option value="chat_completions">Chat Completions (/chat/completions)</option>
                      <option value="responses">Responses API (/responses)</option>
                      <option value="anthropic_messages">Anthropic Messages (/messages)</option>
                    </select>
                  </label>
                  <label class="nx-ai-field">
                    <span>接口路径模式</span>
                    <select class="nx-zy-select" id="xjtucourses-ai-url-mode">
                      <option value="auto">默认补全（填 Base URL）</option>
                      <option value="exact">完整自定义 URL（原样发送）</option>
                    </select>
                  </label>
                </div>
                <label class="nx-ai-field"><span>API 地址</span><input type="text" class="nx-inp" id="xjtucourses-api"></label>
                <div id="xjtucourses-ai-url-preview" class="nx-ai-url-preview"></div>
                <button type="button" class="nx-stage-btn" id="xjtucourses-ai-auth-btn" style="display:none;align-self:flex-start;font-size:11.5px">授权该域名（支持中转站/Ollama）</button>
                <div class="nx-ai-row">
                  <label class="nx-ai-field"><span>模型名称</span><input type="text" class="nx-inp" id="xjtucourses-model"></label>
                  <label class="nx-ai-field"><span>API Token / Key</span><input type="password" class="nx-inp" id="xjtucourses-token" placeholder="仅保存在本地浏览器"></label>
                </div>
                <label class="nx-ai-field"><span>个人选课偏好</span><textarea class="nx-inp nx-ta" id="xjtucourses-pref" placeholder="例如：偏好同一校区、周五下午空出来、控制总学分"></textarea></label>
              </div>
            </div>
            <div class="nx-panel-card">
              <div class="nx-sec-title">AI 课程搜索推荐</div>
              <div class="nx-ai">
                <textarea class="nx-inp nx-ta" id="xjtucourses-ai-search-prompt" placeholder="描述你想寻找的课程条件…" style="min-height:54px"></textarea>
                <button type="button" class="nx-ai-btn" id="xjtucourses-ai-search">AI 搜索推荐</button>
                <div id="xjtucourses-ai-search-st" class="nx-st"></div>
                <div id="xjtucourses-ai-search-results"></div>
              </div>
            </div>
            <div class="nx-panel-card">
              <div class="nx-sec-title">AI 智能排课</div>
              <div class="nx-ai">
                <button type="button" class="nx-ai-btn" id="xjtucourses-ai">AI 生成完整排课方案</button>
                <div id="xjtucourses-ai-st" class="nx-st"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
`;

// ─── Mount Shadow DOM ─────────────────────────────────────────
const host = document.createElement('div');
host.id = 'xjtucourses-host';
host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;font-size:14px;line-height:1.5;';
(document.documentElement || document.body).appendChild(host);
const shadow = host.attachShadow({ mode: 'open' });
state.host = host;
state.shadow = shadow;
state.$ = id => shadow.getElementById(id);
shadow.innerHTML = '<style>' + cssText + '</style>' + HTML;

const $ = state.$;

function toggle(show) {
  const db = $('xjtucourses-dashboard');
  const btn = $('xjtucourses-launch');
  const fabText = btn?.querySelector('.nx-fab-text');
  if (show) {
    db.classList.add('active');
    host.style.pointerEvents = 'all';
    if (btn) {
      btn.classList.add('is-minimizer');
      btn.setAttribute('aria-expanded', 'true');
      btn.title = '一键收起工作台，无损回到原生选课页（快捷键 Esc）';
      if (fabText) fabText.textContent = '收起回原页 · Esc';
    }
  } else {
    db.classList.remove('active');
    host.style.pointerEvents = 'none';
    if (btn) {
      btn.classList.remove('is-minimizer');
      btn.setAttribute('aria-expanded', 'false');
      btn.title = '打开 ' + adapter.schoolName + ' 选课工作台';
      if (fabText) fabText.textContent = '选课工作台';
    }
  }
}
NX.toggleDashboard = toggle;

NX.updateSearchClear = function () {
  const clr = $('xjtucourses-search-clear');
  if (clr) clr.classList.toggle('show', Boolean($('xjtucourses-search')?.value));
};

NX.updateStudioStats = function () {
  const sel = (state.allCourses || []).filter(c => c.selected);
  const selPill = $('nx-stat-selected');
  if (selPill) selPill.textContent = NX.formatCourseLoadText(sel, '已选');

  const stageLen = (state.stageCart || []).length;
  const draftLen = (state.savedDrafts || []).length;
  const pinLen = (state.pinnedCourses || []).length;

  const stagePill = $('nx-stat-stage');
  if (stagePill) { stagePill.textContent = '暂存 ' + stageLen + ' 门 · 草稿 ' + draftLen + ' 份'; stagePill.classList.toggle('is-accent', stageLen > 0); }
  const pinPill = $('nx-stat-pinned');
  if (pinPill) { pinPill.textContent = '关注余量 ' + pinLen + ' 门'; pinPill.classList.toggle('is-accent', pinLen > 0); }

  const syncCnt = (id, n) => { const el = $(id); if (el) { el.textContent = String(n); el.classList.toggle('has-count', n > 0); } };
  syncCnt('nx-stage-tab-cnt', stageLen);
  syncCnt('nx-draft-tab-cnt', draftLen);
  syncCnt('nx-pin-tab-cnt', pinLen);

  const pvDraftBtn = $('nx-pv-mode-draft');
  if (pvDraftBtn) { pvDraftBtn.style.display = draftLen > 0 ? '' : 'none'; pvDraftBtn.textContent = '草稿 (' + draftLen + ')'; }
};

NX.switchRightTab = function (tab) {
  const valid = ['preview', 'volunteer', 'stage', 'drafts', 'ai'].includes(tab) ? tab : 'preview';
  state.rightTab = valid;
  shadow.querySelectorAll('.nx-rtab').forEach(btn => {
    const on = btn.dataset.rtab === valid;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  shadow.querySelectorAll('.nx-rtab-pane').forEach(pane => pane.classList.toggle('active', pane.dataset.rtabPane === valid));
  if (valid === 'volunteer') { NX.renderVolunteerList(); NX.renderPinnedPanel(); }
};

NX.syncHeaderControls = function () {
  const batchSel = $('xjtucourses-batch');
  if (batchSel) {
    const list = state.batches.length ? state.batches : (state.batchCode ? [{ code: state.batchCode, name: state.batchName || state.batchCode }] : []);
    batchSel.innerHTML = list.map(b => '<option value="' + esc(b.code) + '"' + (b.code === state.batchCode ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('');
  }
  const campusSel = $('xjtucourses-campus');
  const filterCampusSel = $('nx-filter-campus');
  const cList = state.campusList?.length ? state.campusList : (adapter.defaultCampuses || []);
  if (campusSel) {
    campusSel.innerHTML = cList.map(c => '<option value="' + esc(c.code) + '"' + (String(c.code) === String(state.campusId) ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('');
  }
  if (filterCampusSel) {
    const prev = filterCampusSel.value;
    filterCampusSel.innerHTML = '<option value="">校区：全部</option>' + cList.map(c => '<option value="' + esc(c.code) + '">' + esc(c.name) + '</option>').join('');
    if (prev) filterCampusSel.value = prev;
  }
  const filterSecSel = $('nx-filter-section');
  if (filterSecSel) {
    const sections = Array.from(new Set((state.allCourses || []).map(c => c.section).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const prev = filterSecSel.value;
    filterSecSel.style.display = sections.length ? '' : 'none';
    filterSecSel.innerHTML = '<option value="">通识板块：全部</option>' + sections.map(s => '<option value="' + esc(s) + '">' + esc(s) + '</option>').join('');
    if (prev && sections.includes(prev)) filterSecSel.value = prev;
  }
  const phaseTag = $('xjtucourses-phase-tag');
  if (phaseTag) { phaseTag.style.display = 'inline'; phaseTag.textContent = state.isPreselectPhase ? '预选志愿模式' : '即选即得 · 余量模式'; }
  const cacheEl = $('xjtucourses-cache-info');
  if (cacheEl) {
    cacheEl.textContent = [state.studentName || state.studentCode, NX.campusNameOf(state.campusId), '已载 ' + state.allCourses.length + ' 班'].filter(Boolean).join(' · ');
  }
  if (state.enabledCategories) {
    shadow.querySelectorAll('.nx-chip[data-f]').forEach(ch => {
      const code = ch.dataset.f;
      if (code && Object.prototype.hasOwnProperty.call(state.enabledCategories, code)) {
        const closed = state.enabledCategories[code] === false;
        ch.classList.toggle('is-unavailable', closed);
        ch.title = closed ? '当前选课轮次未开放该分类' : '';
      }
    });
  }
  NX.syncRoundNotice();
};

NX.syncRoundNotice = function () {
  const noticeEl = $('nx-unverified-notice');
  if (!noticeEl) return;
  const activeCat = String(state.activeCategory || '').toUpperCase();
  if (state._launchedOnce && !state.isPreselectPhase) {
    noticeEl.textContent = 'ℹ 当前为非预选轮次（二/三轮正选与补退选待实测）：已暂时锁定「草稿批量差量提交」以防误退热门课，单门选退课仍可手动操作，异常可按 Esc 回原页';
    noticeEl.style.display = 'inline-flex';
  } else if (activeCat === 'SYKC') {
    noticeEl.textContent = 'ℹ 实验课（SYKC）待开放期真机复测，如遇显示异常仅隔离本分类不影响选课，欢迎按 Esc 返回原页或提 Issue 反馈';
    noticeEl.style.display = 'inline-flex';
  } else {
    noticeEl.style.display = 'none';
    noticeEl.textContent = '';
  }
};

// 串行礼貌按需加载分类（支持 AbortController 取消旧切换队列与分页进度提示）
NX.ensureCategoryLoaded = async function (catCode, force = false, opts = {}) {
  const cat = String(catCode || '').toUpperCase();
  const validCodes = new Set((adapter.categories || []).map(c => c.code));
  const listEl = $('xjtucourses-list');

  // 前台主动切换分类时取消上一次尚未完成的旧分页队列，避免霸占串行限流器并覆写新界面
  let ctrl = opts.signal ? null : new AbortController();
  if (ctrl && !opts.background) {
    try { state._activeLoadCtrl?.abort(); } catch (e) {}
    state._activeLoadCtrl = ctrl;
  }
  const signal = opts.signal || ctrl?.signal;

  if (cat === 'ALL') {
    const cats = (adapter.categories || []).filter(c => !(state.enabledCategories && state.enabledCategories[c.code] === false));
    for (let i = 0; i < cats.length; i++) {
      if (signal?.aborted) return;
      const c = cats[i];
      if (listEl) {
        listEl.innerHTML = '<div class="nx-empty"><span class="nx-spin"></span> 正在加载全部开放分类（' + (i + 1) + '/' + cats.length + ' · ' + esc(c.label) + '）…</div>';
      }
      await NX.ensureCategoryLoaded(c.code, force, { signal, background: true }).catch(() => {});
    }
    if (signal?.aborted) return;
    NX.syncHeaderControls();
    NX.filterCourses();
    return;
  }
  if (!validCodes.has(cat)) return;
  const cacheKey = state.batchCode + ':' + state.campusId + ':' + cat;
  if (!force && state.categoryCache[cacheKey]) return;

  state._catInflight = state._catInflight || {};
  const meta = NX.categoryMetaOf(cat);
  const updateProgress = p => {
    if (signal?.aborted || opts.background || !listEl) return;
    const suffix = p && p.totalPages > 1
      ? ('（第 ' + p.loadedPages + '/' + p.totalPages + ' 页，已载 ' + p.loadedCount + ' 班）')
      : '';
    listEl.innerHTML = '<div class="nx-empty"><span class="nx-spin"></span> 正在查询「' + esc(meta.label) + '」课程' + suffix + '…</div>';
  };
  if (!opts.background) updateProgress(null);

  try {
    const startFetch = () => {
      const p = adapter.fetchCategory(cat, {
        campusId: state.campusId,
        signal,
        minIntervalMs: opts.minIntervalMs,
        onProgress: updateProgress,
      });
      p._signal = signal || null;
      state._catInflight[cacheKey] = p;
      const clearEntry = () => {
        if (state._catInflight[cacheKey] === p) delete state._catInflight[cacheKey];
      };
      p.then(clearEntry, clearEntry);
      if (signal) {
        if (signal.aborted) clearEntry();
        else signal.addEventListener('abort', clearEntry, { once: true });
      }
      return p;
    };

    const existing = !force ? state._catInflight[cacheKey] : null;
    let req = (existing && !existing._signal?.aborted) ? existing : startFetch();
    const awaitWithSignal = p => (signal
      ? new Promise((resolve, reject) => {
          if (signal.aborted) { const e = new Error('查询已取消'); e.code = 'ABORTED'; reject(e); return; }
          const onAb = () => { const e = new Error('查询已取消'); e.code = 'ABORTED'; reject(e); };
          signal.addEventListener('abort', onAb, { once: true });
          p.then(
            v => { signal.removeEventListener('abort', onAb); resolve(v); },
            e => { signal.removeEventListener('abort', onAb); reject(e); },
          );
        })
      : p);

    let rows;
    try {
      rows = await awaitWithSignal(req);
    } catch (firstErr) {
      if (firstErr?.code === 'ABORTED' && !signal?.aborted && req === existing) {
        req = startFetch();
        rows = await awaitWithSignal(req);
      } else {
        throw firstErr;
      }
    }
    if (signal?.aborted) return;
    state.categoryCache[cacheKey] = rows;
    state.categoryLoadedAt[cacheKey] = Date.now();
    const selectedIds = new Set((state.selectedCourses || []).map(c => c.id));
    NX.mergeCoursesIntoPool(rows, { selectedIds });
    if (rows.some(r => r.selected && !selectedIds.has(r.id))) {
      NX.syncSelectedFromPool();
      NX.invalidatePreview();
      NX.renderPreviewTT(NX.getPreviewCourses(), state.previewMode === 'selected' ? '当前已选' : undefined);
      NX.renderVolunteerList();
      NX.renderStageCart();
      NX.updateStudioStats();
    }
    NX.syncHeaderControls();
  } catch (err) {
    if (err?.code === 'ABORTED' || signal?.aborted) return;
    const msg = err?.message || ('「' + meta.label + '」接口请求失败');
    NX.setModuleDegraded?.('cat:' + cat, { module: cat, kind: 'network', reason: msg });
    if (NX.isReadOnly() || NX.DIAG_EXPORT_ENABLED) NX.diag?.recordError?.('category:' + cat, err);
    NX.showXkResult({ ok: false, msg: meta.label + ' 加载异常，已隔离降级' });
  }
};

// 服务端关键词检索（用于分类超过分页上限时直连教务精准拉取目标课程）
NX.serverSearchCategory = async function (catCode, keyword) {
  const cat = String(catCode || state.activeCategory || '').toUpperCase();
  const kw = String(keyword || '').trim();
  if (!kw || !(adapter.categories || []).some(c => c.code === cat)) return [];
  try { state._activeLoadCtrl?.abort(); } catch (e) {}
  const ctrl = new AbortController();
  state._activeLoadCtrl = ctrl;
  const listEl = $('xjtucourses-list');
  const meta = NX.categoryMetaOf(cat);
  if (listEl) listEl.innerHTML = '<div class="nx-empty"><span class="nx-spin"></span> 正在向教务服务端检索「' + esc(meta.label) + ' · ' + esc(kw) + '」…</div>';
  try {
    const rows = await adapter.fetchCategory(cat, {
      campusId: state.campusId,
      keyword: kw,
      signal: ctrl.signal,
      maxPages: 10,
    });
    if (ctrl.signal.aborted) return [];
    const selectedIds = new Set((state.selectedCourses || []).map(c => c.id));
    NX.mergeCoursesIntoPool(rows, { selectedIds });
    NX.syncHeaderControls();
    NX.filterCourses();
    NX.showXkResult({ ok: true, msg: '服务端检索完成：共匹配 ' + rows.length + ' 个教学班并已并入当前列表' });
    return rows;
  } catch (err) {
    if (err?.code === 'ABORTED' || ctrl.signal.aborted) return [];
    NX.showXkResult({ ok: false, msg: '服务端检索失败：' + (err?.message || '网络异常') });
    NX.filterCourses();
    return [];
  }
};

// ─── Main Launch Flow ─────────────────────────────────────────
NX.launch = async function launch(overrideOpts = {}) {
  if (state.launching) { NX.showXkResult({ ok: false, msg: '正在加载选课数据，请稍候…' }); return; }
  state.launching = true;
  toggle(true);
  const listEl = $('xjtucourses-list');
  if (listEl) listEl.innerHTML = '<div class="nx-empty"><span class="nx-spin"></span> 正在连接 ' + esc(adapter.siteLabel) + '…</div>';

  try {
    try { state._activeLoadCtrl?.abort(); } catch (e) {}
    adapter.resetRateLimiter?.();
    const sess = adapter.readSession();
    state.token = sess.token || state.token;
    state.studentCode = sess.studentCode || state.studentCode;
    state.studentName = sess.studentName || state.studentName;
    state.majorName = sess.majorName || state.majorName;
    state.isMajor = sess.isMajor || state.isMajor || '1';
    if (sess.creditProfile) state.creditProfile = sess.creditProfile;

    // 显式切轮次/切校区时优先保留用户选择，绝不被 sessionStorage 中的旧轮次/旧校区覆盖回滚
    const explicitCampus = overrideOpts.campusId || state._userSelectedCampusId;
    state.campusId = explicitCampus || sess.campusId || state.campusId || '1';
    if (sess.grade && !state.GRADE) state.GRADE = sess.grade;

    if (!state.token || !state.studentCode) {
      throw new Error('未检测到当前页面的登录态（token / studentInfo）。请先在 ' + adapter.siteLabel + ' 完成认证并进入选课页面后再启动工作台。');
    }

    // 串行/限速初始化基础元数据（经过 adapter 内部 rateLimiter 自动节流）
    const batches = await adapter.fetchBatches(state.studentCode).catch(() => []);
    state.batches = batches;
    const campuses = await adapter.fetchCampuses().catch(() => adapter.defaultCampuses || []);
    if (campuses.length) state.campusList = campuses;
    const volTiers = await adapter.fetchVolunteerSlots().catch(() => adapter.defaultVolunteerTiers || []);
    if (volTiers.length) state.volunteerTiers = volTiers;

    const targetBatchCode = overrideOpts.batchCode || state._userSelectedBatchCode || '';
    const pickedBatch =
      (targetBatchCode && batches.find(b => b.code === targetBatchCode)) ||
      (targetBatchCode ? { code: targetBatchCode, name: overrideOpts.batchName || targetBatchCode, typeCode: overrideOpts.batchType || '' } : null) ||
      batches.find(b => b.code === sess.batchCode) ||
      batches.find(b => b.canSelect === '1') ||
      batches[0] ||
      { code: sess.batchCode, name: sess.batchName || sess.batchCode, typeCode: sess.batchType || '02' };

    state.enabledCategories = pickedBatch.enabledCategories || (pickedBatch.code === sess.batchCode ? sess.enabledCategories : null) || null;
    NX.setBatchContext(pickedBatch.code, pickedBatch.typeCode || (pickedBatch.code === sess.batchCode ? sess.batchType : '') || '02', pickedBatch.name || pickedBatch.code);
    const isCurrent = NX.batchGuard();

    const [savedGrade, savedManual, savedStage, savedDrafts, savedPinned, savedAi, savedSeason, savedTermStart, savedViewMode] = await Promise.all([
      NX.loadStudentScoped('grade', ['grade']),
      NX.loadScoped('manualEvents', ['manualEvents']),
      NX.loadScoped('stageCart', ['stageCart']),
      NX.loadScoped('drafts', ['drafts']),
      NX.loadScoped('pinnedCourses', ['pinnedCourses']),
      NX.loadStudentScoped('aiConfig', ['aiConfig']),
      store.get('season'),
      NX.migrateLocalPref('termStart', 'xjtu-courses:termStart', ''),
      NX.migrateLocalPref('viewMode', 'xjtu-courses:viewMode', 'grouped'),
      NX.loadFavorites(state.batchCode),
      NX.loadVolunteerLocks(state.batchCode),
    ]);
    if (!isCurrent()) return;

    state.GRADE = savedGrade || sess.grade || 0;
    state.manualEvents = Array.isArray(savedManual) ? savedManual : [];
    state.stageCart = Array.isArray(savedStage) ? savedStage : [];
    state.savedDrafts = Array.isArray(savedDrafts) ? savedDrafts : [];
    state.pinnedCourses = Array.isArray(savedPinned) ? savedPinned : [];
    if (savedTermStart) state.termStart = savedTermStart;
    if (savedViewMode === 'flat' || savedViewMode === 'grouped') state.listViewMode = savedViewMode;
    if (savedSeason && adapter.seasons?.[savedSeason]) state.season = savedSeason;
    const seasonSel = $('nx-pv-season');
    if (seasonSel) seasonSel.value = state.season;

    const gradeBtn = $('xjtucourses-grade');
    if (gradeBtn) gradeBtn.textContent = state.GRADE ? ['', '大一', '大二', '大三', '大四', '大五'][state.GRADE] : '年级';

    if ($('xjtucourses-ai-format')) $('xjtucourses-ai-format').value = savedAi?.apiFormat ? NX.normAiFormat(savedAi.apiFormat) : 'chat_completions';
    if ($('xjtucourses-ai-url-mode')) $('xjtucourses-ai-url-mode').value = savedAi?.apiUrlMode ? NX.normAiUrlMode(savedAi.apiUrlMode) : 'auto';
    if ($('xjtucourses-api')) $('xjtucourses-api').value = savedAi?.api || '';
    if ($('xjtucourses-model')) $('xjtucourses-model').value = savedAi?.model || '';
    if ($('xjtucourses-token')) $('xjtucourses-token').value = savedAi?.token || '';
    if ($('xjtucourses-pref')) $('xjtucourses-pref').value = savedAi?.pref || '';
    NX.syncAiConfigUi();

    state.allCourses = [];
    state.selectedCourses = [];
    state.categoryCache = {};
    state.categoryLoadedAt = {};
    state._catInflight = {};
    let initialCat = state.activeCategory || adapter.categories?.[0]?.code || '';
    if (state.enabledCategories && initialCat && state.enabledCategories[initialCat] === false) {
      const openCat = (adapter.categories || []).find(c => state.enabledCategories[c.code] !== false);
      if (openCat) {
        initialCat = openCat.code;
        state.activeCategory = openCat.code;
        shadow.querySelectorAll('.nx-chip').forEach(ch => ch.classList.toggle('on', ch.dataset.f === openCat.code));
      }
    }
    const selected = await adapter.fetchSelected().catch(e => {
      console.warn(TAG, 'selected:', e);
      NX.setModuleDegraded?.('selected', { module: 'selected', kind: 'network', reason: e?.message || '已选课表请求失败' });
      NX.diag?.recordError?.('launch:selected', e);
      return [];
    });
    const firstCatRows = initialCat
      ? await adapter.fetchCategory(initialCat, { campusId: state.campusId }).catch(e => {
          console.warn(TAG, initialCat, e);
          NX.setModuleDegraded?.('cat:' + initialCat, { module: initialCat, kind: 'network', reason: e?.message || '首屏分类课程加载失败' });
          NX.diag?.recordError?.('launch:' + initialCat, e);
          return [];
        })
      : [];
    if (!isCurrent()) return;

    state.selectedCourses = selected;
    state._launchedOnce = true;
    if (initialCat && !state.degradedModules?.['cat:' + initialCat]) {
      const initKey = state.batchCode + ':' + state.campusId + ':' + initialCat;
      state.categoryCache[initKey] = firstCatRows;
      state.categoryLoadedAt[initKey] = Date.now();
    }
    const selIds = new Set(selected.map(c => c.id));
    NX.mergeCoursesIntoPool(firstCatRows, { selectedIds: selIds });
    NX.mergeCoursesIntoPool(selected, { markSelected: true });
    NX.syncSelectedFromPool();
    NX.invalidatePreview();

    NX.syncHeaderControls();
    NX.renderPreviewTT(NX.getPreviewCourses(), '当前已选');
    NX.renderVolunteerList();
    NX.renderPinnedPanel();
    NX.renderStageCart();
    NX.renderDrafts();
    NX.updateStudioStats();
    NX.filterCourses();

    // 预选期结果接口可能未包含独立志愿池分类（如公选课），首屏渲染后礼貌补齐同步该分类已选状态
    if (state.isPreselectPhase) {
      const fallbackCats = (adapter.catalogSelectedFallbackCategories || []).filter(cat => {
        if (state.enabledCategories && state.enabledCategories[cat] === false) return false;
        const ck = state.batchCode + ':' + state.campusId + ':' + cat;
        if (state.categoryCache[ck]) return false;
        return !state.selectedCourses.some(c => c.category === cat);
      });
      if (fallbackCats.length) {
        state._catInflight = state._catInflight || {};
        (async () => {
          for (const cat of fallbackCats) {
            if (!isCurrent()) return;
            const ck = state.batchCode + ':' + state.campusId + ':' + cat;
            if (state.categoryCache[ck]) continue;
            const cacheEl = $('xjtucourses-cache-info');
            if (cacheEl) cacheEl.textContent = [state.studentName || state.studentCode, NX.campusNameOf(state.campusId), '正在同步' + NX.categoryMetaOf(cat).label + '已选…'].filter(Boolean).join(' · ');
            let req = state._catInflight[ck];
            if (!req || req._signal?.aborted) {
              req = adapter.fetchCategory(cat, { campusId: state.campusId, minIntervalMs: 650 });
              state._catInflight[ck] = req;
              const clearBg = () => {
                if (state._catInflight[ck] === req) delete state._catInflight[ck];
              };
              req.then(clearBg, clearBg);
            }
            const rows = await req.catch(() => null);
            if (!isCurrent() || !Array.isArray(rows)) continue;
            state.categoryCache[ck] = rows;
            state.categoryLoadedAt[ck] = Date.now();
            const curSelIds = new Set((state.selectedCourses || []).map(c => c.id));
            NX.mergeCoursesIntoPool(rows, { selectedIds: curSelIds });
            if (rows.some(r => r.selected)) {
              NX.syncSelectedFromPool();
              NX.invalidatePreview();
              NX.renderPreviewTT(NX.getPreviewCourses(), state.previewMode === 'selected' ? '当前已选' : undefined);
              NX.renderVolunteerList();
              NX.renderStageCart();
              NX.updateStudioStats();
              NX.filterCourses();
            }
            NX.syncHeaderControls();
          }
        })();
      }
    }
  } catch (e) {
    NX.diag?.recordError?.('launch', e);
    if (listEl) {
      listEl.innerHTML = NX.degradedCardHtml({
        title: '工作台初始化遇到问题（不影响原生选课页）',
        reason: e?.message || '未能读取当前页面登录态或接口返回异常',
        retryCat: state.activeCategory || adapter.categories?.[0]?.code || '',
      });
    }
    NX.showXkResult({ ok: false, msg: e.message || '加载失败' });
  } finally {
    state.launching = false;
  }

  if (!env.isMock) NX.checkUpdate(false);
};

// ─── Event Bindings ───────────────────────────────────────────
$('xjtucourses-launch').onclick = () => {
  const isOpen = $('xjtucourses-dashboard')?.classList.contains('active');
  if (isOpen) { toggle(false); return; }
  if (state._launchedOnce && (state.allCourses.length > 0 || Object.keys(state.degradedModules || {}).length > 0)) {
    toggle(true);
    return;
  }
  NX.launch();
};
$('xjtucourses-exit').onclick = () => toggle(false);
if ($('xjtucourses-export-diag')) {
  $('xjtucourses-export-diag').onclick = () => NX.showDiagnosticsModal?.();
}

// 轻量 Esc 快捷键：先关闭弹窗/联想，再一键无损收起工作台回到原生选课页
window.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
  const db = $('xjtucourses-dashboard');
  if (!db?.classList.contains('active')) return;
  const dropMask = $('xjtucourses-drop-modal');
  if (dropMask?.classList.contains('show')) { $('xjtucourses-drop-no')?.click(); e.preventDefault(); return; }
  const modalMask = $('xjtucourses-modal');
  if (modalMask?.classList.contains('show')) {
    const closeBtn = $('xjtucourses-modal-close');
    if (closeBtn) closeBtn.click();
    else modalMask.classList.remove('show');
    e.preventDefault();
    return;
  }
  const suggest = $('xjtucourses-suggest');
  if (suggest?.classList.contains('show')) { NX.suggestHide?.(); e.preventDefault(); return; }
  if (shadow.activeElement && typeof shadow.activeElement.blur === 'function') shadow.activeElement.blur();
  toggle(false);
  e.preventDefault();
});

// 统一响应各降级容错卡片中的诊断导出 / 收起 / 重试按钮
shadow.addEventListener('click', async ev => {
  const diagTrigger = ev.target.closest?.('[data-nx-open-diag]');
  if (diagTrigger) { NX.showDiagnosticsModal?.(); return; }
  const collapseTrigger = ev.target.closest?.('[data-nx-collapse]');
  if (collapseTrigger) { toggle(false); return; }
  const retryTrigger = ev.target.closest?.('[data-nx-retry-cat]');
  if (retryTrigger) {
    const cat = retryTrigger.dataset.nxRetryCat;
    if (!state._launchedOnce) { await NX.launch(); return; }
    if (cat) {
      await NX.ensureCategoryLoaded(cat, true);
      NX.filterCourses();
    }
  }
});

$('xjtucourses-refresh').onclick = async () => {
  const chip = shadow.querySelector('.nx-chip.on')?.dataset.f || adapter.categories?.[0]?.code;
  try {
    adapter.resetRateLimiter?.();
    await NX.ensureCategoryLoaded(chip, true);
    await NX.refreshSelected({ forceFallbackSync: true, bypassCache: chip !== 'XGXK' });
    NX.syncHeaderControls();
    NX.showXkResult({ ok: true, msg: '已手动刷新当前分类与已选课表' });
  } catch (e) {
    NX.showXkResult({ ok: false, msg: e.message || '刷新失败' });
  }
};

$('xjtucourses-batch').onchange = async function () {
  const code = this.value;
  if (!code || code === state.batchCode || state._switchingBatch) return;
  const hit = state.batches.find(b => b.code === code);
  state._switchingBatch = true;
  try {
    state.enabledCategories = hit?.enabledCategories || null;
    state._userSelectedBatchCode = code;
    NX.setBatchContext(code, hit?.typeCode || '', hit?.name || code);
    state.categoryCache = {};
    state.categoryMeta = {};
    state.categoryLoadedAt = {};
    state._catInflight = {};
    state.courseVolunteerCache = {};
    state.capacityMap = {};
    state.degradedModules = {};
    state.selectedCourses = [];
    state.allCourses = [];
    state.previewMode = 'selected';
    state.previewDraftIdx = -1;
    state.expandedDraft = -1;
    NX.resetFilterControls?.();
    NX.syncRoundNotice?.();
    const res = await adapter.enterBatch(code, hit?.typeCode || '').catch(() => ({ ok: false }));
    if (res?.campusId) {
      state.campusId = res.campusId;
      state._userSelectedCampusId = res.campusId;
    }
    await NX.launch({
      batchCode: code,
      batchType: hit?.typeCode || '',
      batchName: hit?.name || code,
      campusId: res?.campusId || state.campusId,
      fromBatchSwitch: true,
    });
  } finally {
    state._switchingBatch = false;
  }
};

$('xjtucourses-campus').onchange = async function () {
  const c = this.value;
  if (!c || c === state.campusId) return;
  state.campusId = c;
  state._userSelectedCampusId = c;
  const chip = shadow.querySelector('.nx-chip.on')?.dataset.f || '';
  const isCrossCampusView = chip === 'selected' || chip === 'favorites' || chip === 'pinned';
  // 仅在浏览普通课程目录时同步联动左侧校区筛选，切勿在「已选 / 收藏 / 关注」标签误藏其他校区已选课
  const filterCampusSel = $('nx-filter-campus');
  if (filterCampusSel && !isCrossCampusView) {
    filterCampusSel.value = c;
    state._autoCampusFilter = true;
  }
  await NX.ensureCategoryLoaded(chip, false);
  if (state.campusId !== c) return;
  NX.syncHeaderControls();
  if (filterCampusSel && !isCrossCampusView) {
    filterCampusSel.value = c;
    state._autoCampusFilter = true;
    NX.syncFilterBadge?.();
    NX.filterCourses();
    return;
  }
  NX.filterCourses();
};

$('xjtucourses-grade').onclick = async () => {
  const g = await NX.promptModal({
    title: '设置本科年级',
    message: '供 AI 排课参考（1=大一，2=大二，3=大三，4=大四，5=大五）：',
    defaultValue: String(state.GRADE || 2),
    placeholder: '1 - 5',
  });
  if (g) {
    state.GRADE = Math.max(1, Math.min(5, parseInt(g, 10) || 2));
    await NX.saveStudentScoped('grade', state.GRADE);
    $('xjtucourses-grade').textContent = ['', '大一', '大二', '大三', '大四', '大五'][state.GRADE];
  }
};

const applyTheme = theme => {
  const isDark = theme === 'dark';
  $('xjtucourses-inner').dataset.theme = isDark ? 'dark' : 'light';
  $('xjtucourses-theme').textContent = isDark ? '深色' : '浅色';
};
NX.migrateLocalPref('theme', 'xjtu-courses:theme', 'light').then(t => applyTheme(t || 'light')).catch(() => {});
$('xjtucourses-theme').onclick = () => {
  const next = $('xjtucourses-inner').dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  store.set('theme', next).catch(() => {});
};

$('xjtucourses-check-update').onclick = async () => {
  const btn = $('xjtucourses-check-update');
  btn.textContent = '检查中…'; btn.disabled = true;
  const res = await NX.checkUpdate(true);
  btn.textContent = '检查更新'; btn.disabled = false;
  if (res?.status === 'up_to_date') {
    NX.showXkResult({ ok: true, msg: '当前版本 ' + NX.BUILD + ' 已是最新（远端 v' + res.remote + '）' });
  } else if (res?.status === 'update_available') {
    NX.showXkResult({ ok: true, msg: '发现新版本 v' + res.remote + '，已在顶部展示更新提示' });
  } else if (res?.status === 'rate_limited' || res?.status === 'error') {
    NX.showXkResult({ ok: false, msg: res.msg || '检查更新失败，请稍后重试' });
  }
};

shadow.querySelectorAll('.nx-chip').forEach(chip => {
  chip.onclick = async () => {
    shadow.querySelectorAll('.nx-chip').forEach(c => c.classList.remove('on'));
    chip.classList.add('on');
    state.activeCategory = chip.dataset.f;
    NX.syncRoundNotice?.();
    try { await NX.ensureCategoryLoaded(chip.dataset.f, false); }
    catch (e) { NX.showXkResult({ ok: false, msg: e.message || '加载分类失败' }); }
    // 若加载期间用户又切走了分类，直接丢弃旧任务后续渲染，防止回写抢占当前列表
    if (state.activeCategory !== chip.dataset.f) return;
    // 若进入「已选 / 收藏 / 关注」标签且左侧校区筛选是由顶栏切校区自动带入的，自动清空以免误藏其他校区已选课
    const isCrossCampusView = chip.dataset.f === 'selected' || chip.dataset.f === 'favorites' || chip.dataset.f === 'pinned';
    if (isCrossCampusView && state._autoCampusFilter && $('nx-filter-campus')?.value) {
      $('nx-filter-campus').value = '';
      state._autoCampusFilter = false;
      NX.syncFilterBadge?.();
    }
    // 切换分类后若当前通识板块筛选在目标分类下没有任何课程，自动清空该板块筛选，避免误显空白列表
    const secSel = $('nx-filter-section');
    if (secSel && secSel.value && chip.dataset.f !== 'ALL' && chip.dataset.f !== 'selected' && chip.dataset.f !== 'favorites' && chip.dataset.f !== 'pinned') {
      const hasMatchingSec = (state.allCourses || []).some(c => c.category === chip.dataset.f && c.section === secSel.value);
      if (!hasMatchingSec) {
        secSel.value = '';
        secSel.dispatchEvent(new Event('change'));
        return;
      }
    }
    NX.filterCourses();
  };
});

const debouncedSearch = NX.debounce(() => { if (!state._composing) { NX.suggestUpdate(); NX.filterCourses(); } }, 120);
const searchEl = $('xjtucourses-search');
searchEl.addEventListener('compositionstart', () => { state._composing = true; });
searchEl.addEventListener('compositionend', () => { state._composing = false; NX.updateSearchClear(); debouncedSearch(); });
searchEl.addEventListener('input', () => { NX.updateSearchClear(); if (!state._composing) debouncedSearch(); });
searchEl.addEventListener('keydown', e => {
  if (state._composing || e.isComposing) return;
  if (NX.suggestKey(e)) return;
  if (e.key === 'Enter') { NX.suggestHide(); NX.filterCourses(); }
});
searchEl.addEventListener('blur', () => setTimeout(() => NX.suggestHide(), 150));
$('xjtucourses-search-clear').onclick = () => { searchEl.value = ''; NX.updateSearchClear(); NX.suggestHide(); NX.filterCourses(); searchEl.focus(); };

{
  const ft = $('nx-filter-toggle'), fb = $('nx-filter-body');
  const countActive = () => Number(NX.weekdayFilter().days.length > 0) +
    ['nx-filter-campus', 'nx-filter-section', 'nx-filter-conflict', 'nx-filter-credits', 'nx-filter-period', 'nx-filter-avail', 'nx-sort-by', 'nx-filter-remark']
      .filter(id => ($(id)?.value || '').trim()).length;
  const syncBadge = () => {
    const n = countActive();
    const open = fb.style.display !== 'none';
    ft.textContent = '更多筛选' + (n ? ' · ' + n : '');
    ft.classList.toggle('is-open', open || n > 0);
    ft.setAttribute('aria-expanded', open ? 'true' : 'false');
    $('nx-filter-day-clear').disabled = NX.weekdayFilter().days.length === 0;
  };
  ft.onclick = () => { fb.style.display = fb.style.display === 'none' ? 'block' : 'none'; syncBadge(); };
  ['nx-filter-weekdays', 'nx-filter-campus', 'nx-filter-section', 'nx-filter-conflict', 'nx-filter-credits', 'nx-filter-period', 'nx-filter-avail', 'nx-sort-by'].forEach(id => {
    $(id).onchange = () => {
      if (id === 'nx-filter-campus') state._autoCampusFilter = false;
      if (id === 'nx-sort-by' && typeof NX.syncViewModeForSort === 'function') {
        const sw = NX.syncViewModeForSort($(id)?.value);
        if (sw.changed && sw.mode === 'flat') {
          NX.showXkResult({ ok: true, msg: '已自动切为平铺视图以便按班次全局排序（可随时切回按课程分组）' });
        }
      }
      syncBadge();
      NX.filterCourses();
    };
  });
  NX.syncFilterBadge = syncBadge;
  $('nx-filter-remark').oninput = NX.debounce(() => { syncBadge(); NX.filterCourses(); }, 120);
  $('nx-filter-day-clear').onclick = () => {
    $('nx-filter-weekdays').querySelectorAll('input:checked').forEach(i => { i.checked = false; });
    syncBadge(); NX.filterCourses();
  };
  NX.resetFilterControls = () => {
    if ($('xjtucourses-search')) $('xjtucourses-search').value = '';
    NX.updateSearchClear();
    NX.suggestHide?.();
    ['nx-filter-campus', 'nx-filter-section', 'nx-filter-conflict', 'nx-filter-credits', 'nx-filter-period', 'nx-filter-avail', 'nx-sort-by', 'nx-filter-remark'].forEach(id => {
      if ($(id)) $(id).value = '';
    });
    if ($('nx-filter-day-mode')) $('nx-filter-day-mode').value = 'include';
    $('nx-filter-weekdays')?.querySelectorAll('input:checked').forEach(i => { i.checked = false; });
    state._autoFlatFromSort = false;
    state._autoCampusFilter = false;
    state.expandedCourses = new Set();
    state.groupFilters = {};
    syncBadge();
  };
}

$('nx-stat-selected').onclick = () => shadow.querySelector('.nx-chip[data-f="selected"]')?.click();
$('nx-stat-stage').onclick = () => NX.switchRightTab('stage');
$('nx-stat-pinned').onclick = () => NX.switchRightTab('volunteer');

shadow.querySelectorAll('.nx-rtab').forEach(btn => { btn.onclick = () => NX.switchRightTab(btn.dataset.rtab); });

{
  const mainEl = $('nx-two-col'), leftEl = $('nx-left-col'), divEl = $('nx-col-divider');
  let splitPct = 43;
  const applySplit = (pct, persist = true) => {
    splitPct = Math.min(70, Math.max(24, pct));
    leftEl.style.flexBasis = splitPct.toFixed(1) + '%';
    if (persist) store.set('split', splitPct.toFixed(1)).catch(() => {});
  };
  applySplit(splitPct, false);
  NX.migrateLocalPref('split', 'xjtu-courses:split', '43').then(v => {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 24 && n <= 70) applySplit(n, false);
  }).catch(() => {});
  let dragging = false;
  divEl.addEventListener('pointerdown', e => { e.preventDefault(); dragging = true; divEl.classList.add('is-dragging'); divEl.setPointerCapture?.(e.pointerId); });
  divEl.addEventListener('pointermove', e => { if (!dragging) return; const rect = mainEl.getBoundingClientRect(); if (rect.width >= 320) applySplit(((e.clientX - rect.left) / rect.width) * 100, false); });
  const end = () => { if (!dragging) return; dragging = false; divEl.classList.remove('is-dragging'); store.set('split', splitPct.toFixed(1)).catch(() => {}); };
  divEl.addEventListener('pointerup', end);
  divEl.addEventListener('pointercancel', end);
  divEl.addEventListener('dblclick', () => applySplit(43, true));
}

$('nx-pv-mode-selected').onclick = () => { state.previewMode = 'selected'; NX.invalidatePreview(); NX.renderPreviewTT(NX.getPreviewCourses(), '当前已选'); NX.filterCourses(); };
$('nx-pv-mode-stage').onclick = () => { state.previewMode = 'stage'; NX.invalidatePreview(); NX.renderPreviewTT(state.stageCart, '暂存箱预览'); NX.filterCourses(); };
$('nx-pv-mode-draft').onclick = () => {
  if (!state.savedDrafts.length) return;
  const idx = (state.previewDraftIdx >= 0 && state.previewDraftIdx < state.savedDrafts.length) ? state.previewDraftIdx : 0;
  state.previewDraftIdx = idx; state.previewMode = 'draft';
  NX.invalidatePreview(); NX.renderPreviewTT(state.savedDrafts[idx].courses, '草稿「' + state.savedDrafts[idx].name + '」'); NX.filterCourses();
};
$('xjtucourses-preview-reset').onclick = () => $('nx-pv-mode-selected').click();
$('nx-pv-vol-primary').onclick = () => {
  if (state.ttPrimaryOnly === true) return;
  state.ttPrimaryOnly = true;
  NX.invalidatePreview();
  NX.renderPreviewTT(NX.getPreviewCourses());
  NX.filterCourses();
};
$('nx-pv-vol-all').onclick = () => {
  if (state.ttPrimaryOnly === false) return;
  state.ttPrimaryOnly = false;
  NX.invalidatePreview();
  NX.renderPreviewTT(NX.getPreviewCourses());
  NX.filterCourses();
};
$('nx-pv-hide-weekends').onchange = () => NX.renderPreviewTT(NX.getPreviewCourses());
$('nx-pv-season').onchange = async function () {
  if (!adapter.seasons?.[this.value]) return;
  state.season = this.value;
  await store.set('season', state.season);
  NX.invalidatePreview(); NX.renderPreviewTT(NX.getPreviewCourses()); NX.filterCourses();
};
$('nx-pv-export-png').onclick = () => {
  const label = state.previewMode === 'stage'
    ? '暂存箱方案'
    : (state.previewMode === 'draft' && state.savedDrafts[state.previewDraftIdx]
      ? state.savedDrafts[state.previewDraftIdx].name
      : '当前已选课表');
  const exportCourses = NX.getTimetableDisplayCourses(NX.getPreviewCourses()).courses;
  NX.exportTimetablePng?.(exportCourses, { label });
};
$('nx-pv-export-ics').onclick = () => {
  const label = state.previewMode === 'stage'
    ? '暂存箱方案'
    : (state.previewMode === 'draft' && state.savedDrafts[state.previewDraftIdx]
      ? state.savedDrafts[state.previewDraftIdx].name
      : '当前已选课表');
  const exportCourses = NX.getTimetableDisplayCourses(NX.getPreviewCourses()).courses;
  NX.showIcsExportModal?.(exportCourses, label);
};
$('xjtucourses-add-manual').onclick = NX.showManualEventModal;

// 手动关注余量面板控件（无自动轮询，无自动选课）
$('nx-pin-refresh').onclick = () => NX.manualRefreshPinned();
$('nx-pin-clear').onclick = async () => {
  state.pinnedCourses = [];
  state.manualCheckLogs = [];
  await NX.saveScoped('pinnedCourses', []);
  NX.renderPinnedPanel(); NX.filterCourses(); NX.updateStudioStats();
};

$('xjtucourses-preview-stage').onclick = () => { state.previewMode = 'stage'; NX.invalidatePreview(); NX.renderPreviewTT(state.stageCart, '暂存箱预览'); NX.switchRightTab('preview'); };
$('xjtucourses-export').onclick = () => NX.exportCoursesJson(state.stageCart, '暂存箱方案');
$('xjtucourses-import').onclick = () => { const a = $('xjtucourses-import-area'); a.style.display = a.style.display === 'none' ? 'block' : 'none'; };
$('xjtucourses-import-confirm').onclick = async () => { const ta = $('xjtucourses-import-data'); await NX.importToStage(ta.value); ta.value = ''; $('xjtucourses-import-area').style.display = 'none'; };
$('xjtucourses-import-cancel').onclick = () => { $('xjtucourses-import-area').style.display = 'none'; };
$('xjtucourses-save-draft').onclick = NX.saveDraft;
$('xjtucourses-save-selected').onclick = NX.saveSelectedAsDraft;
$('nx-draft-save-cur').onclick = NX.saveSelectedAsDraft;

['xjtucourses-ai-format', 'xjtucourses-ai-url-mode'].forEach(id => { $(id).onchange = () => { NX.syncAiConfigUi(); NX.saveAiConfig(); }; });
['xjtucourses-api', 'xjtucourses-model', 'xjtucourses-token', 'xjtucourses-pref'].forEach(id => {
  const el = $(id);
  el.addEventListener('input', () => { if (id === 'xjtucourses-api') NX.syncAiConfigUi(); });
  el.addEventListener('change', () => { NX.syncAiConfigUi(); NX.saveAiConfig(); });
});
NX.syncAiConfigUi();
if ($('xjtucourses-ai-auth-btn')) $('xjtucourses-ai-auth-btn').onclick = () => NX.openAiOriginAuth();
$('xjtucourses-ai-search').onclick = NX.aiSearch;
$('xjtucourses-ai').onclick = NX.callAI;

$('xjtucourses-modal-close').onclick = () => $('xjtucourses-modal').classList.remove('show');
$('xjtucourses-modal').onclick = e => { if (e.target === $('xjtucourses-modal')) $('xjtucourses-modal').classList.remove('show'); };

_browser?.runtime?.onMessage?.addListener?.(msg => {
  if (msg?.action === 'xjtucourses-toggle') {
    const isOpen = $('xjtucourses-dashboard')?.classList.contains('active');
    if (isOpen) toggle(false);
    else if (state._launchedOnce && state.allCourses.length) toggle(true);
    else NX.launch();
  }
});

if (env.isMock && new URLSearchParams(location.search).get('autolaunch') === '1') NX.launch();

console.log(TAG, 'ready');
})();
