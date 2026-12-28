# 西交接口与 DOM 来源核查清单（API & DOM Provenance Audit）

> [!NOTE]
> **真机实测进度更新（2026-12-28 第一阶段预选全闭环完成）**：已于真实西安交通大学选课系统（`https://xkfw.xjtu.edu.cn/xsxkapp/sys/xsxkapp/*default/curriculavariable.do`，校内外含手机流量公网直连）完成**第一阶段预选全链路实测**，涵盖课程拉取、非空已选课表（`courseResult.do`）、实时单班人数（`capacity.do`）、单课可选志愿档位（`course/volunteer.do`）、直接填报志愿（`volunteer.do`）、直接退选（`deleteVolunteer.do`）及写后队列确认（`studentstatus.do`）。当前 `v1.1.1` 已默认启用工作台内直接选课/退选与预选期中签概率预测；因实测确认西交无原生原地改志愿接口，`CHANGE_VOLUNTEER_ENABLED` 仍保持硬锁禁用。剩余第二/三轮正选（`typeCode: "02"`）及实验课 `testCourse.do` 待后续轮次开放后补充验证，工作台已对未实测非预选轮次增加温和提示并暂时锁定「草稿批量差量提交」。

## 参考的现存开源仓库基线（GitHub API 实时查询记录）

| 仓库 | 最近代码推送（`pushed_at`） | 最新 Commit | 开源许可证核查 | 本项目参考范围 |
|---|---|---|---|---|
| `Hz162/XJTU-Course-Genius` | `2026-09-14` | `bb0feb1e` | **无 LICENSE 文件**（All Rights Reserved） | 仅参考其 Go 代码中记录的 `xkfw.xjtu.edu.cn` HTTP 端点路径与协议字段事实，**未复用任何源码** |
| `another-le/xjtu-tools` | `2026-11-24` | `4cd65407` | **无 LICENSE 文件**（All Rights Reserved） | 仅参考其 `watchCourse.js` / `manifest.json` 中记录的西交 `xsxkapp` 端点与 `sessionStorage` 键名事实，**未复用任何源码** |
| `smartThise/NextTHUxk` | `2026-12-14` | `ce990d10` (v2.4.6) | 根目录无独立 `LICENSE` 文件；`README.md` 声明 **MIT** | 参考其工作台双栏布局理念、Shadow DOM 隔离模式、AI 三协议适配与版本检查思路（详见 `THIRD_PARTY_NOTICES.md`） |

---

## 1. 域名匹配规则（`manifest.json` `matches` & `host_permissions`）

| 规则 | 用途 | 状态 | 来源说明 |
|---|---|---|---|
| `https://xkfw.xjtu.edu.cn/*` | 西交本科生选课网（HTTPS 主域，实测校内外及手机流量均可公网直连，无需 WebVPN） | 🟢 **`[已真机验证]`** | 2026-12-27 实测直连 `https://xkfw.xjtu.edu.cn/xsxkapp/sys/xsxkapp/*default/index.do` 成功拉取 737 个教学班 |
| `http://xkfw.xjtu.edu.cn/*` | 西交选课网 HTTP 回退 | 🟡 `[兜底保留]` | 兼容兜底，实际入口为 HTTPS |
| `https://webvpn.xjtu.edu.cn/*` | 西交 WebVPN 备选入口 | 🟡 `[可选备选]` | 实测选课网可直接公网/流量访问无需 WebVPN；此处仅作备选兼容保留 |
| `optional_host_permissions` (`https://*/*`, `http://127.0.0.1/*`, `http://localhost/*`) | 按需单域名 AI 跨域代理（`background.js` + `options.html`） | 🟢 `[按需单域授权]` | 安装时不授予任何额外域名权限；仅在用户主动打开 `options.html` 并点击「授权该域名」时通过 `permissions.request()` 申请所填单个域名，解决国内中转站/Azure/OneAPI/Ollama 在 MV3 Content Script 下的 CORS 与混合内容限制；Chrome/Edge 发布包剥离 `gecko`，Firefox `.xpi` 适配 `background.scripts` |

---

