<div align="center">

<img src="docs/logo-banner.png" alt="XJTU Courses — 西安交通大学选课工作台" width="680">

# XJTU Courses

**v1.1.1 · 西安交通大学本科生选课增强、中签概率参考与可视化排课工作台**

[![License: MIT](https://img.shields.io/badge/License-MIT-005bac.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-147a4b.svg)](manifest.json)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-6d28d9.svg)](package.json)
[![Round 1 Verified](https://img.shields.io/badge/XJTU%20Round%201-Verified-147a4b.svg)](docs/API_AUDIT.md)

[快速安装](#三步快速安装chrome--edge--firefox) · [功能一览](#原生页面-vs-xjtu-courses-功能对照) · [隐私与安全 FAQ](#隐私权限与安全-faq) · [项目来源与致谢](#项目来源参考内容与致谢) · [参与维护与贡献](#欢迎更多大佬参与维护与共建)

[隐私政策 (PRIVACY)](PRIVACY.md) · [接口核查清单](docs/API_AUDIT.md) · [功能详解](docs/FEATURES.md) · [架构设计](docs/ARCHITECTURE.md) · [第三方致谢](THIRD_PARTY_NOTICES.md)

</div>

> [!NOTE]
> **v1.1.1 · 面向全校稳定发版（透明预期与安全边界）**：
> - ✅ **第一轮预选已实测闭环**：在真实 `https://xkfw.xjtu.edu.cn`（校内外含手机流量直连）完成选课/退选、公选课共用志愿队列优化、精确 1 志中签率参考及西交教务处正式冬春/夏秋 50 分钟作息表校准；**二/三轮正选、实验课（`SYKC`）与 WebVPN 待后续轮次开放后跟进验证**（非预选轮次工作台已自动展示温和提示并暂时锁定「草稿批量差量提交」以防高峰期误退热门课）；
> - 🔒 **零自动抢课 · 纯本地运行 · 随时 `Esc` 无损回原系统**：全量草稿、暂存与 AI Key 统一存于 `storage.local` 并按学号哈希隔离（共用电脑不串号），绝无后台自动轮询或静默提交，任何时候按 `Esc` 立即无损回到西交原生选课页面；
> - 📮 **欢迎反馈与共建**：如遇辅修、跨校区、实验课、二/三轮正选等长尾场景问题，欢迎随时提交 [GitHub Issue](https://github.com/EternalRipples/XJTU-Courses/issues/new/choose) 帮助持续完善。

## 界面预览（1280×800 · 本地模拟数据）

> 以下 3 张预览图均基于内置模拟服务器（`scripts/mock-server.cjs`）渲染生成，**不含任何真实教务或个人隐私数据**。

| 浅色主题 · 双栏周课表、按课程折叠分组、四校区色标与跨校区通勤预警 |
| :---: |
| ![双栏周课表与跨校区预警（本地模拟数据预览）](docs/screenshots/workbench-timetable.png) |

| 深色主题 · 第一轮预选五志愿中签参考与志愿优化 | 暂存箱方案、通识板块学分统计与多草稿管理 |
| :---: | :---: |
| ![深色主题预选志愿优化（本地模拟数据预览）](docs/screenshots/workbench-dark-preselect.png) | ![暂存箱与多草稿管理（本地模拟数据预览）](docs/screenshots/workbench-stage-drafts.png) |

---

## 为什么做 XJTU Courses？

在多轮选课、平行班比选与多校区排课场景下，原生选课页面往往需要频繁切页对照课表、肉眼核对单双周冲突、自行估算兴庆/雁塔/曲江/创新港跨校区赶课时间，同一门课多个教学班平铺展示时也较难快速筛选，且不易并行维护多套排课方案。

**XJTU Courses** 以 **Shadow DOM 零侵入** 方式在原生选课页之上叠加一层双栏可视化排课工作台：左侧高效检索与比班，右侧实时联动周课表、冲突检测与志愿参考。所有排课草稿与课表导出均在浏览器本地完成，不改动原页面任何结构，随时可按 `Esc` 无损退回原系统。

---

## 原生页面 vs XJTU Courses 功能对照

| 场景 / 能力 | 西交原生选课页面 | XJTU Courses 工作台 |
|---|---|---|
| **课程检索、按课折叠与组合筛选** | 需逐分类翻页查找，平行班分散平铺 | 左侧统一检索 **主修推荐 / 方案内 / 方案外 / 校选通识 / 体育 / 实验** 六大分类（按轮次 `display*` 开关自动识别开放状态），**默认按课程折叠聚合 + 展开紧凑比班**（支持一键切回全部平铺与组内隐藏冲突班），支持星期/校区/通识板块/学分/节次/冲突/余量组合筛选 |
| **周课表实时联动与主志愿切换** | 选完后需切到课表页查看，多志愿易重叠 | 右侧动态时间轴实时预览（**当前已选 / 暂存箱 / 最多 5 份草稿**一键切换），支持 **冬春季 (14:00) / 夏秋季 (14:30)** 作息与隐藏周末；预选期多志愿默认仅显示 **「主志愿 (+N备选)」**，可随时切换 **「全部志愿」** |
| **学分去重与单双周精确判冲** | 同课多志愿不易一眼看清真实学分与冲突 | 同 `courseCode` 多个志愿班次自动**去重统计真实学分**且**互不误报时间冲突**；自动解析 `1-8周(单)` / `2-16周(双)` / 分段周次，并支持添加社团/实验室等**自定义时间占用** |
| **公选课同步与共用志愿提示** | 方案课与公选课分标签查看，志愿占用不够直观 | 自动同步已选校选通识课进入课表与统计；明确提示**校选通识共用第 1–5 志愿队列**，下拉框直接标明被哪门已选通识课占用 |
| **四校区色标与跨校区通勤预警** | 无跨校区赶课提示 | 为 **兴庆 / 雁塔 / 曲江 / 创新港** 标注明暗双主题色标；同日相邻节次跨校区自动预警（创新港跨港按 ≥90 分钟、城区校区互通按 ≥50 分钟纯本地计算） |
| **通识板块与扩展课程元信息** | 需逐门点开详情查看 | 左侧支持**通识板块筛选**，右侧提供**学分构成与通识板块覆盖统计**；卡片与详情弹窗直观呈现考核方式、考试时间、授课语言、先修课、限性别名额、候补名额与教务规则冲突提示 |
| **工作台内直接选课 / 退选** | 反复切页且退选缺乏二次确认 | 支持工作台内直接**填报志愿 / 选课 / 二次确认退选**，自动灰显不可选志愿档、拦截 `canDelete=0` 禁退课程、写后即时更新课表；支持草稿人工确认差量提交 |
| **预选志愿中签概率参考** | 仅显示原始「第一志愿人数」 | 预选期展示 `1志已报 X/Y` / `1志超容`：第 1 志愿精确算中签率，1 志超容时 2–5 志愿精确标 `0%`，未超容时 2–5 志愿给出 `较稳 / 中等 / 偏紧 / 极低` 风险参考与最优排序建议 |
| **课表纯本地导出** | 无原生图片/日历导出 | 一键纯本地生成 **2× 高清 PNG 课表图**、标准 **RFC 5545 `.ics` 日历文件**（支持自定义第 1 周周一日期）与 **JSON 方案备份** |
| **多协议 AI 排课助手（可选）** | 无 | 支持 OpenAI Chat Completions / Responses API / Anthropic Messages 三协议，纯浏览器本地配置、人工点击触发搜课与排课建议 |
| **异常隔离与一键无损回原页** | — | 单个分类接口异常时仅局部温和降级，绝不白屏；任何时刻按 **`Esc`** 或点右下角悬浮胶囊立即无损回到西交原生页面 |

---

## 三步快速安装（Chrome / Edge / Firefox）

本扩展采用纯原生 JavaScript + Manifest V3，**零第三方构建依赖**。可从 [Releases](https://github.com/EternalRipples/XJTU-Courses/releases) 下载打包产物，或直接克隆本仓库加载。

### Chrome / Edge（推荐）
1. **下载解压**：下载最新 Chrome/Edge 扩展包并解压到本地文件夹（不要删除该解压目录）。
2. **加载扩展**：浏览器地址栏打开 `edge://extensions`（Chrome 为 `chrome://extensions`），开启 **「开发者模式」**，点击 **「加载已解压的扩展程序」**，选择包含 `manifest.json` 的文件夹。
3. **打开使用**：登录 `https://xkfw.xjtu.edu.cn`（校内外均可直连）进入选课页，点击右下角 **「XJTU Courses 选课工作台」** 启动，随时按 **`Esc`** 收起回到原系统。

### Firefox（128+）
1. **获取 Firefox 专用 `.xpi` 包**：从 [Releases](https://github.com/EternalRipples/XJTU-Courses/releases) 下载 **`xjtu-courses-v1.1.1-firefox.xpi`**（或克隆仓库后运行 `npm run pack` 生成，`.xpi` 已自动将 `manifest.json` 适配为 Firefox MV3 所需的 `background.scripts` 与 `gecko` 配置；请勿直接加载仓库根目录给 Chrome/Edge 用的原始 `manifest.json`）。
2. **加载扩展**：地址栏打开 `about:debugging#/runtime/this-firefox`，点击 **「临时载入附加组件…」**，选择该 `.xpi` 文件。
3. **打开使用**：登录西交选课页面，点击右下角按钮即可启动。

> **本地 Ollama 用户提示**：在扩展「AI 接口域名按需授权」页输入 `http://127.0.0.1:11434` 会自动规范为合法的 `http://127.0.0.1/*` 权限；若调用时遇到 `HTTP 403`，请在启动 Ollama 前设置环境变量 `OLLAMA_ORIGINS="*"`（或 `chrome-extension://*,moz-extension://*`）并重启 Ollama。

---

## 隐私、权限与安全 FAQ

> 完整隐私政策请参阅 [PRIVACY.md](PRIVACY.md)。

<details open>
<summary><b>Q1：扩展会读取我的 NetID 密码、Cookie 或向第三方上传教务数据吗？</b></summary>

**绝对不会。**
- 扩展 **100% 运行在本地浏览器中**，没有任何自建后端服务器、统计埋点或数据上报逻辑。
- **不触碰密码与 Cookie**：所有教务查询与人工选退课均仅在已登录页面复用浏览器原生同源会话，绝不读取或外传账号密码、Cookie 与个人隐私。
</details>

<details>
<summary><b>Q2：会触发教务风控或导致误退课程吗？</b></summary>

- **纯人工触发，零自动抢课**：全代码库零 `setInterval` 后台轮询、零自动刷课或静默提交逻辑（受 `test/safety-and-decoupling.test.cjs` 自动化测试强制校验）。
- **防误操作与礼貌限速**：退选均带二次确认弹窗并拦截 `canDelete=0` 禁退课程；因西交无原生原地改志愿接口，组合先退后选默认硬锁禁用；全部网络请求经串行限流器节流（默认 ≥350ms、分页 ≥400ms），遇 302 会话失效或连续异常自动进入 30 秒保护冷却。
</details>

<details>
<summary><b>Q3：AI 助手的 API Key 安全吗？扩展申请了哪些权限？</b></summary>

- **AI Key 仅存本机，支持按需单域名代理**：API 地址与 Key 仅保存在本机浏览器的 `storage.local` 中；支持 CORS 的官方接口零授权直连，使用国内中转站、Azure OpenAI、自建 OneAPI/vLLM 或本地 Ollama 时，可在扩展设置页按需授权**仅该单个域名**走 `background.js` 代理并随时一键撤销。
- **最小权限（Manifest V3）**：基础权限仅 `activeTab`、`storage` 与西交选课域名；`optional_host_permissions` 安装时不授予任何权限，仅在用户手动点击授权单个 AI 域名时申请；所有偏好与草稿均存于扩展 `storage.local`（按学号哈希 + 轮次隔离，不写页面 `localStorage`）；检查更新仅向 GitHub Releases 公开接口发匿名只读 GET。
</details>

---

## 本地开发、测试与项目结构

项目采用 **「西交教务适配层 (`adapters/xjtu/`) + 高校无关核心工作台 (`src/` + `content.js`)」** 严格解耦架构，纯原生 JS、零构建步骤，Node.js ≥ 18 即可运行全部测试与本地模拟环境：

```bash
# 1. 运行全套自动化测试（54 项：单元测试 + 安全/解耦/权限卫生校验 + Mock HTTP 端到端测试）
npm test

# 2. 运行真实无头浏览器 MV3 扩展端到端烟测（CI 已自动接入）
npm run test:browser

# 3. 启动本地西交选课模拟器（离线开发与界面调试，非真实教务）
npm run mock
# 访问 http://127.0.0.1:8765/xsxkapp/sys/xsxkapp/*default/index.do?autolaunch=1
# 预选轮次模拟：?round=1&autolaunch=1

# 4. 拿到脱敏诊断 JSON 后，一键自动比对 adapters/xjtu/parser.js 字段差异
node scripts/diff-diagnostic.cjs path/to/sanitized-diagnostic.json

# 5. 打包 Chrome/Edge (.zip) 与 Firefox (.xpi) 发布产物到 dist/
npm run pack
```

```text
xjtu-courses/
├── manifest.json                 # Manifest V3 最小权限扩展清单（打包时自动分端适配 Chrome/Edge 与 Firefox）
├── background.js                 # MV3 后台代理（仅为经单域名显式授权的 AI 接口绕过页面 CORS）
├── options.html / options.js     # AI 接口单域名按需授权与一键撤销页
├── PRIVACY.md                    # 隐私政策声明（适用于商店上架）
├── adapters/xjtu/                # 【西交教务适配层】全部西交接口、字段映射、校区色标与冬夏作息
│   ├── constants.js              # 域名/WebVPN 探测、六大分类、四校区色标与通勤阈值、作息表
│   ├── parser.js                 # xsxkapp 原始 JSON / sessionStorage → 统一标准模型映射
│   ├── client.js                 # xsxkapp API 通信层（只读防火墙 + 串行限速 + 退避 + 熔断）
│   └── index.js                  # 注册统一适配层契约 NX.adapter
├── src/                          # 【通用核心层】仅消费标准数据模型，零硬编码教务字段
│   ├── config.js                 # 命名空间 NX、安全开关、适配层注册表、存储与通用限流器
│   ├── probability.js            # 预选多志愿中签概率参考与最优重排求解器
│   ├── state.js                  # 单双周冲突与跨校区引擎、学分去重、暂存箱、草稿差量、手动关注
│   ├── export.js                 # 纯本地 2× 高清 PNG 课表图与 RFC 5545 .ics 日历导出
│   ├── render.js                 # 容错降级渲染、按课折叠分组、动态时间轴课表与交互弹窗
│   ├── suggest.js                # 纯本地课程/教师/通识板块搜索联想
│   ├── diagnostics.js            # 脱敏诊断报告采集与隐私确认预览器
│   ├── ai.js                     # 三协议 AI 适配器、搜课与排课
│   └── update.js                 # GitHub Releases 版本检查
├── content.js / content.css      # Shadow DOM 工作台壳层、Esc 快捷收起与 HiDPI 响应式样式
├── popup.html / popup.js         # 浏览器工具栏弹出面板
├── scripts/                      # mock-server.cjs / diff-diagnostic.cjs / pack.cjs / capture-screenshots.cjs
├── test/                         # 自动化单元测试、安全解耦校验与 Mock E2E 测试
├── docs/                         # API_AUDIT.md / FEATURES.md / ARCHITECTURE.md / REAL_TESTING.md / 截图素材
├── LICENSE                       # MIT License
└── THIRD_PARTY_NOTICES.md        # 第三方设计致谢与开源合规说明
```

---

## 项目来源、参考内容与致谢

本项目是一款完全免费、采用 **[MIT License](LICENSE)** 开源的**非官方选课辅助工具**，与西安交通大学官方无任何隶属关系。在构思、实现与真机适配过程中，参考并受益于以下开源项目与热心同学的帮助，在此郑重说明并致以诚挚感谢：

1. **工作台设计灵感与交互范式参考** — **[`smartThise/NextTHUxk`](https://github.com/smartThise/NextTHUxk)**
   - 本项目的双栏液态玻璃工作台布局范式、Shadow DOM 零侵入挂载思路、多协议 AI 排课接入方式以及 GitHub Releases 版本检查机制，均深受开源项目 `smartThise/NextTHUxk`（其仓库 `README.md` 声明采用 MIT 协议）启发；
   - 在借鉴其优秀交互理念的基础上，本项目针对西安交通大学本科生选课系统（`xkfw.xjtu.edu.cn` / `xsxkapp`）从零重构了「高校适配层 + 通用核心层」解耦架构与全部业务代码。详细合规记录见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
2. **西交教务系统公开协议事实核对** — **[`Hz162/XJTU-Course-Genius`](https://github.com/Hz162/XJTU-Course-Genius)** 与 **[`another-le/xjtu-tools`](https://github.com/another-le/xjtu-tools)**
   - 初期调研西交 `xsxkapp` 公开 HTTP 路径、请求参数名与 `sessionStorage` 键名时，参考了上述西交开源社区项目中的公开接口事实信息；
   - 因上述仓库未附带显式开源许可证文件，本项目严格遵循开源合规底线，**未复制其中任何一行源代码**，所有代码均为独立编写；全部接口来源与真机核验状态均透明记录在 [docs/API_AUDIT.md](docs/API_AUDIT.md)。
3. **真机实测与体验打磨特别致谢**
   - 衷心感谢在第一轮真实选课期间热心协助进行多轮真机联调、脱敏字段核对并提出大量一线选课痛点（如平行班折叠聚合、通识共用志愿队列、多志愿学分去重与主志愿课表视图等）的西交同学，正是这些真实反馈让插件真正达到了日常顺手可用的状态。

---

## 欢迎更多大佬参与维护与共建

由于本人精力与选课环境条件有限，且高校教务系统在不同轮次（如**第二/三轮正选与补退选**、**实验课 `testCourse.do`**、**方案内/外开放轮次**、**重修/辅修**、**WebVPN 校外访问**）及后续学期中可能持续调整接口与规则，项目仍有不少值得继续打磨与扩展的空间：

- 🔭 **后续轮次实测适配**：补全二/三轮正选、实验选课及更多细分选课场景的真机校验；
- 🧩 **功能体验持续进化**：如原生公选课志愿排序接口核验、更精细的培养方案进度对照、跨学期课表与社区化改进等；
- 🛠️ **低门槛参与架构**：所有西交专属逻辑全部集中在 `adapters/xjtu/`，纯原生 JS、零构建依赖，内置本地模拟器、自动化测试与脱敏诊断字段比对脚本，非常易于二次开发与长期维护。

无论你是愿意提交一条 Bug / 接口变动反馈的 [Issue](https://github.com/EternalRipples/XJTU-Courses/issues/new/choose)、贡献一个改进体验的 **Pull Request**，还是愿意一起长期接力维护这个仓库——**都非常希望更多大佬和热心同学能够参与维护、完善这个项目，让它持续迭代下去，更好地服务于同学们的每一次选课！**

> 如果你在 Fork 后希望为自己的版本开启自动更新提示，修改 `src/config.js` 中的 `NX.GITHUB_REPO` 即可。

---

<div align="center">
<sub>MIT License · 纯本地运行 · 愿每一位同学都能选到心仪的好课</sub>
</div>
