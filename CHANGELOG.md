# 更新历史 (Changelog)

## v1.1.1 (2026-12-28)

**全校稳定发版收尾与安全护栏加固版**：

### 1. P0 高频回归与硬 Bug 修复
- **限流器取消不熔断 & 不卡死**：`src/config.js` 的 `createRateLimiter` 完整支持 `signal` 中断 `sleep`，遇到主动取消（`err.code === 'ABORTED'`）立即抛出且**不累加 `consecutiveErrors`、绝不触发熔断**；`content.js` 的 `ensureCategoryLoaded` 在切换分类中止旧请求时立即清理 `_catInflight[cacheKey]` 并防陈旧 aborted promise 复用，彻底避免秒切回同一分类卡死在转圈。
- **取消志愿下拉框无防抖 `mouseover` 预取**：`src/render.js` 将志愿下拉框悬停预取改为 **280ms 防抖（`mouseout` 立即取消）+ `focusin`**，防止滚轮快速划过列表时灌爆全局串行限流队列。
- **修复嵌套 `tcList` 分类截断判断**：`adapters/xjtu/client.js` 的 `fetchCategory` 改按未展开原始父课程条数 `rawLoadedCount` 与 `rawPages > maxPages` 判定 `truncated`，修复嵌套教学班分类因展开后总条数超过 `totalCount` 而漏显截断提示与服务端检索按钮的问题。
- **修复状态残留与草稿索引错位**：顶栏切选课轮次时自动清空搜索词及 `#nx-filter-campus` 等全部筛选条件；在「已选 / 收藏 / 关注」标签切换顶栏校区时不再覆写 `#nx-filter-campus` 误藏其他校区已选课；`deleteDraft(idx)` 删除靠前草稿时同步修正 `previewDraftIdx` 与 `expandedDraft` 索引。
- **收口正式版空诊断按钮**：当 `DIAG_EXPORT_ENABLED` 与 `READ_ONLY_MODE` 均关闭时，降级提示卡片隐藏「导出脱敏诊断 JSON」按钮，避免引导正式版用户导出一份空白报告。

### 2. P1 兼容、隐私、本地 Ollama 与算法口径补齐
- **AI Key & 年级按学号哈希隔离**：新增 `NX.studentScopedKey` / `loadStudentScoped` / `saveStudentScoped`，将 `aiConfig`（含 API Key）与 `grade` 按学号哈希隔离存储（跨轮次保留、多人共用电脑互不串号，自动迁移并清理旧全局键），并同步将 `PRIVACY.md` 中表述修正为更准确的「学号哈希隔离」。
- **彻底打通 Firefox & 本地 Ollama**：`options.js` 与 `background.js` 生成扩展 Match Pattern 时自动剥离 `:port`（如 `http://127.0.0.1:11434` → `http://127.0.0.1/*`），修复带端口地址触发 `Invalid match pattern`；调用本地 Ollama 遇 `HTTP 403` 时给出配置 `OLLAMA_ORIGINS` 的明确引导；`README.md` 明确提示 Firefox 128+ 需安装打包好的 `-firefox.xpi`。
- **修复 AI 排课返回值检查、权限防抖与公选优化器口径**：`callAI` 严格校验 `saveDraftByName` 返回值（5 份草稿满槽取消覆盖时不再误报成功）；`#xjtucourses-api` 域名权限检测增加 250ms 防抖与序号防乱序；`volunteerPlan` 与志愿面板对共用通识队列（`XGXK`）展示「共用队列期望中签门数」，消除「当前全中 100% / 最优 92% 却建议调整」的口径矛盾。
- **零散细节与 CI 补齐**：`parseWeekSet` 与 `splitScheduleSegments` 兼容 `第1周-第16周` 和 `1-8(单),9-16周`；课表与 PNG 导出的跨校区黄虚线框精准匹配到「课程 + 星期 + 具体时段」；`.ics` 导出对 `X-WR-CALNAME` 与 `UID` 同步做 RFC 5545 75 字节折行；新增 10 项 `v1.1.1` 专项回归测试（全套共 54 项自动化测试）并将 `npm run test:browser` 接入 GitHub Actions CI。

