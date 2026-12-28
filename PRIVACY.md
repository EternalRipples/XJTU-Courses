# 隐私政策（Privacy Policy）— XJTU Courses

**生效日期**：2026 年 12 月 28 日  
**适用产品**：XJTU Courses 浏览器扩展（Chrome / Microsoft Edge / Firefox）

---

## 1. 性质声明（非官方学生开源工具）

**XJTU Courses** 是由学生自主维护的**非官方开源浏览器扩展**（MIT License），与西安交通大学及其教务处、网信中心或任何商业机构无任何官方隶属、授权或合作关系。扩展源代码完全开放，任何用户均可审计其网络与存储行为。

## 2. 纯本地运行与零数据收集

- **无自建后端服务器**：本扩展 100% 运行于您的本地浏览器中，不向开发者或任何第三方统计、分析、广告平台上传任何数据。
- **不收集身份凭证与个人隐私**：本扩展**绝不读取、记录、存储或传输**您的 NetID 账号密码、登录验证码、浏览器 Cookie、学号、真实姓名、班级、手机号、电子邮箱或身份证号。
- **同源教务交互**：扩展仅在您已亲自登录的西安交通大学本科生选课页面（`xkfw.xjtu.edu.cn` / 可选 `webvpn.xjtu.edu.cn`）内，依托您当前浏览器的原生同源会话发起课程查询或您明确人工点击的交互，绝无后台自动轮询或静默提交。

## 3. 本地存储用途

扩展仅使用浏览器本地存储（`chrome.storage.local` / `localStorage`）在您的设备上保存以下非敏感使用偏好与排课数据：
- 您手动创建的暂存箱课程、多份本地排课草稿与自定义时间占用；
- 主题模式（浅色/深色）、列表视图模式（按课程分组/平铺）、冬夏作息选择与分栏宽度；
- 课表导出（PNG / `.ics`）均完全在浏览器本地生成并直接下载到您的设备，不经由外部服务器。

您可随时在扩展内清空数据，或在浏览器中卸载扩展以彻底删除上述本地记录。

## 4. 可选功能：AI 排课助手与 API Key 边界

- AI 搜索推荐与 AI 智能排课为**完全可选、纯人工点击触发**的功能；如果您不使用 AI 功能，扩展不会向任何外部 AI 接口发起请求。
- 您填写的 **API Base URL、模型名称与 API Key** 仅保存在您本机浏览器的本地存储中。
- 仅在您主动点击「AI 搜索推荐」或「AI 生成完整排课方案」按钮时，浏览器才会直接向**您自行配置的接口地址**发送必要的课程筛选上下文与偏好提示词，绝不经过开发者或任何第三方中转服务器。

## 5. 早期只读联调版（`-alpha-readonly`）的脱敏诊断说明

- 早期只读联调版内置的「导出脱敏诊断 JSON」功能**不会自动上传任何数据**。
- 诊断报告仅在您主动点击导出按钮后于本地生成，系统会双层自动剥离 `token`、`Cookie`、`Authorization`、学号、姓名、班级、手机号、邮箱、身份证号及 WebVPN 编码段，仅保留接口路径模板、字段结构（Schema）与公开课程脱敏样本。
- 导出前必须经过**可读的隐私确认预览弹窗**，由您肉眼复核并自行决定是否编辑、复制或下载分享；正式发布版打包时会自动剔除联调专用旁听脚本。

## 6. 最小权限原则

本扩展严格遵循 Manifest V3 最小权限原则：
- `activeTab`：仅在您点击工具栏图标时检测当前标签页是否为西交选课页面。
- `storage`：仅用于本地持久化排课草稿、界面偏好与您自行填写的 AI 配置。
- `host_permissions`：严格限定于西交选课系统域名（`xkfw.xjtu.edu.cn`、`webvpn.xjtu.edu.cn`）。
- `optional_host_permissions`（`https://*/*`）：仅作为可选权限用于您主动配置的自定义 AI API 接口域名。

## 7. 政策更新与联系方式

如本隐私政策有实质性更新，将在项目仓库的 `PRIVACY.md` 与 `CHANGELOG.md` 中同步公示。如有任何隐私或安全疑问，请通过项目 GitHub 仓库的 Issues 页面反馈。

---

## English Summary (For Browser Add-on Store Review)

- **Unofficial Open-Source Student Tool**: *XJTU Courses* is an independent MIT-licensed open-source browser extension for Xi'an Jiaotong University students and is not affiliated with the university.
- **100% Local Execution & Zero Telemetry**: The extension operates locally in the user's browser with no developer-hosted backend, analytics, tracking, or third-party data sharing.
- **No Credential or PII Collection**: It never collects, stores externally, or transmits NetID passwords, cookies, student IDs, real names, phone numbers, emails, or government IDs.
- **Optional AI Assistant**: Any user-supplied API Key and endpoint URL are stored solely in local browser storage (`storage.local`) and transmitted directly from the user's browser to the user-configured API endpoint only upon explicit manual user action.
- **Least Privilege**: Uses only `activeTab`, `storage`, XJTU course portal `host_permissions`, and `optional_host_permissions` for user-configured AI endpoints.
