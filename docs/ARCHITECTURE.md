# XJTU Courses 架构说明

[返回首页](../README.md) · [接口来源核查清单](API_AUDIT.md) · [真机联调指南](REAL_TESTING.md)

## 1. 适配层与工作台彻底解耦架构

XJTU Courses 采用 **「高校教务适配层 (`adapters/xjtu/`)」与「通用核心工作台 (`src/` + `content.js`)」彻底分离** 的分层设计，纯原生 JavaScript + Manifest V3，零构建工具、零第三方运行时依赖：

```text
加载顺序（manifest.json content_scripts）：
src/config.js
  → adapters/xjtu/{constants,parser,client,index}.js   # 西交专属层（全部接口、字段、作息隔离）
  → src/{probability,reviews,state,render,ai,update}.js # 通用核心层（仅消费 StandardCourse）
  → content.js                                          # Shadow DOM 工作台壳层
```

### 1.1 统一标准数据模型（`StandardCourse`）

所有核心逻辑（周课表渲染、单双周冲突、跨校区通勤检测、筛选排序、志愿概率、暂存箱、5 份草稿差量提交、AI 排课）**仅读取以下标准字段**，不直接接触任何西交原始字段名（如 `teachingClassID` / `teachingPlace` / `teachingTimeList`）：

```js
{
  id, courseCode, name, teacher, department, credits, hours,
  category, categoryLabel, courseNature,
  campusId, campusName, timeText, location,
  capacity, enrolled, remaining, isFull, available,
  volunteers, selected, selectedRank, remark,
  _adapterMeta // 不透明对象，仅由 adapters/xjtu 内部读写
}
```

后续真机联调拿到真实西交返回 JSON 后，**只需修改 `adapters/xjtu/parser.js` 或 `adapters/xjtu/client.js`**，核心 UI 与排课引擎无需改动。

### 1.2 适配层契约（`NX.adapter`）

`adapters/xjtu/index.js` 通过 `NX.registerAdapter()` 暴露统一接口：
- **环境与元数据**：`schoolName`, `shortName`, `siteLabel`, `categories`, `defaultCampuses`, `seasons`, `crossCampusBufferMin`, `detectSiteEnv`, `readSession`, `isPreselectBatch`
- **只读查询**：`fetchBatches`, `enterBatch`, `fetchCampuses`, `fetchVolunteerSlots`, `fetchSelected`, `fetchCategory`, `fetchLiveCapacity`
- **人工写操作**：`selectCourse`, `dropCourse`, `changeVolunteer`
- **解析与外链**：`parseWeekSet`, `parseSchedule`, `getPeriodTicks`, `normalizeCourse`, `reviewUrl`

## 2. 安全限流、退避与熔断机制

`src/config.js` 内置通用限流器 `NX.createRateLimiter()`，`adapters/xjtu/client.js` 中全部对 `xkfw.xjtu.edu.cn` 的请求均强制串行通过：
1. **串行礼貌间隔**：普通读请求间隔 ≥350ms，分类分页严格串行 ≥400ms，写操作单飞互斥且间隔 ≥800ms（差量提交步间暂停 ≥1000ms）。
2. **仅幂等读重试**：遇 HTTP 429/502/503/504 或网络超时时执行指数退避（1s → 2s，最多 2 次）；写操作（选课/退课）**绝不自动重试**，避免重复提交。
3. **熔断保护**：遇到 `code === '302'` / 登录页 HTML 或连续 3 次异常立即打开 30 秒熔断器，停止后续请求并提示用户刷新登录态。
4. **零后台轮询 / 零自动抢课**：关注清单仅支持人工点击触发查询（强制 10 秒冷却），绝不使用 `setInterval` 刷接口，也不包含自动提交开关。