### 3. 发版前安全护栏与西交官方作息核准
- **逐节核准西交正式作息表**：对照西安交通大学教务处正式冬春 / 夏秋作息表，将 `adapters/xjtu/constants.js` 第 1–12 节校准为每节 50 分钟（小课间 10 分钟、第 2-3 / 6-7 节大课间 20 分钟；冬春下午 14:00 起、夏秋下午 14:30 起），`docs/API_AUDIT.md` 对应条目正式转绿。
- **未实测轮次安全护栏 & 高峰期温和限流**：针对尚未真机验证的二/三轮正选与实验课（`SYKC`）新增顶栏温和提示，默认锁定非预选轮次的「草稿批量差量提交」（`REALTIME_DRAFT_PROMOTE_ENABLED = false`）以防高峰期误退热门课；启动后后台补齐 `XGXK` 分页的请求间隔放宽至 `650ms`，对教务服务器更友好。

## v1.1.0 (2026-12-28)

**全面工程审计修复与稳定性加固版（Chrome / Edge / Firefox 真正双端可用）**：

### 1. 硬 Bug 修复
- **真正修复 Firefox MV3 兼容**：重构 `popup.js` 与 `src/config.js` 的 `NX.store` / `NX.sendRuntimeMessage`，区分 Firefox `browser.*` 纯 Promise API（不传回调参数）与 Chrome/Edge 回调 API，彻底修复 Firefox 弹窗报错与本地存储崩溃；`scripts/pack.cjs` 同步为 Firefox `.xpi` 自动转换 `background.scripts` 并保留 `gecko`，为 Chrome/Edge `.zip` 保留 `background.service_worker` 并剥离 `gecko`。
- **修复顶栏切换选课轮次自动弹回原轮次**：`NX.launch(overrideOpts)` 优先保留用户显式切换的轮次与校区，不再被 `sessionStorage` 中的旧值覆盖回滚；顶栏切换校区同步联动左侧校区筛选。
- **修复退选/选课/草稿差量提交状态隐患**：
  - `adapters/xjtu/client.js` 中 `dropCourse` 不再丢弃 `studentstatus.do` 返回的 `code === '-1'` 明确拒绝结果；
  - 延长选退课队列轮询窗口（选课 12×700ms / 退选 8×600ms），队列超时或网络异常不再误报成功而是返回 `uncertain` 并触发强制刷新核对；5 个志愿全被占用（`usable.length === 0`）时严格拦截不再退化放行；
  - `promoteDraft` 改走带预选 `XGXK` 补齐的 `refreshSelected`，前置过滤 `canDelete === false` 禁退课程；正选/补退选阶段将无冲突新选排在退选之前降低丢课风险，全部确认/输入交互替换为统一 Shadow DOM 弹窗。
- **修复翻页后展开课程“原地消失”**：`src/render.js` 在同列表上下文重绘（展开/收起分组、组内过滤、暂存、收藏）时保留当前 `_renderCursor` 与滚动位置；`jumpToCourse` 在目标课已在当前列表中时不再粗暴清空搜索词与筛选；志愿下拉框改用悬浮预取 + 原位更新 `<option>` 属性，消除 Windows 下弹出闪关问题。

