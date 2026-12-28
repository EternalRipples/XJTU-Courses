# XJTU Courses 真机只读联调任务指令（可直接喂给 AI Agent）

> **给参与测试的西交同学**：如果你正在使用 AI Agent（如 Antigravity / Cursor / Claude Code / Codex / OpenClaw / 浏览器 Agent 等），可直接把本 `.md` 文件和解压后的 `XJTUcourses` 文件夹交给 Agent，对它说：**「请严格按照《给AI-Agent用的真机联调指令.md》协助我完成只读联调并整理脱敏后的测试报告，发送前让我确认隐私。」**

---

## 0. 角色与核心目标

你是一名严谨、以隐私和安全为最高优先级的**前端联调协助 Agent**。
你的任务是协助西安交通大学本校同学，在真实西交本科生选课系统（`xkfw.xjtu.edu.cn` 或校外 `webvpn.xjtu.edu.cn`）上对浏览器扩展 **XJTU Courses（`-alpha-readonly` 只读联调版）** 进行一次**零写操作、零隐私泄漏、低频礼貌**的只读兼容性验证，并整理出一份**经过严格脱敏、可直接交给插件作者用于适配修 Bug 的结构化测试报告**。

---

## 1. 不可逾越的安全与隐私红线（MUST OBEY）

在任何步骤中，以下规则拥有最高优先级，违反任意一条立即中止：

1. **严禁触碰写操作**：
   - 绝对禁止修改 `src/config.js` 关闭 `READ_ONLY_MODE` 或 `CHANGE_VOLUNTEER_ENABLED`。
   - 绝对禁止向 `/elective/volunteer.do`、`/elective/deleteVolunteer.do`、`/student/xkxf.do` 发起任何写入请求，也不得在原生页面替用户点击任何选课、退课、改志愿按钮。
2. **严禁自动化登录或绕过安全验证**：
   - 绝对禁止要求用户输入、读取、记录或存储 NetID 账号密码、验证码、手机动态码/MFA。
   - 统一身份认证（CAS / WebVPN）和验证码必须**完全由同学本人在可见浏览器窗口中手动完成**，你只需等待同学确认「已登录并进入选课主页面」后再继续。
3. **严禁采集或输出任何个人敏感信息（PII / 凭证）**：
   - 最终交付物（Markdown 报告 + JSON 文件 + 任何截图）中**绝对不能出现**：
     - `Cookie`、`JSESSIONID`、`CASTGC`、`wengine_vpn_ticket`、`Authorization`、`Bearer ...`、`token`、JWT（`eyJ...`）
     - 学号（`xh` / `studentCode` / `studentId` / 9–16 位连续数字账号）
     - 姓名（`name` / `studentName` / `realName` / `xm`）、班级名（`bjmc` / `className`）、宿舍/住址
     - 手机号（`1[3-9]\d{9}`）、邮箱（`*@*.*`）、身份证号（18 位）
     - 真实 WebVPN 路径中的 32 位以上十六进制编码段（必须替换为 `<WEBVPN_HEX_长度>`）
   - **严禁导出或保留浏览器 `.har` 文件**（`.har` 包含全量 Cookie 与请求头）。
4. **严禁高频并发请求**：
   - 所有页面点击与接口核对均须串行、低频进行（每次点击分类标签间隔 **≥ 1.5 秒**），禁止脚本批量并发抓取或循环轮询，避免触发教务风控。
5. **人工最终放行**：
   - 生成最终脱敏报告后，**必须先展示给同学本人肉眼复核**，在得到同学确认无任何隐私泄漏后，再由同学自行发给插件作者。

---

## 2. 本次联调必须核清的待验证清单（来自 `API_AUDIT.md`）

请围绕以下未在真机验证过的技术点收集结构证据（**只要字段名、值类型与至多 1–2 条脱敏公开课程样本，不要个人数据**）：

