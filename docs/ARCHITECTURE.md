# XJTU Courses 架构说明

[返回首页](../README.md) · [接口来源核查清单](API_AUDIT.md) · [真机联调指南](REAL_TESTING.md)

## 1. 适配层与工作台彻底解耦架构

XJTU Courses 采用 **「高校教务适配层 (`adapters/xjtu/`)」与「通用核心工作台 (`src/` + `content.js`)」彻底分离** 的分层设计，纯原生 JavaScript + Manifest V3，零构建工具、零第三方运行时依赖：

```text
加载顺序（manifest.json content_scripts）：
src/config.js                                         # 命名空间、Firefox/Chrome 兼容存储、学号哈希+轮次隔离、礼貌限流器
  → src/diagnostics.js                                # 脱敏诊断报告导出（正式版默认关闭采集零开销）
  → adapters/xjtu/{constants,parser,client,index}.js  # 西交专属层（全部接口、字段、作息、校区规则隔离）
  → src/{probability,suggest,state,export,render,ai,update}.js # 通用核心层（仅消费 StandardCourse）
  → content.js                                        # Shadow DOM 工作台壳层与事件编排

扩展独立上下文（非页面脚本）：
background.js                                         # MV3 后台代理（仅为经单域名显式授权的自定义 AI 接口解决 CORS）
options.html / options.js                             # AI 接口单域名按需授权与一键撤销管理页
popup.html / popup.js                                 # 工具栏状态检测弹窗（Firefox Promise / Chrome 回调双兼容）
```

### 1.1 统一标准数据模型（`StandardCourse`）

所有核心逻辑（周课表渲染、单双周冲突、跨校区通勤检测、筛选排序、志愿概率、暂存箱、5 份草稿差量提交、本地导出 PNG / `.ics`、AI 排课）**仅读取以下标准字段**，不直接接触任何西交原始字段名（如 `teachingClassID` / `teachingPlace` / `teachingTimeList`）：

```js
{
  id, courseCode, name, teacher, department, credits, hours,
  category, categoryLabel, courseNature, section,
  campusId, campusName, timeText, location,
  capacity, enrolled, remaining, isFull, available,
  volunteers, selected, selectedRank, canDelete, remark,
  examType, examTime, language, teachingMethod, prerequisites,
  genderQuota, waitlist, serverConflict,
  _adapterMeta // 不透明对象，仅由 adapters/xjtu 内部读写
}
```

后续新轮次或新高校适配，**只需修改或新增 `adapters/<school>/`**，核心 UI 与排课引擎无需改动。

### 1.2 适配层契约（`NX.adapter`）

`adapters/xjtu/index.js` 通过 `NX.registerAdapter()` 暴露统一接口：
- **环境与元数据**：`schoolName`, `shortName`, `siteLabel`, `categories`, `sharedVolunteerCategories`, `catalogSelectedFallbackCategories`, `defaultCampuses`, `campusThemes`, `seasons`, `crossCampusBufferMin`, `getCrossCampusRule`, `resolveCampusMeta`, `detectSiteEnv`, `readSession`, `isPreselectBatch`
- **只读查询**：`fetchBatches`, `enterBatch`, `fetchCampuses`, `fetchVolunteerSlots`, `fetchCourseVolunteerSlots`, `fetchSelected`, `fetchCategory`, `fetchLiveCapacity`
- **人工写操作**：`selectCourse`, `dropCourse`, `changeVolunteer`
- **解析工具**：`parseWeekSet`, `parseSchedule`, `getPeriodTicks`, `normalizeCourse`, `parseCatalogResponse`

## 2. 安全限流、退避、熔断与存储隔离机制

1. **串行礼貌限流器（`NX.createRateLimiter`）**：
   - 普通读请求间隔 ≥350ms，分类分页严格串行 ≥400ms（支持 `AbortController` 切页即停与分页进度提示），写操作单飞互斥且间隔 ≥800ms（差量提交步间暂停 ≥1000ms）。
   - 仅幂等读遇 HTTP 429/502/503/504 或网络超时执行指数退避（1s → 2s，最多 2 次）；写操作（选课/退课）**绝不自动重试**。
   - 遇 `code === '302'` / 登录页 HTML 或连续 3 次异常立即打开 30 秒熔断器并提示用户刷新登录态。
2. **零后台轮询 / 零自动抢课**：关注清单仅支持人工点击触发查询（强制 10 秒冷却），绝不使用 `setInterval` 刷接口，也不包含自动提交开关。
3. **统一隔离存储**：所有用户草稿、暂存箱、关注清单、收藏、自定义占用与界面偏好统一存于 `chrome.storage.local` / `browser.storage.local`（不污染页面 `window.localStorage`），并按 `FNV-1a(studentCode) + batchCode` 命名空间隔离，彻底避免跨学期与多人共用浏览器污染。