## 2. API 路径、请求方法与鉴权 / Token 机制（`adapters/xjtu/client.js`）

| 接口路径 | 方法 | 请求头 / 参数 / 鉴权 | 状态 | 来源说明 |
|---|---|---|---|---|
| `token` 请求头 + `credentials: 'include'` | Header / Cookie | 从 `sessionStorage.getItem('token')` 读取并作为 HTTP 请求头 `token` 发送，同时附带 `X-Requested-With: XMLHttpRequest` 与同源 Cookie | 🟢 `[已核对]` | `another-le/xjtu-tools` (`2026-11-24`, `watchCourse.js:50,106-111`)；`Hz162/XJTU-Course-Genius` (`2026-09-14`, `query.go:468`) 使用 `Token` 头 |
| `code === '302'` 会话失效判定 | 响应校验 | HTTP 200 下 `{"code":"302","msg":"未查询到登录信息"}` 判定会话失效 | 🟢 `[已核对]` | `Hz162/XJTU-Course-Genius` (`2026-09-14`, `query.go:430`) 与 `another-le/xjtu-tools` (`2026-11-24`, `watchCourse.js:244`) |
| `GET /xsxkapp/sys/xsxkapp/student/{studentCode}.do?timestamp=...` | GET | 查询当前学生可选轮次列表 `electiveBatchList` | 🟢 `[已核对]` | `Hz162/XJTU-Course-Genius` (`2026-09-14`, `round.go:18-35`) |
| `POST /xsxkapp/sys/xsxkapp/student/xkxf.do` | POST Form | `xh`, `xklcdm`, `xklclx=01` 切换/进入选课轮次 | 🟢 **`[已真机验证]`** | 2026-12-28 预选实测确认参数与响应完全一致 |
| `GET /xsxkapp/sys/xsxkapp/publicinfo/dictionary.do?timestamp=...` | GET | 查询校区字典 `data.dictionaryList.XQ` | 🟢 **`[已真机验证]`** | 2026-12-27/28 实测校准真实校区编码（`1=兴庆, 2=雁塔, 3=曲江, 4=苏州, 5=创新港` 等） |
| `GET /xsxkapp/sys/xsxkapp/publicinfo/volunteer.do` | GET | 查询全局志愿等级列表 `dataList[{grade, name}]` | 🟢 **`[已真机验证]`** | 2026-12-27/28 实测返回第 1~5 志愿；正选轮次表现待第二轮开放复测 |
| `GET /xsxkapp/sys/xsxkapp/elective/course/volunteer.do` | GET | `queryParam={"data":{studentCode, electiveBatchCode, courseNumber, teachingClassType, wid}}` + `timestamp` | 🟢 **`[已真机验证]`** | 2026-12-28 实测新发现：原生选课前用于拉取单课可选志愿档位与占用态（`isUse`），`client.js` 已接入 |
| `GET /xsxkapp/sys/xsxkapp/elective/courseResult.do` | GET | 参数 `timestamp`, `studentCode`, `electiveBatchCode` | 🟢 **`[已真机验证]`** | 2026-12-28 实测确认平铺结构含 `chooseVolunteer`, `canDelete`, `selectStatus`, `teachingClassType`, `numberOfFirstVolunteer`；预选期仅返回方案课程，不包含校选通识（`XGXK`），故插件启动后通过 `publicCourse.do` 的 `isChoose` / `chooseVolunteer` 补齐同步 |
| `POST /xsxkapp/sys/xsxkapp/elective/recommendedCourse.do` | POST Form | `querySetting` JSON，对应 `TJKC`（主修推荐） | 🟢 **`[已真机验证]`** | 2026-12-27/28 实测 `tcList` 嵌套结构完整通过 |
| `POST /xsxkapp/sys/xsxkapp/elective/programCourse.do` | POST Form | `querySetting` JSON，对应 `FANKC`（方案内）/ `FAWKC`（方案外）/ `TYKC`（体育） | 🟢 **`[已真机验证]`** | 实测 `TYKC` 完整通过；`FANKC`/`FAWKC` 未开放时返回 `dataList: null`（第三轮 `displayFANKC=1`） |
| `POST /xsxkapp/sys/xsxkapp/elective/publicCourse.do` | POST Form | `querySetting` JSON，对应 `XGXK`（校选通识） | 🟢 **`[已真机验证]`** | 2026-12-27/28 实测平铺结构 + `teachingTimeList` 完整通过 |
| `POST /xsxkapp/sys/xsxkapp/elective/testCourse.do` | POST Form | `querySetting` JSON，对应 `SYKC`（实验课） | 🔴 **`[待开放验证]`** | 第一轮 `displaySYKC=0` 未开放，当前降级提示运行正常，待实验课开放期核对是否嵌套 `tcList` |
| `GET /xsxkapp/sys/xsxkapp/elective/teachingclass/capacity.do` | GET | 参数 `teachingClassId`, `capacitySuffix`, `xh`, `timestamp` | 🟢 **`[已真机验证]`** | 2026-12-28 实测返回完整单班字段；预选期 `numberOfSelected` 恒为 `"0"`、实际报名人数在 `numberOfFirstVolunteer` 中且不返回第 2~5 志愿数 |
| `POST /xsxkapp/sys/xsxkapp/elective/volunteer.do` | POST Form | `addParam={"data":{operationType:"1", studentCode, electiveBatchCode, teachingClassId, isMajor:"1", campus, teachingClassType, chooseVolunteer?}}` | 🟢 **`[已真机验证]`** | 2026-12-28 实测 `TJKC` 与 `XGXK` 填报成功，请求体与响应 `{"code":"1","msg":"添加选课志愿成功"}` 100% 匹配 |
| `POST /xsxkapp/sys/xsxkapp/elective/studentstatus.do` | POST Form | 参数 `studentCode`，查询写后队列状态（`code: "1"` 成功 / `"-1"` 失败） | 🟢 **`[已真机验证]`** | 2026-12-28 实测确认选课**和退选**后原生前端均会调用此接口返回 `{"code":"1","msg":null}` |
| `GET /xsxkapp/sys/xsxkapp/elective/deleteVolunteer.do` | GET | 参数 `timestamp`, `deleteParam={"data":{operationType:"2", studentCode, electiveBatchCode, teachingClassId, isMajor:"1"}}` | 🟢 **`[已真机验证]`** | 2026-12-28 实测退选成功，请求参数与响应 `{"code":"1","msg":"删除选课志愿成功"}` 100% 匹配 |
| 预选修改志愿（`changeVolunteer`） | 先退再选 | 无原生原地修改接口，继续硬锁禁用 (`CHANGE_VOLUNTEER_ENABLED = false`) | 🟢 **`[已实测确认不存在]`** | 2026-12-28 实测确认西交教务无原地改志愿接口；为保护学生名额安全，继续默认禁止自动先退后选，由用户参考最优建议后手动退选重填 |
| 交大門评课社区链接（原 `xjtu.app/course?q=...`） | **已移除** | 🟢 **`[已核实并下线]`** | 2026-12-28 实测确认 `xjtu.app/course` 已 404，西交暂无成熟公开的结构化评课打分站（交大門论坛 `/c/course/64` 仅 15 贴），已彻底移除死链并改为纯本地搜索联想模块 `src/suggest.js` |