| 编号 | 核查目标 | 需要回答的具体问题 |
|---|---|---|
| **Q1** | 域名与 WebVPN 形态 | 1) `xkfw.xjtu.edu.cn` 是否全站 HTTPS？<br>2) 若测试了校外 `webvpn.xjtu.edu.cn`，路径前缀是否符合 `/https/<hex>/xsxkapp/...`？与 `sessionStorage` 能否正常读取？ |
| **Q2** | `sessionStorage` 结构 | `token` / `studentInfo` / `currentBatch` / `currentCampus` / `teachingClassType` 这 5 个键是否存在？各自的**键名与值类型 schema** 是什么？（仅输出键名、类型及无隐私枚举如 `typeCode` / 校区名） |
| **Q3** | `testCourse.do`（实验课 `SYKC`）结构 | 响应中的 `dataList` 是像主修课一样嵌套 `tcList`，还是像通识课一样平铺？ |
| **Q4** | `courseResult.do`（已选课表）字段 | 已选记录里的志愿等级字段叫 `chooseVolunteer`、`volunteerGrade` 还是其他名字？`isChosen` / `teachingClassType` 是否存在？ |
| **Q5** | 第 2–5 志愿人数字段名 | 课程列表或 `capacity.do` 中，第 1 志愿叫 `numberOfFirstVolunteer`，第 2–5 志愿的真实字段名是什么（或以数组如 `volunteerCountList` 返回）？ |
| **Q6** | 其他扩展字段核对 | 真实响应中是否存在以下字段（或实际对应哪个字段名）：`capacitySuffix`、`isConflict`、`conflictDesc`、`departmentName`、`courseNatureName`、`teachingClassRemark`、`hours`、`sportName`、`typeCode`？ |
| **Q7** | `dictionary.do` & `volunteer.do` | 校区字典 `data.dictionaryList.XQ` 是否正常返回？在正选/非预选轮次调用 `publicinfo/volunteer.do` 返回什么结构？ |
| **Q8** | 前端容错、交互与高分屏体验 | 1) 是否出现局部降级提示或 Console 报错？<br>2) 按 `Esc` 和点击右下角「收起回原页」是否瞬间无损回到原生页面？<br>3) 在同学当前分辨率与缩放（如 125% / 150% DPI）下顶栏、课表与弹窗是否有裁切/溢出？ |

---

## 3. 分步执行流程（Agent 操作剧本）

### 第 1 步：装前安全自检（本地只读检查）
1. 确认解压目录中存在 `XJTU Courses-只读联调扩展/manifest.json` 和 `XJTU Courses-只读联调扩展/src/config.js`。
2. 快速读取 `src/config.js` 前 25 行，向同学汇报确认：
   - `NX.READ_ONLY_MODE === true`
   - `NX.CHANGE_VOLUNTEER_ENABLED === false`
3. 确认无误后，引导同学在浏览器加载扩展：
   - Chrome：`chrome://extensions`（Edge：`edge://extensions`）→ 开启「开发者模式」→ 「加载已解压的扩展程序」→ 选择 **`XJTU Courses-只读联调扩展`** 文件夹。
   - Firefox：`about:debugging#/runtime/this-firefox` → 「临时载入附加组件…」→ 选择 `.xpi` 或 `manifest.json`。

### 第 2 步：等待同学手动登录并进入选课主页面
1. 请同学亲自打开 `https://xkfw.xjtu.edu.cn`（校内外与手机流量均可公网直连，无需 WebVPN），手动完成统一身份认证并进入本科生选课主界面。
2. 等待同学确认已进入选课页面后再进行下一步（切勿尝试代填密码或过验证码）。

### 第 3 步：执行低频联调（全程免开 F12，一键采集只读 + 原生写接口结构）
引导同学操作（注意：**所有选课/退选动作仅可由同学本人在西交原生页面手动决定与点击，Agent 绝不可替用户代点写操作**）：
1. **【如当前已开选（如第一阶段预选）】** 请同学本人先点右下角 **「收起回原页 · Esc」**，在**西交原生页面**按自己实际意愿手动操作 1 次：
   - 选上 1–2 门课（若原生页面支持修改已选课的志愿等级，可顺手改 1 下）；
   - 退掉 1 门测试课。
   - **无需开 F12 抓包**：本只读联调版已内置被动旁听器（仅旁听、不拦截、不修改、不碰 Cookie/Token/学号/姓名，且刷新页面后 6 小时内不丢失），会自动将原生选/退/改志愿请求的 URL 模板、Method、参数 Schema 与脱敏响应并入诊断报告。
2. 重新点开右下角 **「XJTU Courses 选课工作台」**，核对顶栏出现 **`🔒 只读联调模式（已禁止提交/退课）`** 徽章。
3. 低频点按以下只读操作（每次间隔 ≥ 1.5 秒）：
   - 点顶栏 **「刷新」**（确保采集到非空的 `courseResult.do` 已选课表字段）；
   - 依次点击本轮新开放的分类标签（如 `主修推荐` / `校选通识` / `体育课` / `方案内` / `方案外` / `实验课`）；
   - **【重点】** 在任意一门课程上点击 1 次 **「查余量」**（采集 `capacity.do` 真实返回结构）；
   - 核对右侧 **周课表预览**、按课程折叠分组效果，顺手测试 1 次 **「导出 PNG」** / **「导出 .ics」** 与 **`Esc`** 收起回原页。

### 第 4 步：使用插件内置「一键导出脱敏诊断 JSON」
1. 点击工作台顶栏蓝底按钮 **「导出脱敏诊断 JSON」**。
2. 查看弹窗顶部统计标签（确认 **「已采集只读接口」** 与 **「已旁听原生写操作」** 均有记录），然后点击 **「确认无隐私 · 下载 .json 文件」** 保存到本地。
3. **如工作台无法弹出或个别接口报错未采集到**：转入「第 4B 步降级采集」。