### 2. MV3 AI 跨域代理、概率校正与解析导出升级
- **MV3 Background AI 代理与按需单域名授权**：新增轻量 `background.js` 与 `options.html/js`，在用户主动授权单个 AI 域名后由后台代理发请求，彻底支持国内中转站、Azure OpenAI、自建 OneAPI/vLLM 与本地 Ollama；`src/ai.js` 新增 60s 超时与取消按钮、候选池超限截断提示，以及覆盖非空暂存箱前的三选一确认弹窗。
- **志愿优化器与概率算法校正**：`src/probability.js` 接入 `sharedVolunteerCategories`（让校选通识 `XGXK` 全分类共享 1–5 志愿约束求解，不再把多门不同通识全推第 1 志愿）；浏览未选课程时分母计入申请人自身 `+1`（满容 30/30 或 1/1 不再误标 100% 稳中）；仅公开第 1 志愿人数时隐藏伪精确的 `0.01%` 联合百分比，改为诚实的风险区间提示。
- **分页可取消 + 截断提示 + 服务端关键词检索**：分类拉取接入 `AbortController`（切标签立即终止旧队列）与实时页数进度显示，单次分页上限提升至 25 页（1250 班），超限时提示并支持一键向教务服务端发起关键词直连检索。
- **周次解析与 PNG / `.ics` 导出修补**：`parseWeekSet` 改为按段分别解析单双周（修复 `1-8周(单),9-16周` 与 `1-4周(单),6-12周(双)` 误滤，避免教室数字误当周次），放宽节次上限至 14 节；`.ics` 改按 RFC 5545 §3.1 标准的 UTF-8 75 字节折行、新增非周一日期校验与一键对齐、新增可选 `VALARM` 课前提醒；PNG 导出防标题与右上角校区图例重叠并标注跨校区预警总数。

### 3. 数据隔离、隐私口径与工程卫生
- **跨学期 / 多账号隔离 & 统一扩展存储**：`stageCart`、`savedDrafts`、`pinnedCourses`、`manualEvents`、`favorites`、`volunteerLocks` 全面按「学号 FNV-1a 哈希 + 轮次」隔离（自动迁移 v1.0.x 旧数据）；将原散落在教务域名 `window.localStorage` 的 4 项界面偏好统一迁入 `chrome.storage.local` 并清理原键。
- **隐私政策与更新检查诚实对齐**：`PRIVACY.md` 明确披露 GitHub Releases 匿名版本检查与单域名 `optional_host_permissions` 用途；`src/update.js` 在断网或 GitHub API 403 限流时如实报错，不再误提示「已是最新」；课表冲突红框按「课程 ID + 冲突时段」精准标红；`scheduleRanges()` 增加 `WeakMap` 缓存；正式版关闭诊断时零脱敏缓存开销；收紧 `popup.js` 对 WebVPN 非选课页面的状态提示并同步清理 `docs/ARCHITECTURE.md` 过期描述。

## v1.0.1 (2026-12-28)

**Edge / Chrome 扩展商店合规与发布门面精修版**：
- **双端精准打包（Chrome/Edge vs Firefox）**：`scripts/pack.cjs` 为 Chrome/Edge（`-chrome.zip`）自动剥离 Firefox 专有 `browser_specific_settings`（`gecko`）节点，仅在 Firefox（`-firefox.xpi`）中保留，避免 Edge Partner Center 校验警告。
- **极致最小权限收紧**：移除 `manifest.json` 中未通过 `chrome.permissions.request()` 实际调用的 `optional_host_permissions: ["https://*/*"]`，权限收敛至仅 `activeTab`、`storage` 与西交选课域名（AI 功能直连支持 CORS 的自定义端点）。
- **仓库与 README 首屏精简**：清理开发期遗留的内部联调指令文档 `docs/AGENT_TEST_PROMPT.md`，精简 `README.md` 顶部状态说明并将 3 张界面预览图前置至首屏。

## v1.0.0 (2026-12-28)

**预选期正式版（基于真实 `xkfw.xjtu.edu.cn` 第一阶段预选全链路实测闭环）**：