---

## 3. 响应 JSON 字段映射核查（`adapters/xjtu/parser.js`）

| 原始字段名 | 所属接口 | 映射目标（StandardCourse） | 状态 | 来源说明 |
|---|---|---|---|---|
| `teachingClassID` / `courseName` / `teacherName` / `teachingPlace` / `campus` | 推荐/方案/通识/已选 | `id`, `name`, `teacher`, `location`, `campusId` | 🟢 `[已核对]` | `Hz162/XJTU-Course-Genius` (`query.go:88-100, 315-380`) 与 `another-le/xjtu-tools` (`watchCourse.js:330-354`) |
| `tcList`（嵌套教学班列表） | `TJKC`/`FANKC`/`FAWKC`/`TYKC` | 展开为多个 `StandardCourse` | 🟢 `[已核对]` | 双仓核对 (`query.go:360`, `watchCourse.js:330`) |
| `teachingTimeList[{weekName, dayOfWeek, beginSection, endSection, teachingPlace}]` | `XGXK` (`publicCourse.do`) | `timeText` & `StandardScheduleSlot[]` | 🟢 `[已核对]` | `Hz162/XJTU-Course-Genius` (`2026-09-14`, `query.go:322-330`) |
| `sportName` | `TYKC` | 拼接为 `courseName-sportName` | 🟢 `[已核对]` | `Hz162/XJTU-Course-Genius` (`2026-09-14`, `query.go:366-378`) |
| `classCapacity` / `numberOfSelected` / `isFull` / `capacitySuffix` | 课程列表 & `capacity.do` | `capacity`, `enrolled`, `remaining`, `isFull`, `_adapterMeta.capacitySuffix` | 🟢 `[已核对]` | `another-le/xjtu-tools` (`2026-11-24`, `watchCourse.js:187-205, 333-348`) 与 `Hz162/XJTU-Course-Genius` (`query.go:420-423`) |
| `courseNumber` / `kch` | 课程列表 | `courseCode` | 🟢 `[已核对]` | `another-le/xjtu-tools` (`2026-11-24`, `watchCourse.js:325`) |
| `credit` / `campusName` / `courseType` / `courseTypeName` / `publicCourseTypeName` / `typeName` | `courseResult.do` & 课程列表 | `credits`, `campusName`, `category`, `categoryLabel` | 🟢 `[已核对]` | `Hz162/XJTU-Course-Genius` (`2026-09-14`, `query.go:93-98, 319-321, 360-361`) |
| `numberOfFirstVolunteer` | 课程列表 | `volunteers[0]`（第一志愿人数） | 🟢 **`[已真机验证]`** | 2026-12-27 实测 `TJKC` / `XGXK` / `TYKC` 均返回 `numberOfFirstVolunteer`（字符串数字） |
| 第 2~5 志愿人数（教务后端**不公开**） | 课程列表 & `capacity.do` | `volunteers[1..4]` | 🟢 **`[已真机验证]`** | 2026-12-28 实测与原生「已选志愿」表头（「第一志愿人数」）双重确认：**仅公开第 1 志愿人数**；第 1 志愿精确算中签率，1 志超容时 2–5 志精确判 `0%`，未超容时 2–5 志给出 `较稳 / 中等 / 偏紧 / 极低` 风险参考 |
| `chooseVolunteer` / `canDelete` / `selectStatus` | `courseResult.do` / 列表 | `selectedRank`, `canDelete` | 🟢 **`[已真机验证]`** | 2026-12-28 非空 `courseResult.do` 实测确认，`canDelete === "0"` 自动禁用退选按钮防误操作 |
| `isChoose`（教学班） / `selected`（父课程） / `isConflict` / `conflictDesc` | 课程列表 | `selected`, `remark` | 🟢 **`[已真机验证]`** | 2026-12-27 实测真实字段为 `isChoose`（而非 `isChosen`），`isConflict` 与 `conflictDesc` 均存在；`parser.js` 已对齐 |
| `departmentName` / `courseNatureName` / `extInfo` / `showContents` / `hours` / `courseSection` / `limitGender` | 课程列表 | `department`, `courseNature`, `remark`, `hours` | 🟢 **`[已真机验证]`** | 2026-12-27 实测真实备注字段为 `extInfo`（体育课限选说明）与 `showContents`（通识扩容提示），无 `teachingClassRemark`；`parser.js` 已全部接入 |
| `publicinfo/dictionary.do` 校区编码 `XQ` | 校区字典 | `campusList` & 色标 | 🟢 **`[已真机验证]`** | 实测真实编码：`1=兴庆校区, 2=雁塔校区, 3=曲江校区, 4=苏州校区, 5=创新港校区, 8=海南国际学院, 9=创新港畅园, 10=二附院家属区`；`constants.js` 已同步修正 |
| `currentBatch.display*`（`displayTJKC` / `displayFANKC` / `displayFAWKC` / `displayXGXK` / `displayTYKC` / `displaySYKC`） | 轮次配置 | `state.enabledCategories` | 🟢 **`[已真机验证]`** | 实测本轮未开放分类 `display*=0` 时 `programCourse.do` 返回 `dataList: null`，`testCourse.do` 返回 `{code,logId,msg}`；已按官方开关优雅隐藏/灰显 |
| `teachingPlace` 双「节」字与重复楼名（如 `第1节-第2节 西2东-342`、`1-2节外文楼A 外文楼A-601`） | 课程列表 | `timeText`, `location`, `StandardScheduleSlot[]` | 🟢 **`[已真机验证]`** | 2026-12-27 实测校准，`parser.js` 已完整兼容并自动清洗重复楼名前缀 |
| `electiveBatchList[].typeCode`（`'01'`=预选, `'02'`=正选） | `student/{xh}.do` | `isPreselectBatch()` | 🟢 **`[已真机验证]`** | 实测第一轮预选确为 `typeCode: "01"`, `typeName: "预选"`；第三轮编码待补退选期确认 |
| 西交冬春季 / 夏秋季 1~12 节精确分钟表 | `constants.js` | `SEASONS.winter / summer` | 🟢 **`[已核对]`** | 已对照西交教务处正式冬春（10月1日–4月30日，下午 14:00 起、晚间 19:10 起）/ 夏秋（5月1日–9月30日，下午 14:30 起、晚间 19:40 起）作息表校准为每节 50 分钟、小课间 10 分钟、第 2-3 / 6-7 节大课间 20 分钟（上午 08:00–12:00，冬春下午 14:00–18:00、晚间 19:10–22:00；夏秋下午/晚间整体顺延 30 分钟） |

