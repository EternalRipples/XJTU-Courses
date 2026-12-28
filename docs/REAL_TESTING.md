# 西交本校同学真机只读联调指南（2 分钟快速版）

> [!IMPORTANT]
> **安全保障**：本次测试包为 **`-alpha-readonly` 只读联调版**，在界面按钮与底层网络层**双层硬锁了全部选课、退选、改志愿与批量提交接口**，绝不会改动你任何已选课程，请放心体验与测试。

---

## 3 步完成联调（约 2 分钟）

### 第 1 步：本地加载只读版扩展（30 秒）
1. 下载并解压 `xjtu-courses-v1.0.0-alpha-readonly-chrome.zip`（Edge 通用）。
2. 地址栏打开 `chrome://extensions`（Edge 打开 `edge://extensions`），开启右上角 **「开发者模式」**。
3. 点击 **「加载已解压的扩展程序」**，选择解压后的文件夹即可。

### 第 2 步：正常打开西交选课页体验（1–2 分钟，全程无需开 F12）
1. 直接登录 `https://xkfw.xjtu.edu.cn`（校内外与手机流量均可公网直连，无需 WebVPN），进入选课主页面。
2. **【第一阶段开选后顺手一并采齐选/退/改志愿写接口】** 先点右下角 **「收起回原页 · Esc」**，在**西交原生页面**正常操作 1 次：
   - 选 1–2 门你本来就要选的课（若原生支持把已选课改志愿等级，顺手改 1 下）；
   - 退掉 1 门测试课（第一阶段预选随选随删，不影响抽签）。
   - 插件内置的只读联调旁听器会在后台**被动记录脱敏后的写接口结构**（不拦截、不篡改、不碰 Cookie/Token/学号/姓名，刷新页面也不丢失），完全不用开 F12 抓包。
3. 重新点开右下角 **「XJTU Courses 选课工作台」**，确认顶栏显示 **`🔒 只读联调模式（已禁止提交/退课）`**，然后顺手点 3 下：
   - 点顶栏 **「刷新」**（拉取刚选完课的非空 `courseResult.do`）；
   - 在任意一门课上点 1 下 **「查余量」**（采集 `capacity.do`，预选与正选模式均已提供）；
   - 若有新开放的分类标签（方案内 / 方案外 / 实验课等）顺手各点 1 下，核对右栏周课表与按课程折叠分组体验。

### 第 3 步：一键导出脱敏诊断 JSON 并确认回传（30 秒）
1. 点击顶栏蓝底按钮 **「导出脱敏诊断 JSON」**。
2. 弹窗顶部会显示「已采集只读接口」与 **「已旁听原生写操作」** 数量，并自动展示已脱敏的结构化报告（已双层自动剥离 `token`、`Cookie`、`Authorization`、学号、姓名、手机号、邮箱、身份证号，仅保留接口路径模板、参数键名结构与脱敏样本）。
3. **请肉眼快速浏览文本框确认无个人敏感信息**（如发现任何不想分享的内容，可直接在该框内删掉，或点「清空已旁听写操作」），点击 **「确认无隐私 · 复制 JSON」** 或 **「确认无隐私 · 下载 .json 文件」** 发给开发者即可。

---

<details>
<summary>附录：手动 DevTools 抓包排查步骤（仅在工作台无法弹出或接口报错时使用）</summary>

### 隐私红线
如手动抓取响应，**严禁导出并发送完整的 `.har` 文件**（`.har` 含全量 Cookie / Token），也不要截取露出学号、姓名或请求头的图片。

### 手动核对要点
1. 按 `F12` 打开 DevTools → 切到 **Console**，过滤 `XJTU Courses` 查看报错。
2. 仅打印 `sessionStorage` 键名（不打印隐私值）：
   ```js
   console.log('keys:', Object.keys(sessionStorage), 'studentInfo keys:', Object.keys(JSON.parse(sessionStorage.getItem('studentInfo') || '{}')));
   ```
3. 如需手动脱敏单条 **Network → Response** 中的 JSON，可在本地 Console 执行：
   ```js
   function redactSample(rawObj) {
     const BAD = /token|cookie|auth|studentCode|studentId|xh|xm|^name$|realName|mobile|phone|email|idCard|sfzh|bjmc|className/i;
     const walk = (v, d = 0) => {
       if (d > 6 || v == null) return v;
       if (Array.isArray(v)) return v.slice(0, 2).map(x => walk(x, d + 1));
       if (typeof v === 'object') {
         const o = {};
         for (const [k, val] of Object.entries(v)) if (!BAD.test(k)) o[k] = walk(val, d + 1);
         return o;
       }
       return typeof v === 'string' && /\b\d{9,}\b/.test(v) ? '<REDACTED>' : v;
     };
     return JSON.stringify(walk(rawObj), null, 2);
   }
   ```

</details>
