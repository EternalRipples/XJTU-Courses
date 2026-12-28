#!/usr/bin/env node
'use strict';
/**
 * XJTU Courses — 西安交通大学本科生选课系统 (xkfw.xjtu.edu.cn / xsxkapp) 本地模拟服务器
 *
 * 用于离线开发、自动化集成测试与浏览器交互演示：
 *   npm run mock
 *   打开 http://127.0.0.1:8765/xsxkapp/sys/xsxkapp/*default/index.do?autolaunch=1
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function createInitialDb() {
  const batches = [
    {
      code: '2026-2027-1-ROUND2',
      name: '2026-2027学年第一学期正选（第二轮）',
      canSelect: '1',
      typeCode: '02',
      beginTime: '2026-08-24 09:00',
      endTime: '2026-08-30 18:00',
    },
    {
      code: '2026-2027-1-ROUND1',
      name: '2026-2027学年第一学期预选（第一轮）',
      canSelect: '1',
      typeCode: '01',
      beginTime: '2026-08-18 09:00',
      endTime: '2026-08-22 18:00',
    },
  ];

  const campuses = [
    { code: '1', name: '兴庆校区' },
    { code: '2', name: '雁塔校区' },
    { code: '3', name: '曲江校区' },
    { code: '5', name: '创新港校区' },
    { code: '4', name: '苏州校区' },
  ];

  // Realistic XJTU courses covering TJKC / FANKC / FAWKC / XGXK / TYKC / SYKC
  const courses = [
    // TJKC 主修推荐
    {
      teachingClassID: '20261-COMP2001-01',
      courseNumber: 'COMP2001',
      courseName: '数据结构与算法',
      teacherName: '张伟',
      departmentName: '计算机科学与技术学院',
      credit: '4',
      hours: '64',
      classType: 'TJKC',
      typeName: '专业必修',
      courseNatureName: '专业核心课',
      campus: '1',
      campusName: '兴庆校区',
      teachingPlace: '1-16周 星期一 1-2节 中2-1200,1-16周 星期三 3-4节 中2-1200',
      classCapacity: 120,
      numberOfSelected: 92,
      volunteers: [70, 35, 18, 8, 4],
      remark: '含上机实验，需具备 C/C++ 基础',
    },
    {
      teachingClassID: '20261-COMP2001-02',
      courseNumber: 'COMP2001',
      courseName: '数据结构与算法',
      teacherName: '李敏',
      departmentName: '计算机科学与技术学院',
      credit: '4',
      hours: '64',
      classType: 'TJKC',
      typeName: '专业必修',
      courseNatureName: '专业核心课',
      campus: '1',
      campusName: '兴庆校区',
      teachingPlace: '1-16周 星期二 1-2节 中3-1300,1-16周 星期四 3-4节 中3-1300',
      classCapacity: 100,
      numberOfSelected: 100,
      volunteers: [130, 45, 20, 10, 5],
      remark: '热门班次，当前已满，适合测试盯盘与释放名额',
    },
    {
      teachingClassID: '20261-MATH1008-01',
      courseNumber: 'MATH1008',
      courseName: '概率论与数理统计',
      teacherName: '王芳',
      departmentName: '数学与统计学院',
      credit: '3',
      hours: '48',
      classType: 'TJKC',
      typeName: '基础必修',
      courseNatureName: '大类基础课',
      campus: '1',
      campusName: '兴庆校区',
      teachingPlace: '1-16周 星期二 3-4节 主楼C-204,1-16周 星期四 1-2节 主楼C-204',
      classCapacity: 150,
      numberOfSelected: 118,
      volunteers: [95, 40, 20, 10, 5],
      remark: '工科通用大班',
    },
    {
      teachingClassID: '20261-COMP2005-01',
      courseNumber: 'COMP2005',
      courseName: '计算机组成原理',
      teacherName: '赵强',
      departmentName: '计算机科学与技术学院',
      credit: '3.5',
      hours: '56',
      classType: 'TJKC',
      typeName: '专业必修',
      courseNatureName: '专业核心课',
      campus: '1',
      campusName: '兴庆校区',
      teachingPlace: '1-16周 星期一 1-2节 教二-1400,1-16周 星期五 1-2节 教二-1400',
      classCapacity: 90,
      numberOfSelected: 60,
      volunteers: [45, 22, 12, 5, 2],
      remark: '注意：周一1-2节与数据结构(张伟)冲突',
    },
    {
      teachingClassID: '20261-AUTO3012-01',
      courseNumber: 'AUTO3012',
      courseName: '智能机器人系统导论',
      teacherName: '周明',
      departmentName: '人工智能学院',
      credit: '2',
      hours: '32',
      classType: 'TJKC',
      typeName: '专业选修',
      courseNatureName: '前沿研讨课',
      campus: '5',
      campusName: '创新港校区',
      teachingPlace: '1-16周 星期一 3-4节 涵英楼5-3012',
      classCapacity: 60,
      numberOfSelected: 34,
      volunteers: [25, 15, 8, 4, 2],
      remark: '在创新港授课：若周一1-2节在兴庆校区将触发跨校区紧邻提醒',
    },

    // FANKC 方案内
    {
      teachingClassID: '20261-COMP2018-01',
      courseNumber: 'COMP2018',
      courseName: '操作系统原理',
      teacherName: '陈志远',
      departmentName: '计算机科学与技术学院',
      credit: '3',
      hours: '48',
      classType: 'FANKC',
      typeName: '方案内选修',
      courseNatureName: '专业选修课',
      campus: '1',
      campusName: '兴庆校区',
      teachingPlace: '1-8周(单) 星期三 5-6节 主楼D-206,1-16周 星期五 3-4节 主楼D-206',
      classCapacity: 80,
      numberOfSelected: 58,
      volunteers: [40, 28, 16, 8, 4],
      remark: '单周周三下午上课',
    },
    {
      teachingClassID: '20261-COMP2019-01',
      courseNumber: 'COMP2019',
      courseName: '数据库系统概论',
      teacherName: '孙浩',
      departmentName: '软件学院',
      credit: '3',
      hours: '48',
      classType: 'FANKC',
      typeName: '方案内选修',
      courseNatureName: '专业选修课',
      campus: '1',
      campusName: '兴庆校区',
      teachingPlace: '2-16周(双) 星期三 5-6节 主楼B-102,1-16周 星期四 5-6节 主楼B-102',
      classCapacity: 80,
      numberOfSelected: 45,
      volunteers: [30, 20, 12, 6, 3],
      remark: '双周周三5-6节，与操作系统单周不冲突',
    },

    // FAWKC 方案外
    {
      teachingClassID: '20261-ECON1002-01',
      courseNumber: 'ECON1002',
      courseName: '微观经济学原理',
      teacherName: '刘畅',
      departmentName: '经济与金融学院',
      credit: '2',
      hours: '32',
      classType: 'FAWKC',
      typeName: '跨专业选修',
      courseNatureName: '方案外选修',
      campus: '2',
      campusName: '雁塔校区',
      teachingPlace: '1-16周 星期五 5-6节 财经主楼302',
      classCapacity: 70,
      numberOfSelected: 52,
      volunteers: [35, 22, 10, 5, 2],
      remark: '雁塔校区开课',
    },

    // XGXK 校选通识（平铺 + teachingTimeList 结构）
    {
      teachingClassID: '20261-GENE1021-01',
      courseNumber: 'GENE1021',
      courseName: '西迁精神与交大校史',
      teacherName: '杨澜',
      departmentName: '马克思主义学院',
      credit: '2',
      hours: '32',
      classType: 'XGXK',
      publicCourseType: 'TSHX',
      publicCourseTypeName: '基础通识核心课',
      courseNatureName: '通识核心',
      courseSection: '历史文化与哲学思辨',
      examTypeName: '考查',
      courselanguage: '汉语（中文）',
      campus: '1',
      campusName: '兴庆校区',
      teachingTimeList: [
        { weekName: '1-16周', dayOfWeek: '4', beginSection: '9', endSection: '10', teachingPlace: '宪梓堂青年之家102' },
      ],
      classCapacity: 100,
      numberOfSelected: 76,
      volunteers: [68, 30, 15, 8, 4],
      remark: '兴庆校区晚间通识核心课，评分极高',
    },
    {
      teachingClassID: '20261-GENE2044-01',
      courseNumber: 'GENE2044',
      courseName: '古典音乐赏析',
      teacherName: '林清',
      departmentName: '人文社会科学学院',
      credit: '2',
      hours: '32',
      classType: 'XGXK',
      publicCourseType: 'TSYB',
      publicCourseTypeName: '艺术与审美通识',
      courseNatureName: '通识选修',
      courseSection: '艺术审美与人文素养',
      examTypeName: '考查',
      courselanguage: '双语教学',
      isCanAlternate: '1',
      alternateCapacity: '15',
      campus: '1',
      campusName: '兴庆校区',
      teachingTimeList: [
        { weekName: '1-16周', dayOfWeek: '2', beginSection: '9', endSection: '10', teachingPlace: '主楼A-103' },
      ],
      classCapacity: 80,
      numberOfSelected: 80,
      volunteers: [115, 60, 30, 15, 10],
      remark: '极受欢迎的艺术通识课，当前满员',
    },

    // TYKC 体育课
    {
      teachingClassID: '20261-PE1003-01',
      courseNumber: 'PE1003',
      courseName: '体育(3)',
      sportName: '羽毛球',
      teacherName: '马超',
      departmentName: '体育中心',
      credit: '1',
      hours: '32',
      classType: 'TYKC',
      typeName: '体育专项',
      courseNatureName: '体育必修',
      campus: '1',
      campusName: '兴庆校区',
      teachingPlace: '1-16周 星期三 7-8节 兴庆文体中心羽毛球馆',
      classCapacity: 32,
      numberOfSelected: 28,
      volunteers: [40, 22, 12, 5, 2],
      remark: '自备球拍',
    },
    {
      teachingClassID: '20261-PE1003-02',
      courseNumber: 'PE1003',
      courseName: '体育(3)',
      sportName: '网球',
      teacherName: '高远',
      departmentName: '体育中心',
      credit: '1',
      hours: '32',
      classType: 'TYKC',
      typeName: '体育专项',
      courseNatureName: '体育必修',
      campus: '1',
      campusName: '兴庆校区',
      teachingPlace: '1-16周 星期四 7-8节 东区网球场',
      classCapacity: 30,
      numberOfSelected: 18,
      volunteers: [15, 12, 8, 4, 2],
      remark: '户外场地',
    },

    // SYKC 实验课
    {
      teachingClassID: '20261-PHYS2009-01',
      courseNumber: 'PHYS2009',
      courseName: '大学物理实验(下)',
      teacherName: '吴迪',
      departmentName: '物理学院',
      credit: '1.5',
      hours: '36',
      classType: 'SYKC',
      typeName: '实验课程',
      courseNatureName: '实践实验',
      campus: '1',
      campusName: '兴庆校区',
      teachingPlace: '3-14周 星期二 5-7节 仲英楼B-401',
      classCapacity: 40,
      numberOfSelected: 25,
      volunteers: [20, 10, 6, 3, 1],
      remark: '需穿实验服',
    },
  ];

    // Initial selected sets per batch
  const selectedByBatch = {
    '2026-2027-1-ROUND2': new Map([
      ['20261-COMP2001-01', { chooseVolunteer: null }],
      ['20261-AUTO3012-01', { chooseVolunteer: null }],
      ['20261-MATH1008-01', { chooseVolunteer: null }],
      ['20261-ECON1002-01', { chooseVolunteer: null }],
      ['20261-GENE1021-01', { chooseVolunteer: null }],
    ]),
    '2026-2027-1-ROUND1': new Map([
      ['20261-COMP2001-01', { chooseVolunteer: 2 }],
      ['20261-COMP2001-02', { chooseVolunteer: 1 }],
      ['20261-PE1003-01', { chooseVolunteer: 2 }],
      ['20261-PE1003-02', { chooseVolunteer: 1 }],
      ['20261-GENE1021-01', { chooseVolunteer: 1 }],
    ]),
  };

  return {
    token: 'mock-xjtu-token-2026',
    student: {
      code: '2234110001',
      name: '交小仙',
      majorName: '计算机科学与技术',
      campus: '1',
      grade: '2024',
      totalCredit: '155',
      getCredit: '84',
    },
    batches,
    campuses,
    courses,
    selectedByBatch,
    pendingStatus: new Map(), // studentCode -> { code, msg }
  };
}

function formatCatalogItem(c, isSelected, chooseVolunteer, isPreselect = false) {
  const base = {
    teachingClassID: c.teachingClassID,
    courseNumber: c.courseNumber,
    courseName: c.courseName,
    teacherName: c.teacherName,
    departmentName: c.departmentName,
    credit: c.credit,
    hours: c.hours,
    campus: c.campus,
    campusName: c.campusName,
    teachingPlace: c.teachingPlace || '',
    teachingTimeList: c.teachingTimeList || undefined,
    classCapacity: String(c.classCapacity),
    numberOfSelected: isPreselect ? '0' : String(c.numberOfSelected),
    isFull: (!isPreselect && c.numberOfSelected >= c.classCapacity) ? '1' : '0',
    isChoose: isSelected ? '1' : null,
    isChosen: isSelected ? '1' : '0',
    canDelete: '1',
    chooseVolunteer: chooseVolunteer != null ? String(chooseVolunteer) : undefined,
    sportName: c.sportName || '',
    courseType: c.classType,
    courseTypeName: c.typeName || c.publicCourseTypeName || c.classType,
    publicCourseType: c.publicCourseType || '',
    publicCourseTypeName: c.publicCourseTypeName || '',
    courseNatureName: c.courseNatureName || '',
    courseSection: c.courseSection || '',
    examTypeName: c.examTypeName || '',
    examTime: c.examTime || '',
    courselanguage: c.courselanguage || '',
    teachingMethod: c.teachingMethod || '面授讲课',
    preCourseName: c.preCourseName || '',
    isCanAlternate: c.isCanAlternate || '0',
    alternateCapacity: c.alternateCapacity || null,
    extInfo: c.remark || '',
    teachingClassRemark: c.remark || '',
    numberOfFirstVolunteer: String(c.volunteers?.[0] ?? 0),
  };
  if (!isPreselect) {
    base.numberOfSecondVolunteer = String(c.volunteers?.[1] ?? 0);
    base.numberOfThirdVolunteer = String(c.volunteers?.[2] ?? 0);
    base.numberOfFourthVolunteer = String(c.volunteers?.[3] ?? 0);
    base.numberOfFifthVolunteer = String(c.volunteers?.[4] ?? 0);
  }
  return base;
}

function readBody(req) {
  return new Promise(resolve => {
    const chunks = [];
    req.on('data', ch => chunks.push(ch));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function createMockServer(opts = {}) {
  const db = createInitialDb();

  const sendJson = (res, obj, status = 200) => {
    const body = JSON.stringify(obj);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  };

  const checkAuth = (req, res) => {
    const tok = req.headers['token'] || req.headers['Token'];
    if (!tok || tok !== db.token) {
      sendJson(res, { code: '302', msg: '未查询到登录信息，请重新登录' });
      return false;
    }
    return true;
  };

  const serveStatic = (res, relPath, contentType) => {
    const abs = path.join(ROOT, relPath);
    if (!fs.existsSync(abs)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(abs));
  };

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;

    // ── Static extension assets for browser preview ──
    if (p === '/content.css') return serveStatic(res, 'content.css', 'text/css; charset=utf-8');
    if (p === '/content.js') return serveStatic(res, 'content.js', 'application/javascript; charset=utf-8');
    if (p.startsWith('/src/') && p.endsWith('.js')) {
      const safe = path.basename(p);
      return serveStatic(res, path.join('src', safe), 'application/javascript; charset=utf-8');
    }
    if (p.startsWith('/adapters/xjtu/') && p.endsWith('.js')) {
      const safe = path.basename(p);
      return serveStatic(res, path.join('adapters', 'xjtu', safe), 'application/javascript; charset=utf-8');
    }

    // ── Mock XJTU xsxkapp main page ──
    if (p === '/' || p.includes('/xsxkapp/sys/xsxkapp/') && p.endsWith('index.do')) {
      const roundParam = u.searchParams.get('round') === '1' ? db.batches[1] : db.batches[0];
      const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>西安交通大学本科生选课系统（本地模拟环境）</title>
<style>
  body { margin: 0; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; background: #eef2f7; color: #1e293b; }
  .mock-nav { background: #005bac; color: #fff; padding: 14px 24px; display: flex; justify-content: space-between; align-items: center; }
  .mock-wrap { max-width: 960px; margin: 36px auto; background: #fff; border-radius: 16px; padding: 28px; box-shadow: 0 8px 30px rgba(0,0,0,.06); }
  .mock-badge { display: inline-block; padding: 3px 10px; border-radius: 999px; background: #e8f3fd; color: #005bac; font-size: 12px; font-weight: 600; }
  .mock-btn { padding: 8px 14px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; cursor: pointer; font-size: 13px; margin-right: 8px; }
  .mock-btn:hover { background: #f8fafc; }
</style>
</head>
<body>
  <div class="mock-nav">
    <strong>西安交通大学本科生选课服务系统 · 本地模拟器 (xkfw mock)</strong>
    <span>学生：${db.student.name} (${db.student.code}) · ${db.student.majorName}</span>
  </div>
  <div class="mock-wrap">
    <span class="mock-badge">开发与测试沙箱</span>
    <h2 style="margin:12px 0 8px">XJTU Courses 模拟选课环境已就绪</h2>
    <p style="color:#475569;line-height:1.7">
      本页面模拟了 <code>xkfw.xjtu.edu.cn</code> 的全部 <code>xsxkapp</code> 后端接口（含正选/预选双轮次、兴庆/雁塔/创新港多校区、单双周课程、跨校区赶课样本、满员课程释放与异步队列确认）。
      点击右下角 <b>XJTU Courses 选课工作台</b> 即可体验完整插件功能。
    </p>
    <div style="margin-top:16px">
      <button class="mock-btn" onclick="location.href='?round=2&autolaunch=1'">进入第二轮正选（手动查余量模式）</button>
      <button class="mock-btn" onclick="location.href='?round=1&autolaunch=1'">进入第一轮预选（五志愿概率/优化模式）</button>
      <button class="mock-btn" onclick="fetch('/mock/release-seat?tcid=20261-COMP2001-02').then(r=>r.json()).then(d=>alert(d.msg))">模拟释放满员课名额 (数据结构-李敏)</button>
    </div>
  </div>
  <script>
    window.__XJTU_COURSES_MOCK__ = true;
    sessionStorage.setItem('token', ${JSON.stringify(db.token)});
    sessionStorage.setItem('studentInfo', JSON.stringify(${JSON.stringify({ ...db.student, electiveBatch: roundParam })}));
    sessionStorage.setItem('currentBatch', JSON.stringify(${JSON.stringify(roundParam)}));
    sessionStorage.setItem('currentCampus', JSON.stringify({ code: '1', name: '兴庆校区' }));
    sessionStorage.setItem('teachingClassType', 'TJKC');
  </script>
  <script src="/adapters/xjtu/native-observer.js"></script>
  <script src="/src/config.js"></script>
  <script src="/src/diagnostics.js"></script>
  <script src="/adapters/xjtu/constants.js"></script>
  <script src="/adapters/xjtu/parser.js"></script>
  <script src="/adapters/xjtu/client.js"></script>
  <script src="/adapters/xjtu/index.js"></script>
  <script src="/src/probability.js"></script>
  <script src="/src/suggest.js"></script>
  <script src="/src/state.js"></script>
  <script src="/src/export.js"></script>
  <script src="/src/render.js"></script>
  <script src="/src/ai.js"></script>
  <script src="/src/update.js"></script>
  <script src="/content.js"></script>
</body>
</html>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    // ── Helper endpoint to release a seat on a full course (for testing watchlist) ──
    if (p === '/mock/release-seat') {
      const tcid = u.searchParams.get('tcid') || '20261-COMP2001-02';
      const target = db.courses.find(c => c.teachingClassID === tcid);
      if (!target) return sendJson(res, { ok: false, msg: '未找到教学班' }, 404);
      target.numberOfSelected = Math.max(0, target.classCapacity - 2);
      return sendJson(res, { ok: true, msg: '已为「' + target.courseName + ' - ' + target.teacherName + '」释放 2 个空位！', remaining: 2 });
    }

    // ── Mock OpenAI-compatible AI endpoint for E2E testing ──
    if ((p === '/mock/ai/v1/chat/completions' || p === '/mock/ai/chat/completions') && req.method === 'POST') {
      const raw = await readBody(req);
      let payload = {};
      try { payload = JSON.parse(raw); } catch (e) {}
      const prompt = String(payload.messages?.[1]?.content || '');
      const isSchedule = prompt.includes('智能排课');
      const reply = isSchedule
        ? {
            courses: [
              { teachingClassID: '20261-COMP2001-01', chooseVolunteer: 1, reason: '主修核心课，时间规整' },
              { teachingClassID: '20261-MATH1008-01', chooseVolunteer: 1, reason: '大类必修，无时间冲突' },
              { teachingClassID: '20261-COMP2018-01', chooseVolunteer: 1, reason: '单周下午，与双周数据库互补' },
              { teachingClassID: '20261-COMP2019-01', chooseVolunteer: 1, reason: '双周下午，无冲突' },
              { teachingClassID: '20261-PE1003-01', chooseVolunteer: 1, reason: '兴庆校区羽毛球，无跨校区问题' },
            ],
            total_credits: 14,
            summary: '已生成全兴庆校区、单双周互补且零冲突的均衡课表。',
            suggestions: ['可补充一门周四晚上的基础通识核心课'],
          }
        : {
            recommendations: [
              { teachingClassID: '20261-GENE1021-01', name: '西迁精神与交大校史', reason: '兴庆校区周四晚间，通识核心课，无时间冲突且余量充足', conflict: false, conflictWith: '' },
              { teachingClassID: '20261-PE1003-02', name: '体育(3)-网球', reason: '周四7-8节兴庆东区网球场，余量充裕', conflict: false, conflictWith: '' },
            ],
            summary: '推荐两门兴庆校区、零冲突且有余量的课程。',
          };
      return sendJson(res, {
        choices: [{ message: { content: JSON.stringify(reply) } }],
      });
    }

    // ── Real XJTU xsxkapp API Simulation ──
    if (p.startsWith('/xsxkapp/sys/xsxkapp/')) {
      if (!checkAuth(req, res)) return;

      // 1. Batches
      if (/^\/xsxkapp\/sys\/xsxkapp\/student\/[^/]+\.do$/.test(p) && !p.endsWith('/xkxf.do')) {
        return sendJson(res, {
          code: '1',
          data: {
            totalCredit: db.student.totalCredit,
            getCredit: db.student.getCredit,
            electiveBatchList: db.batches,
          },
        });
      }

      // 2. Enter round
      if (p === '/xsxkapp/sys/xsxkapp/student/xkxf.do') {
        return sendJson(res, { code: '1', data: { campus: db.student.campus } });
      }

      // 3. Dictionary (Campuses)
      if (p === '/xsxkapp/sys/xsxkapp/publicinfo/dictionary.do') {
        return sendJson(res, { code: '1', data: { dictionaryList: { XQ: db.campuses } } });
      }

      // 4. Global volunteer slots
      const defaultVolunteers = [
        { grade: 1, name: '第一志愿' },
        { grade: 2, name: '第二志愿' },
        { grade: 3, name: '第三志愿' },
        { grade: 4, name: '第四志愿' },
        { grade: 5, name: '第五志愿' },
      ];
      if (p === '/xsxkapp/sys/xsxkapp/publicinfo/volunteer.do') {
        return sendJson(res, { code: '1', dataList: defaultVolunteers });
      }

      // 4b. Per-course available volunteer slots (2026-12-28 real Round 1 endpoint; XGXK shares 1-5 queue across all XGXK)
      if (p === '/xsxkapp/sys/xsxkapp/elective/course/volunteer.do') {
        let param = {};
        try { param = JSON.parse(u.searchParams.get('queryParam') || '{}').data || {}; } catch (e) {}
        const batchCode = param.electiveBatchCode || db.batches[1].code;
        const selMap = db.selectedByBatch[batchCode] || new Map();
        const isXgxk = String(param.teachingClassType || '').toUpperCase() === 'XGXK';
        const usedRanks = new Set();
        for (const [tcid, meta] of selMap.entries()) {
          const item = db.courses.find(x => x.teachingClassID === tcid);
          if (!item || !meta?.chooseVolunteer) continue;
          if (isXgxk) {
            if (item.classType === 'XGXK') usedRanks.add(String(meta.chooseVolunteer));
          } else if (param.courseNumber && item.courseNumber === param.courseNumber) {
            usedRanks.add(String(meta.chooseVolunteer));
          }
        }
        return sendJson(res, {
          code: '1',
          msg: '查询学生选课时，选择课程可选的志愿等级成功',
          dataList: defaultVolunteers.map(v => ({
            grade: v.grade,
            name: v.name,
            isUse: usedRanks.has(String(v.grade)) ? '1' : null,
            wid: null,
          })),
        });
      }

      // 5. Selected courses (real Round 1 behavior: courseResult.do omits XGXK, which carries isChoose/chooseVolunteer in publicCourse.do)
      if (p === '/xsxkapp/sys/xsxkapp/elective/courseResult.do') {
        const batchCode = u.searchParams.get('electiveBatchCode') || db.batches[0].code;
        const isPre = batchCode.includes('ROUND1');
        const selMap = db.selectedByBatch[batchCode] || new Map();
        const dataList = [];
        for (const [tcid, meta] of selMap.entries()) {
          const c = db.courses.find(x => x.teachingClassID === tcid);
          if (!c) continue;
          if (isPre && c.classType === 'XGXK') continue;
          dataList.push(formatCatalogItem(c, true, meta.chooseVolunteer, isPre));
        }
        return sendJson(res, { code: '1', dataList });
      }

      // 6. Course catalogs (TJKC / FANKC / FAWKC / TYKC / XGXK / SYKC)
      if (
        p === '/xsxkapp/sys/xsxkapp/elective/recommendedCourse.do' ||
        p === '/xsxkapp/sys/xsxkapp/elective/programCourse.do' ||
        p === '/xsxkapp/sys/xsxkapp/elective/publicCourse.do' ||
        p === '/xsxkapp/sys/xsxkapp/elective/testCourse.do'
      ) {
        const bodyStr = await readBody(req);
        const form = new URLSearchParams(bodyStr);
        let qs = {};
        try { qs = JSON.parse(form.get('querySetting') || '{}'); } catch (e) {}
        const d = qs.data || {};
        const cat = String(d.teachingClassType || 'TJKC').toUpperCase();
        const batchCode = d.electiveBatchCode || db.batches[0].code;
        const isPre = batchCode.includes('ROUND1');
        const selMap = db.selectedByBatch[batchCode] || new Map();
        const kw = String(d.queryContent || '').trim().toLowerCase();

        const matched = db.courses.filter(c => {
          if (c.classType !== cat) return false;
          if (kw && !c.courseName.toLowerCase().includes(kw) && !c.teacherName.toLowerCase().includes(kw) && !c.courseNumber.toLowerCase().includes(kw)) return false;
          return true;
        });

        // XGXK is flat; others group by courseNumber into tcList
        let dataList;
        if (cat === 'XGXK') {
          dataList = matched.map(c => formatCatalogItem(c, selMap.has(c.teachingClassID), selMap.get(c.teachingClassID)?.chooseVolunteer, isPre));
        } else {
          const grouped = new Map();
          for (const c of matched) {
            if (!grouped.has(c.courseNumber)) {
              grouped.set(c.courseNumber, {
                courseNumber: c.courseNumber,
                courseName: c.courseName,
                departmentName: c.departmentName,
                credit: c.credit,
                hours: c.hours,
                typeName: c.typeName,
                courseNatureName: c.courseNatureName,
                tcList: [],
              });
            }
            grouped.get(c.courseNumber).tcList.push(formatCatalogItem(c, selMap.has(c.teachingClassID), selMap.get(c.teachingClassID)?.chooseVolunteer, isPre));
          }
          dataList = Array.from(grouped.values());
        }

        return sendJson(res, { code: '1', totalCount: dataList.length, dataList });
      }

      // 7. Live capacity check
      if (p === '/xsxkapp/sys/xsxkapp/elective/teachingclass/capacity.do') {
        const tcid = u.searchParams.get('teachingClassId');
        const c = db.courses.find(x => x.teachingClassID === tcid);
        if (!c) return sendJson(res, { code: '0', msg: '未找到教学班' });
        return sendJson(res, {
          code: '1',
          data: {
            classCapacity: String(c.classCapacity),
            numberOfSelected: String(c.numberOfSelected),
            numberOfFirstVolunteer: String(c.volunteers?.[0] ?? 0),
            numberOfSecondVolunteer: String(c.volunteers?.[1] ?? 0),
            numberOfThirdVolunteer: String(c.volunteers?.[2] ?? 0),
            numberOfFourthVolunteer: String(c.volunteers?.[3] ?? 0),
            numberOfFifthVolunteer: String(c.volunteers?.[4] ?? 0),
          },
        });
      }

      // 8. Submit selection / volunteer
      if (p === '/xsxkapp/sys/xsxkapp/elective/volunteer.do') {
        const bodyStr = await readBody(req);
        const form = new URLSearchParams(bodyStr);
        let param = {};
        try { param = JSON.parse(form.get('addParam') || '{}').data || {}; } catch (e) {}
        const tcid = param.teachingClassId;
        const batchCode = param.electiveBatchCode || db.batches[0].code;
        const sc = param.studentCode || db.student.code;
        const isPre = batchCode.includes('ROUND1');
        const c = db.courses.find(x => x.teachingClassID === tcid);
        if (!c) return sendJson(res, { code: '-1', msg: '教学班不存在' });

        if (!db.selectedByBatch[batchCode]) db.selectedByBatch[batchCode] = new Map();
        const selMap = db.selectedByBatch[batchCode];

        if (selMap.has(tcid)) {
          db.pendingStatus.set(sc, { code: '-1', msg: '该教学班已在您的已选课表中' });
          return sendJson(res, { code: '1', msg: '请求已进入队列' });
        }
        if (!isPre && c.numberOfSelected >= c.classCapacity) {
          db.pendingStatus.set(sc, { code: '-1', msg: '课容量已满，无法选课' });
          return sendJson(res, { code: '1', msg: '请求已进入队列' });
        }

        const vol = isPre ? (parseInt(param.chooseVolunteer, 10) || 1) : null;
        selMap.set(tcid, { chooseVolunteer: vol });
        c.numberOfSelected += 1;
        if (isPre && vol >= 1 && vol <= 5 && Array.isArray(c.volunteers)) {
          c.volunteers[vol - 1] = (c.volunteers[vol - 1] || 0) + 1;
        }
        db.pendingStatus.set(sc, { code: '1', msg: null });
        return sendJson(res, { code: '1', msg: isPre ? '添加选课志愿成功' : '选课成功' });
      }

      // 9. Poll async selection status
      if (p === '/xsxkapp/sys/xsxkapp/elective/studentstatus.do') {
        const bodyStr = await readBody(req);
        const form = new URLSearchParams(bodyStr);
        const sc = form.get('studentCode') || db.student.code;
        const st = db.pendingStatus.get(sc) || { code: '1', msg: null };
        db.pendingStatus.delete(sc);
        return sendJson(res, st);
      }

      // 10. Drop course
      if (p === '/xsxkapp/sys/xsxkapp/elective/deleteVolunteer.do') {
        let param = {};
        try { param = JSON.parse(u.searchParams.get('deleteParam') || '{}').data || {}; } catch (e) {}
        const tcid = param.teachingClassId;
        const batchCode = param.electiveBatchCode || db.batches[0].code;
        const sc = param.studentCode || db.student.code;
        const selMap = db.selectedByBatch[batchCode];
        if (!selMap || !selMap.has(tcid)) {
          return sendJson(res, { code: '-1', msg: '该教学班不在已选列表中' });
        }
        const prev = selMap.get(tcid);
        selMap.delete(tcid);
        const c = db.courses.find(x => x.teachingClassID === tcid);
        if (c) {
          c.numberOfSelected = Math.max(0, c.numberOfSelected - 1);
          if (prev?.chooseVolunteer >= 1 && prev.chooseVolunteer <= 5 && Array.isArray(c.volunteers)) {
            c.volunteers[prev.chooseVolunteer - 1] = Math.max(0, (c.volunteers[prev.chooseVolunteer - 1] || 0) - 1);
          }
        }
        db.pendingStatus.set(sc, { code: '1', msg: null });
        return sendJson(res, { code: '1', msg: '删除选课志愿成功' });
      }
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found: ' + p);
  });

  return { server, db };
}

if (require.main === module) {
  const port = parseInt(process.env.PORT || '8765', 10);
  const { server } = createMockServer();
  server.listen(port, '127.0.0.1', () => {
    console.log('[XJTU Courses Mock] XJTU xsxkapp simulator running on:');
    console.log(`  http://127.0.0.1:${port}/xsxkapp/sys/xsxkapp/*default/index.do?autolaunch=1`);
    console.log(`  Pre-selection round: http://127.0.0.1:${port}/xsxkapp/sys/xsxkapp/*default/index.do?round=1&autolaunch=1`);
  });
}

module.exports = { createMockServer };