- **工作台内直接选课 / 退选（已解锁 `READ_ONLY_MODE = false`）**：
  - 完整对齐 2026-12-28 实测抓到的西交原生写操作链路：预选填报前先查 `elective/course/volunteer.do` 校验该课可选志愿档位 → `POST elective/volunteer.do` 提交志愿 → `POST elective/studentstatus.do` 队列落库确认 → 自动同步已选课表与实时报名数；
  - 退选经二次确认弹窗后调用 `GET elective/deleteVolunteer.do` + `POST elective/studentstatus.do` 确认，自动识别 `courseResult.do` 中的 `canDelete === "0"` 禁退标记；
  - 因实测确认西交教务无原生原地改志愿接口，`CHANGE_VOLUNTEER_ENABLED` 继续默认硬锁禁用以防止非原子先退后选导致误丢名额；
  - 正式构建产物自动移除联调专用 `native-observer.js` 与 `MAIN` world 注入，输出干净的 `xjtu-courses-v1.0.0-{chrome.zip,firefox.xpi}`。
- **第一阶段预选「1志已报」与中签概率预测精准校准**：
  - 修复预选抽签前后端 `numberOfSelected=0` 导致卡片/查余量误显示 `120/120` 的问题：预选期自动切换为「`1志已报 X/Y` / `1志紧张` / `1志超容`」展示与排序口径，单班「刷新人数」即时反馈最新 1 志报名数与中签预测；
  - 升级五志愿概率引擎：经西交原生「已选志愿」表头实锤官方列名为「第一志愿人数」，第 1 志愿按实时 `numberOfFirstVolunteer` 精确计算中签率（如 `82%`），当 1 志超容时 2–5 志愿精确判定为 `0%`，当 1 志未满时 2–5 志愿给出清晰的风险等级参考（`较稳 / 中等 / 偏紧 / 极低`）。
- **已选公选课自动同步、共用志愿队列提示与多志愿课表体验升级**：
  - 修复预选期 `courseResult.do` 不返回校选通识（`XGXK`）导致原系统已选公选课不显示、且在插件内选通识课后被 `refreshSelected` 清空的问题：启动后后台礼貌补齐同步 `XGXK` 已选状态，并为所有选退课增加写后读防回滚保护；
  - 识别西交校选通识全分类共用第 1–5 志愿队列规则：在「校选通识」顶部与志愿下拉框中直接标注各志愿档位被哪门已选通识课占用（如 `第一志愿 (已选：xxx)`）；
  - 修复同课程号（如高数、大物）填报多个平行志愿班次时重复累加学分、同课平行班互报冲突与课表挤成细条的问题：全局按 `courseCode` 去重汇总真实学分（`已选 X 门课 (Y 志愿) · Z 学分`），同课平行班零误报冲突，课表新增 **「主志愿 / 全部志愿」** 一键切换（默认主志愿并标注 `(+N备选)`）；
  - 加固 9 项真机边界细节：全满志愿防 `NaN` 提交、切分类自动清理不匹配通识板块筛选、避免「刷新」重复分页拉取、跳过无志愿号置入课不中断志愿优化器、轮次切换补传 `batchType` 并清理状态、URL `?token=` 兜底读取。
- **通识板块学分核对、扩展课程元信息与志愿档位实时灰显**：
  - 实测核查 `xjtu.app/course` 已返回 404 且西交暂无成熟公开的结构化评课站点，彻底移除评课死链模块并拆出干净的纯本地搜索联想模块 `src/suggest.js`；
  - 接入真实 `courseSection`（通识板块）与学生 `totalCredit` / `getCredit` 学分档案：左侧新增「通识板块」下拉筛选，右侧升级为「学分构成与通识板块统计」（支持点击板块反选左侧课程）；
  - 卡片与详情弹窗补充呈现真机核实字段：考核方式、考试时间、授课语言（非汉语高亮）、先修课程要求、限性别男女名额、可候补容量与教务规则冲突提示；
  - 预选志愿下拉框实时联动本地同课已选志愿及 `course/volunteer.do` 返回的 `isUse` 状态，自动灰显已占用/不可选档位并默认切到首个可用志愿。
