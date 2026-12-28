# 隐私政策（Privacy Policy）— XJTU Courses

**生效日期**：2026 年 12 月 28 日  
**适用产品**：XJTU Courses 浏览器扩展（Chrome / Microsoft Edge / Firefox）

---

## 1. 性质声明（非官方学生开源工具）

**XJTU Courses** 是由学生自主维护的**非官方开源浏览器扩展**（MIT License），与西安交通大学及其教务处、网信中心或任何商业机构无任何官方隶属、授权或合作关系。扩展源代码完全开放，任何用户均可审计其网络与存储行为。

## 2. 纯本地运行与零隐私收集

- **无自建后端服务器**：本扩展运行于您的本地浏览器中，不向开发者或任何第三方统计、分析、广告平台上传任何用户数据。
- **不收集身份凭证与个人隐私**：本扩展**绝不读取、记录、存储或传输**您的 NetID 账号密码、登录验证码、浏览器 Cookie、真实姓名、班级、手机号、电子邮箱或身份证号。
- **同源教务交互**：扩展仅在您已亲自登录的西安交通大学本科生选课页面（`xkfw.xjtu.edu.cn` / 可选 `webvpn.xjtu.edu.cn`）内，依托您当前浏览器的原生同源会话发起课程查询或您明确人工点击的交互，绝无后台自动轮询或静默提交。
- **版本更新检查说明（公开匿名 GET）**：为及时提醒重要 Bug 修复，工作台在启动时（本地缓存防抖，至多每 30 分钟一次）或您手动点击「检查更新」时，会向 GitHub 官方公开 API（`https://api.github.com/repos/EternalRipples/XJTU-Courses/releases/latest`）发起一次匿名只读 GET 请求获取最新版本号与更新公告；该请求**不携带任何 Cookie、登录态、学号或本地课程数据**，且可随时离线使用。

## 3. 本地存储用途与账号/学期隔离

扩展全部持久化数据统一保存于浏览器扩展隔离存储（`chrome.storage.local` / `browser.storage.local`），**不向教务网站域名的 `window.localStorage` 写入偏好**：
- 您手动创建的暂存箱课程、多份本地排课草稿、关注清单、收藏与自定义时间占用，均按 **「学号哈希隔离（仅作本地命名空间区分，不以明文学号作为键名）+ 选课轮次」** 存储；您填写的 AI 配置（含 API Key）与本科年级亦按 **「学号哈希隔离」** 独立保存，避免换学期或多人共用电脑时发生数据与密钥串扰；
- 主题模式（浅色/深色）、列表视图模式（按课程分组/平铺）、冬夏作息、学期首日与分栏宽度等界面偏好；
- 课表导出（PNG / `.ics`）均完全在浏览器本地生成并直接下载到您的设备，不经由任何外部服务器。

您可随时在扩展内清空数据，或在浏览器中卸载扩展以彻底删除上述全部本地记录。

## 4. 可选功能：AI 排课助手、单域名按需授权与 API Key 边界

- AI 搜索推荐与 AI 智能排课为**完全可选、纯人工点击触发**的功能；如果您不使用 AI 功能，扩展不会向任何外部 AI 接口发起请求。
- 您填写的 **API Base URL、模型名称与 API Key** 仅按学号哈希隔离保存在您本机浏览器的 `storage.local` 中（多人共用电脑不会互相可见）。
- 支持浏览器 CORS 的官方接口无需额外授权即可直连；如果您使用国内中转站、Azure OpenAI、自建 OneAPI/vLLM 或本地 Ollama（`http://127.0.0.1`），可在扩展内置的「AI 接口域名按需授权」页面（`options.html`）点击授权**仅该单个域名**，扩展后台脚本（`background.js`）仅在获得您显式授权后，为您的手动 AI 点击代理发送请求并随时支持一键撤销授权。

## 5. 早期诊断导出开关说明

- 正式版默认关闭诊断采集（`DIAG_EXPORT_ENABLED = false`），常规选课期间**不会在内存中缓存或脱敏提取教务响应**。
- 仅在开发/联调版本开启诊断模式且您主动点击「导出脱敏诊断 JSON」时，才会在本地生成脱敏报告并先弹出隐私预览确认框，绝不自动上传。

## 6. 最小权限原则

本扩展严格遵循 Manifest V3 最小权限原则：
- `activeTab`：仅在您点击工具栏图标时检测当前标签页是否为西交选课页面。
- `storage`：仅用于本地持久化排课草稿、界面偏好与您自行填写的 AI 配置。
- `host_permissions`：严格限定于西交选课系统域名（`xkfw.xjtu.edu.cn`、`webvpn.xjtu.edu.cn`）。
- `optional_host_permissions`（`https://*/*`、`http://127.0.0.1/*`、`http://localhost/*`）：**安装时不授予任何额外域名权限**；仅当用户主动打开 `options.html` 并点击「授权该域名」时，通过 `permissions.request()` 仅申请用户填写的单个 AI 接口域名权限（用于 `background.js` 解决非 CORS 接口与本地 Ollama 的跨域限制），用户可随时一键撤销。

## 7. 政策更新与联系方式

如本隐私政策有实质性更新，将在项目仓库的 `PRIVACY.md` 与 `CHANGELOG.md` 中同步公示。如有任何隐私或安全疑问，请通过项目 GitHub 仓库的 Issues 页面反馈。

---

## English Summary (For Browser Add-on Store Review)

- **Unofficial Open-Source Student Tool**: *XJTU Courses* is an independent MIT-licensed open-source browser extension for Xi'an Jiaotong University students and is not affiliated with the university.
- **Local Execution & Zero Telemetry**: There is no developer-hosted backend, analytics, or tracking. The extension performs only an anonymous, credential-free GET request to `https://api.github.com/repos/EternalRipples/XJTU-Courses/releases/latest` (at most once per 30 minutes or on manual click) to check for extension updates.
- **No Credential or PII Collection**: It never collects, stores externally, or transmits NetID passwords, cookies, student IDs, real names, phone numbers, emails, or government IDs. All user drafts, AI configs (including API keys), grades, and preferences are stored strictly in extension `storage.local` (scoped by a hashed student namespace for local key isolation rather than plaintext student IDs, plus batch ID for course plans — never written to host-page `localStorage`) so uninstalling the extension removes all local data cleanly.
- **Optional AI Assistant & Per-Origin Opt-In**: Any user-supplied API Key and endpoint URL are stored solely in `storage.local` and sent only upon explicit manual button clicks. `optional_host_permissions` are never requested at install time; they are requested strictly per-origin via `permissions.request()` in `options.html` only if a user chooses to authorize a custom non-CORS AI relay or local Ollama endpoint for `background.js` proxying, and can be revoked at any time.