---

## 4. 页面 DOM 选择器与浏览器存储依赖（`adapters/xjtu/parser.js`）

本项目采用 **全 Shadow DOM 独立悬浮工作台**，**不修改、不依赖原选课页面的任何表格/按钮 DOM 选择器**（零页面 DOM 耦合！），仅读取 `xsxkapp` 前端写入的 `sessionStorage`：

| 依赖项 | 读取位置 | 状态 | 来源说明 |
|---|---|---|---|
| 页面 DOM 选择器（如 `#cvPageHeadTab`、`.cv-row` 等） | **未使用（0 依赖）** | 🟢 `[已核对]` | 工作台挂载于 `document.documentElement` 下的独立 Shadow Root `#xjtucourses-host`，不侵入原页面 DOM |
| `sessionStorage.getItem('token')` | `adapters/xjtu/parser.js` & `client.js` | 🟢 **`[已真机验证]`** | 实测存在，36 位字符串 |
| `sessionStorage.getItem('studentInfo')`（`code`, `name`, `campus`, `grade`, `electiveBatch`） | `adapters/xjtu/parser.js` | 🟢 **`[已真机验证]`** | 实测 `code`/`name`/`campus`/`grade`/`departmentName`/`electiveBatch` 均完全匹配 |
| `sessionStorage.getItem('currentBatch')`（`code`, `name`, `typeCode`, `display*`） | `adapters/xjtu/parser.js` | 🟢 **`[已真机验证]`** | 实测存在并含全部 `displayTJKC`/`displayTYKC`/`displayXGXK` 等开放标志 |
| `sessionStorage.getItem('currentCampus')`（`code`, `name`） | `adapters/xjtu/parser.js` | 🟢 **`[已真机验证]`** | 实测 `{"code":"1","name":"兴庆校区"}` |
| `sessionStorage.getItem('teachingClassType')` | `adapters/xjtu/parser.js` | 🟢 **`[已真机验证]`** | 实测初始页未写入时自动回退默认首分类 `TJKC` |
| `window.__XJTU_COURSES_MOCK__`（仅 `localhost` / `127.0.0.1` 生效） | `adapters/xjtu/constants.js` | 🔴 **`[待真机验证]`** | 仅用于本地模拟器（`scripts/mock-server.cjs`）开关，生产 `manifest.json` 的 `matches` 不包含 `localhost` |