- **隐私脱敏进一步加固**：补充拦截 `operateIP`、`teacherNameList`、`trainingCode`、IPv4 地址与 `student/xkxf.do` 个人学院/专业/年级字段。
- **品牌更名与商店上架前置完备**：全局规范更名为 **XJTU Courses**，新增根目录 [PRIVACY.md](PRIVACY.md)、300×300 PNG 商店图标（`docs/store/icon-300.png`）与 3 张 1280×800 PNG 界面预览图（`docs/screenshots/`）。

## v1.0.0-alpha-readonly (2026-12-27)

真机只读联调加固与发布门面打磨版（仅完成本地 Mock 端到端测试，面向西交本校同学只读安全实测）：

### 真机防翻车兜底与只读联调加固
- **双层只读硬锁（默认 `READ_ONLY_MODE = true`）**：UI 交互层与 `adapters/xjtu/client.js` 网络层双重拦截所有写接口（选课、退选、改志愿、批量同步等），顶栏常驻醒目的「🔒 只读联调模式（已禁止提交/退课）」徽章。
- **高危推断操作独立硬锁（`CHANGE_VOLUNTEER_ENABLED = false`）**：将推断实现的「先退后选」组合改志愿标记为高危禁用，在真机确认西交是否存在原生改志愿接口前默认绝不允许执行。
- **一键无损退回原生页面（悬浮胶囊 + `Esc` 快捷键）**：右下角始终保留轻量悬浮切换胶囊，按 `Esc` 自动依次关闭弹窗/联想并无损收起工作台，随时回到西交原生选课页面。
- **组件级与接口级温和降级**：新增 `NX.safeRender` 渲染容错边界与 `parser.js` / `client.js` 结构异常感知，单个分类或余量接口返回结构不符时仅局部降级并引导导出诊断 JSON，绝不白屏。
- **内置「一键导出脱敏诊断 JSON」（含原生写接口被动旁听）与自动比对脚本**：工作台支持先肉眼预览确认再复制/下载脱敏报告；在 `-alpha-readonly` 联调构建中新增零额外权限的 `MAIN` world 被动旁听器（`adapters/xjtu/native-observer.js`，正式版构建由 `scripts/pack.cjs` 自动剔除），可在同学于西交原生页面手动选/退/改志愿时自动记录脱敏后的写接口路径、参数 Schema 与响应结构并跨刷新保留，全程免开 F12；`scripts/diff-diagnostic.cjs` 同步支持展示原生写接口旁听摘要。

### 西交纯本地实用亮点与高分屏适配
- **课程列表「按课程折叠聚合 + 展开紧凑班次表」（方案 A）**：针对真实西交选课页同课 10~25 个平行教学班铺开过乱的实测反馈，默认按课程号折叠聚合（一屏扫 6~8 门不同课程，汇总余量/无冲突班数/教师/星期）；展开后零重复紧凑比对多班，内置组内「隐藏冲突班 / 仅看有余量」快捷勾选；单班课自动直显，顶栏保留一键切换「全部平铺」。
- **首轮真实 `xkfw.xjtu.edu.cn` 联调字段校准（2026-12-27）**：
  - 修正真实西交校区字典编码（`4=苏州校区`、`5=创新港校区`、`8=海南国际学院`、`9=创新港畅园`）；
  - 读取 `currentBatch.display*` 轮次开放开关自动灰显未开放分类，并将 `dataList: null` 优雅识别为空分类而非误报异常；
  - 接入真实已选标记 `isChoose`、真实选课备注 `extInfo` / `showContents`、通识板块 `courseSection` 与限性别提示 `limitGender`，自动清洗如 `外文楼A 外文楼A-601` 的重复楼名前缀；
  - 在预选模式下也开放「查余量」按钮便于核对 `capacity.do`，并加固 `student/{studentCode}.do` 脱敏规则彻底剥离 `schoolClassName` 等个人班级/专业字段；
  - 明确文档说明 `https://xkfw.xjtu.edu.cn` 校内外（含手机流量）均可公网直连，无需 WebVPN。