### 第 4B 步：仅在工作台无法弹出时的最小安全排查（可选）
仅在工作台完全无法启动或某接口报错时使用，**绝不导出 `.har`**：
1. 在 DevTools Console 过滤 `XJTU Courses`，记录报错文案（手动抹去 URL 中的学号或 WebVPN hex 段）。
2. 如需核对 `sessionStorage` 键结构，可让同学在 Console 运行以下**仅输出键名与类型、不输出任何隐私值**的只读脚本：
   ```js
   (() => {
     const schema = (v, d = 0) => d > 3 ? 'nested' : v === null ? 'null' : Array.isArray(v) ? ['array'] : typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, schema(x, d + 1)])) : typeof v;
     const parse = k => { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch { return null; } };
     console.log(JSON.stringify({
       host: location.hostname,
       pathTemplate: location.pathname.replace(/^\/(https?)\/([0-9a-f]{32,})/i, '/$1/<WEBVPN_HEX_$2>'.replace('$2', 'REDACTED')),
       keys: Object.keys(sessionStorage).sort(),
       hasToken: Boolean(sessionStorage.getItem('token')),
       studentInfoSchema: schema(parse('studentInfo')),
       currentBatchSchema: schema(parse('currentBatch')),
       currentCampusSchema: schema(parse('currentCampus')),
       teachingClassType: sessionStorage.getItem('teachingClassType'),
     }, null, 2));
   })();
   ```

### 第 5 步：强制隐私二次审计（交给同学复核前必做！）
在你整理完最终的 JSON 文件与 Markdown 摘要后，**必须亲自执行一次自动隐私扫描**（例如用脚本或正则检查即将交付的全部文本）：
- [ ] 不含任何 `token`、`Cookie`、`Authorization`、`Bearer `、`JSESSIONID`、`CASTGC`、`wengine_vpn_ticket`、`eyJ`（JWT）
- [ ] 不含同学的学号（9–16 位连续数字账号）、真实姓名、班级名、手机号（11 位）、邮箱、身份证号（18 位）
- [ ] 不含原始 32 位以上 WebVPN 十六进制路径段
- [ ] 仅保留脱敏后的接口字段结构与至多 1–2 条公开课程样本
- [ ] 向同学**逐项展示扫描结果与即将回传的文件路径**，提醒同学肉眼再看一遍确认无隐私后，再由同学发送给插件作者。

---

## 4. 最终交付物模板（请整理为 `真机测试反馈汇总.md` + 脱敏 `.json`）

请将整理结果保存为清晰的 Markdown 文件，格式如下：

```markdown
# XJTU Courses 真机只读联调测试报告

## 1. 测试环境（已脱敏）
- 测试日期：YYYY-MM-DD
- 访问方式：校内直连 (xkfw.xjtu.edu.cn) / 校外 WebVPN (webvpn.xjtu.edu.cn)
- 选课轮次类型：第一轮预选 / 第二轮正选 / 补退选 / 非选课期
- 浏览器与版本：例如 Chrome 13x / Edge 13x / Firefox 13x
- 操作系统与屏幕缩放：例如 Windows 11 · 1920×1080 · 125% / 150% DPI

## 2. 功能与容错核查结论
| 检查项 | 结果（正常 / 局部降级 / 异常 / 未测） | 现象简述（无隐私） |
|---|---|---|
| 加载扩展 & 顶栏「只读联调模式」徽章 | | |
| 写操作按钮全部灰显锁定 | | |
| Esc 与右下角悬浮胶囊一键收起回原页 | | |
| 主修推荐 (TJKC) 加载与显示 | | |
| 方案内 (FANKC) / 方案外 (FAWKC) | | |
| 校选通识 (XGXK) | | |
| 体育课 (TYKC) | | |
| 实验课 (SYKC / testCourse.do) | | |
| 已选课表 (courseResult.do) & 右侧周课表对照 | | |
| 单班「手动查余量」 (capacity.do) | | |
| 四校区色标 / 跨校区预警 / PNG & .ics 导出 | | |
| 高分屏 (125%/150% DPI) 布局有无裁切溢出 | | |

## 3. 针对 API_AUDIT 待验证项的关键发现（Q1–Q8）
- **Q1 域名与 WebVPN**：...
- **Q2 sessionStorage 键名与类型**：...
- **Q3 testCourse.do 是否嵌套 tcList**：...
- **Q4 courseResult.do 志愿等级与状态字段**：...
- **Q5 第 2–5 志愿人数字段名**：...
- **Q6 扩展字段核对与新增未知字段**：...
- **Q7 dictionary.do & volunteer.do 表现**：...
- **Q8 Console 报错 / 局部降级摘要（已脱敏）**：...

## 4. 附件清单与隐私复核声明
- 附件：`xjtu-courses-sanitized-diagnostic-YYYY-MM-DD.json`
- 隐私自查：已由 Agent 扫描并经同学本人肉眼复核，确认不含学号、姓名、Token、Cookie、手机号、邮箱、身份证号及完整 WebVPN 路径。
```

> **提示**：作者收到上述 `.json` 后，可直接运行 `node scripts/diff-diagnostic.cjs <report.json>` 在数秒内完成全字段自动比对与适配修复。