- **真机实测时间段解析修复**：兼容西交真实返回的双「节」字写法（如 `1-6周 星期二 第1节-第2节 西2东-342`），修复原先 `-第2节` 残留进教室栏与单节截断的问题。
- **西交四校区清晰色标与跨校区通勤预警**：为兴庆（蓝）、雁塔（青）、曲江（琥珀）、创新港（紫藤）配备明暗双主题色标；按跨创新港 ≥90 分钟 / 城区校区互通 ≥50 分钟规则在卡片与周课表醒目预警同日相邻节次跨校区排课。
- **草稿课表纯本地导出（HD PNG & 标准 `.ics`）**：新增 `src/export.js`，支持将当前已选、暂存箱或任意草稿一键本地导出为 2× 高清 PNG 课表图或 RFC 5545 标准 `.ics` 日历文件（支持单双周/分段周次 `RRULE` 与自定义第 1 周周一日期）。
- **Windows 125% / 150% DPI 缩放适配**：优化 `content.css` 响应式顶栏与弹窗高度，已在 `1536×864`（125% DPI）与 `1280×720`（150% DPI）下验证零横向溢出与按钮无裁切。

### 品牌更名与商店上架准备（2026-12-28）
- **项目统一更名为 `XJTU Courses`**：全面统一 `manifest.json`、工作台顶栏与浮窗、弹出页、打包产物前缀（`xjtu-courses-v*`）、诊断导出文件名、样式/DOM 标识及全部文档，同时保留 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 对 `smartThise/NextTHUxk` 设计灵感的规范致谢。
- **补齐 Edge 扩展商店上架前置文件**：新增根目录隐私政策 [PRIVACY.md](PRIVACY.md)、300×300 PNG 商店图标 [docs/store/icon-300.png](docs/store/icon-300.png) 及 3 张 1280×800 PNG 模拟数据预览截图（`docs/screenshots/`），强化 `.gitignore` 隐私数据忽略边界。

### 隐私最小权限审计与开源发布门面
- **最小权限收紧（`manifest.json`）**：移除 `unlimitedStorage`、`https://api.github.com/*` 与 `web_accessible_resources` 中的 `<all_urls>`；AI 自定义域名改用 `optional_host_permissions: ["https://*/*"]`，零安装警告。
- **GitHub 发布门面**：更新 `README.md`（功能对照表、3 张本地 Mock 高清截图、Chrome/Edge/Firefox 三步安装教程、隐私安全 FAQ）、完善 `.gitignore` 与 `.github/ISSUE_TEMPLATE/`（Bug 反馈与真机接口字段适配模板）。

## v1.0.0-beta (2026-12-27)

首次发布 **XJTU Courses 早期测试版**（仅完成本地 Mock 端到端测试，尚未在真实西交教务系统完成真机实测）：

### 架构与功能
- **适配层与 UI 彻底解耦**：所有西交 `xkfw.xjtu.edu.cn`（`xsxkapp`）接口路径、字段映射、作息与校区配置隔离在 `adapters/xjtu/`；核心工作台（`src/` + `content.js`）仅消费 `StandardCourse` 统一标准模型。
- **安全与教务风控防护**：坚持只读增强、可视化排课与人工触发原则，**移除任何后台自动轮询与自动抢课逻辑**；全链路引入串行礼貌限流、幂等读指数退避与 302 熔断保护。
- **周课表与冲突引擎**：支持冬春季/夏秋季作息切换、单双周精确判冲、兴庆/雁塔/创新港跨校区赶课提醒与自定义占用。
- **暂存箱、5 份草稿与多协议 AI 助手**：支持 JSON 导入导出、人工确认差量提交及 OpenAI Chat Completions / Responses / Anthropic Messages 三协议。
- **合规与联调文档**：新增 `docs/API_AUDIT.md`（逐项核查 `[已核对]` 与 `[待真机验证]`）、`docs/REAL_TESTING.md`（真机联调与脱敏抓包指南）与 `THIRD_PARTY_NOTICES.md`。
