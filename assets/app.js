/* ============================================================
   教育学 · 错题复习站  —  app.js
   Single-page, offline, localStorage-backed.
   ============================================================ */
(function () {
  "use strict";

  var DATA = window.JYX_DATA;
  if (!DATA) {
    document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif">数据文件未加载：请确认 data/site-data.js 存在。</div>';
    return;
  }

  /* ---------- 导入内容（上传批改写入本地，跟随浏览器保存） ---------- */
  var EXTRAS_KEY = "jyx_extras_v1";
  var EXTRAS = { chapters: [], questions: [], topics: [] };
  function loadExtras() {
    try {
      var raw = JSON.parse(localStorage.getItem(EXTRAS_KEY) || "null");
      if (!raw) return;
      ["chapters", "questions", "topics"].forEach(function (k) {
        if (Array.isArray(raw[k])) EXTRAS[k] = raw[k];
      });
      /* 清掉历史乱码/空壳数据：之前导入失败写进去的乱码知识点会让章节显示成“空白”。 */
      var garbled = function (s) {
        s = String(s || "");
        return /\uFFFD|뿯|�/.test(s) || /"id"\s*:|\{.*\}|tags|qids/.test(s);
      };
      var before = EXTRAS.topics.length + EXTRAS.chapters.length + EXTRAS.questions.length;
      EXTRAS.topics = EXTRAS.topics.filter(function (t) { return t && t.sec && !garbled(t.title); });
      EXTRAS.questions = EXTRAS.questions.filter(function (q) { return q && q.id && q.sec && !garbled(q.stem); });
      EXTRAS.chapters = EXTRAS.chapters.filter(function (c) {
        return c && c.id && Array.isArray(c.sections) && c.sections.some(function (s) {
          return EXTRAS.questions.some(function (q) { return q.sec === s.id; });
        });
      });
      var after = EXTRAS.topics.length + EXTRAS.chapters.length + EXTRAS.questions.length;
      mergeExtrasToData();
      if (after !== before) saveExtras();
    } catch (e) { }
  }
  function mergeExtrasToData() {
    EXTRAS.chapters.forEach(function (c) { if (!DATA.chapters.some(function (x) { return x.id === c.id; })) DATA.chapters.push(c); });
    EXTRAS.questions.forEach(function (q) { if (!DATA.questions.some(function (x) { return x.id === q.id; })) DATA.questions.push(q); });
    EXTRAS.topics.forEach(function (t) { if (!DATA.topics.some(function (x) { return x.id === t.id; })) DATA.topics.push(t); });
  }
  function saveExtras() {
    try { localStorage.setItem(EXTRAS_KEY, JSON.stringify(EXTRAS)); return true; }
    catch (e) { return false; }
  }
  loadExtras();

  /* ---------------- modules + data indexes ---------------- */
  var MODULES = (DATA.modules || [{ id: "edu", name: "教育学", short: "教育学", theme: "teal", enabled: true }]).slice();
  var MODMAP = {};
  MODULES.forEach(function (m) { MODMAP[m.id] = m; });

  var QUESTIONS = [], QMAP = {}, TOPICS = [], TOPICMAP = {}, VARIANTS = [], PMAP = {};
  var CHAPTERS = [], CHMAP = {}, SECTIONS = [], SECMAP = {}, SECMOD = {};
  var TOTAL = 0, WRONG_TOTAL = 0, FORMAT_TOTAL = 0;

  function buildIndexes(modId) {
    var mod = MODMAP[modId] || MODULES[0];
    /* 兼容旧数据：选项必须是字符串，对象形式统一成 "A. 选项文字"，避免显示 [object Object]。 */
    DATA.questions.forEach(function (q) {
      if (Array.isArray(q.options)) q.options = q.options.map(function (o) {
        if (o && typeof o === "object") return (o.k ? o.k + ". " : "") + (o.v || "");
        return String(o == null ? "" : o);
      });
    });
    /* 教材目录里目前没有题目的章（例如心理学第六章、法学第六章）先不显示，
       等上传批改把题归进去后会自动出现；同名章（如“第六章 课程”重复两份）只保留有内容的那份。 */
    var pool = DATA.chapters.filter(function (ch) { return (ch.module || "edu") === mod.id; });
    var qCount = {}, tCount = {};
    DATA.questions.forEach(function (q) { qCount[q.sec] = (qCount[q.sec] || 0) + 1; });
    DATA.topics.forEach(function (t) { tCount[t.sec] = (tCount[t.sec] || 0) + 1; });
    function weight(ch) {
      var n = 0;
      (ch.sections || []).forEach(function (s) { n += (qCount[s.id] || 0) + (tCount[s.id] || 0); });
      return n;
    }
    var byKey = {};
    pool.forEach(function (ch) {
      var key = String(ch.title || "").replace(/\s+/g, "") + "|" + (ch.module || "edu");
      var cur = byKey[key];
      if (!cur || weight(ch) > weight(cur)) byKey[key] = ch;
    });
    var keep = {};
    Object.keys(byKey).forEach(function (k) { keep[byKey[k].id] = true; });
    CHAPTERS = pool.filter(function (ch) { return keep[ch.id] && weight(ch) > 0; });
    CHMAP = {};
    SECTIONS = [];
    SECMAP = {};
    SECMOD = {};
    CHAPTERS.forEach(function (ch) {
      CHMAP[ch.id] = ch;
      ch.sections.forEach(function (s) {
        s.chapterTitle = ch.title;
        s.chapterId = ch.id;
        s.module = mod.id;
        SECTIONS.push(s);
        SECMAP[s.id] = s;
        SECMOD[s.id] = mod.id;
      });
    });
    var secIds = {};
    SECTIONS.forEach(function (s) { secIds[s.id] = true; });
    QUESTIONS = DATA.questions.filter(function (q) { return secIds[q.sec]; }).sort(function (a, b) {
      if (a.sec !== b.sec) return a.sec < b.sec ? -1 : 1;
      return a.no - b.no;
    });
    QMAP = {};
    QUESTIONS.forEach(function (q) { QMAP[q.id] = q; });
    TOPICS = DATA.topics.filter(function (t) { return secIds[t.sec]; });
    TOPICMAP = {};
    TOPICS.forEach(function (t) { TOPICMAP[t.id] = t; });
    VARIANTS = (DATA.targeted || []).filter(function (q) { return secIds[q.sec]; });
    PMAP = {};
    QUESTIONS.concat(VARIANTS).forEach(function (q) { PMAP[q.id] = q; });
    TOTAL = QUESTIONS.length;
    WRONG_TOTAL = QUESTIONS.filter(function (q) { return q.status === "wrong"; }).length;
    FORMAT_TOTAL = QUESTIONS.filter(function (q) { return q.status === "format"; }).length;
  }

  var STORE_KEY = "jyx_wrongbook_v1";
  var INTERVALS = [0, 1, 2, 4, 7, 15, 30, 60, 90];
  var STATUS_META = {
    "new": { label: "未复习", cls: "new" },
    "weak": { label: "薄弱", cls: "weak" },
    "reviewing": { label: "巩固中", cls: "reviewing" },
    "mastered": { label: "已掌握", cls: "mastered" }
  };

  /* ---------------- icons ---------------- */
  var ICON = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 16v-5"/><path d="M12 16V7"/><path d="M17 16v-3"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1L12 2Z"/></svg>',
    starFill: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1L12 2Z"/></svg>',
    help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.2-3 4"/><path d="M12 17h.01"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M8 5v14l11-7Z"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m11 18-6-6 6-6"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    paper: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/></svg>',
    target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    volume: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6Z"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M4 21h16"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 5 5L20 6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>'
  };

  /* ---------------- utilities ---------------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function nl2br(s) { return esc(s).replace(/\n/g, "<br>"); }
  function pad(n) { return n < 10 ? "0" + n : String(n); }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function addDays(dateStr, n) {
    var p = dateStr.split("-").map(Number);
    var d = new Date(p[0], p[1] - 1, p[2], 12, 0, 0);
    d.setDate(d.getDate() + n);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function fmtDate(dateStr) {
    if (!dateStr) return "—";
    var p = dateStr.split("-").map(Number);
    return p[1] + "月" + p[2] + "日";
  }
  function shortDate(dateStr) {
    var p = dateStr.split("-").map(Number);
    return (p[1]) + "/" + p[2];
  }
  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }
  function toast(msg) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove("show"); }, 2300);
  }
  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  /* ---------------- storage ---------------- */
  function freshStore() {
    return { version: 1, progress: {}, activity: {}, sessions: [], papers: [], paperDraft: null, lastPaper: null, settings: { dailyGoal: 20 } };
  }
  var storageOK = true;
  function loadStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return freshStore();
      var p = JSON.parse(raw);
      var s = freshStore();
      if (p && typeof p === "object") {
        s.progress = p.progress && typeof p.progress === "object" ? p.progress : {};
        s.activity = p.activity && typeof p.activity === "object" ? p.activity : {};
        s.sessions = Array.isArray(p.sessions) ? p.sessions : [];
        s.papers = Array.isArray(p.papers) ? p.papers : [];
        s.paperDraft = p.paperDraft && typeof p.paperDraft === "object" ? p.paperDraft : null;
        s.lastPaper = p.lastPaper && typeof p.lastPaper === "object" ? p.lastPaper : null;
        s.settings = Object.assign(s.settings, p.settings || {});
      }
      return s;
    } catch (e) {
      storageOK = false;
      return freshStore();
    }
  }
  var store = loadStore();
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch (e) {
      storageOK = false;
    }
  }
  function ensure(qid) {
    if (!store.progress[qid]) {
      store.progress[qid] = {
        level: 0, due: todayStr(), last: null, reviews: 0,
        correct: 0, wrong: 0, note: "", starred: false, history: []
      };
    }
    var p = store.progress[qid];
    if (!Array.isArray(p.history)) p.history = [];
    if (typeof p.level !== "number") p.level = 0;
    if (typeof p.reviews !== "number") p.reviews = 0;
    return p;
  }
  function statusOf(qid) {
    var p = store.progress[qid];
    if (!p || !p.reviews) return "new";
    if (p.level >= 5) return "mastered";
    if (p.level >= 3) return "reviewing";
    return "weak";
  }
  function isDue(qid) {
    var p = store.progress[qid];
    return !p || !p.due || p.due <= todayStr();
  }
  function statusCounts(ids) {
    var c = { "new": 0, "weak": 0, "reviewing": 0, "mastered": 0 };
    (ids || QUESTIONS.map(function (q) { return q.id; })).forEach(function (id) { c[statusOf(id)]++; });
    return c;
  }
  function masteryPct(ids) {
    var list = ids || QUESTIONS.map(function (q) { return q.id; });
    if (!list.length) return 0;
    var m = 0;
    list.forEach(function (id) { if (statusOf(id) === "mastered") m++; });
    return Math.round(m / list.length * 100);
  }

  /* ---------------- ui state ---------------- */
  var ui = {
    sidebarOpen: false,
    module: (store.settings && store.settings.module) || (DATA.meta && DATA.meta.defaultModule) || MODULES.filter(function (m) { return m.enabled; }).map(function (m) { return m.id; })[0] || MODULES[0].id,
    sectionTab: {},
    sectionFilters: {},
    topicFilter: "all",
    searchQuery: "",
    reviewSetup: { scope: "due", count: 10, order: "smart" },
    session: null,
    paperSetup: { scope: "weak", type: "all", count: 20, minutes: 30 },
    paper: null,
    paperSheetOpen: true,
    _reviewParamKey: "",
    _paperParamKey: ""
  };

  /* ---------------- module switch ---------------- */
  function activeModule() { return MODMAP[ui.module] || MODULES[0]; }
  function setModule(id) {
    if (!MODMAP[id]) return;
    ui.module = id;
    store.settings.module = id;
    save();
    buildIndexes(id);
    var body = document.body;
    if (body) body.setAttribute("data-module", id);
  }
  function syncModuleFromRoute(parts) {
    var target = null;
    if (parts[0] === "section" && SECMOD[parts[1]]) target = SECMOD[parts[1]];
    else if (parts[0] === "chapter" && DATA.chapters.some(function (ch) { return ch.id === parts[1]; })) {
      var ch = DATA.chapters.filter(function (c) { return c.id === parts[1]; })[0];
      target = ch.module || "edu";
    } else if (parts[0] === "topic" && DATA.topics.some(function (t) { return t.id === parts[1]; })) {
      var t = DATA.topics.filter(function (x) { return x.id === parts[1]; })[0];
      target = SECMOD[t.sec] || (DATA.chapters.filter(function (c) { return c.sections.some(function (x) { return x.id === t.sec; }); })[0] || {}).module;
    } else if (parts[0] === "module" && MODMAP[parts[1]]) target = parts[1];
    if (target && target !== ui.module && MODMAP[target]) setModule(target);
  }

  /* ---------------- route ---------------- */
  var lastRouteKey = "";
  function routeInfo() {
    var raw = location.hash.replace(/^#\/?/, "");
    var qi = raw.indexOf("?");
    var pathPart = qi >= 0 ? raw.slice(0, qi) : raw;
    var queryPart = qi >= 0 ? raw.slice(qi + 1) : "";
    var parts = pathPart.split("/").filter(Boolean);
    var params = new URLSearchParams(queryPart);
    return { parts: parts, params: params, key: raw };
  }

  function render() {
    var route = routeInfo();
    var parts = route.parts;
    syncModuleFromRoute(parts);
    var view = "", nav = "dashboard", crumb = "总览";

    if (parts.length === 0) {
      view = renderDashboard(); nav = "dashboard"; crumb = "总览";
    } else if (parts[0] === "sections") {
      view = renderSections(); nav = "sections"; crumb = "分章错题";
    } else if (parts[0] === "chapter") {
      view = renderChapter(parts[1]); nav = "sections";
      var ch = CHMAP[parts[1]];
      crumb = ch ? ("分章错题 / " + ch.title) : "分章错题";
    } else if (parts[0] === "section") {
      view = renderSection(parts[1], route.params); nav = "sections";
      var s = SECMAP[parts[1]];
      crumb = s ? (s.chapter + " / " + s.no) : "分章错题";
    } else if (parts[0] === "papers") {
      view = renderPapers(route.params); nav = "papers"; crumb = "刷卷子";
    } else if (parts[0] === "paper" && parts[1] === "session") {
      view = renderPaperSession(); nav = "papers"; crumb = ui.paper && ui.paper.submitted ? "刷卷子 / 结果" : "刷卷子 / 答题";
    } else if (parts[0] === "topics") {
      view = renderTopics(); nav = "topics"; crumb = "知识专题";
    } else if (parts[0] === "topic") {
      view = renderTopic(parts[1]); nav = "topics";
      var t = TOPICMAP[parts[1]];
      crumb = t ? ("知识专题 / " + t.title) : "知识专题";
    } else if (parts[0] === "question") {
      view = renderQuestion(parts[1]); nav = "sections";
      var q = QMAP[parts[1]];
      crumb = q ? (SECMAP[q.sec].no + " / Q" + pad(q.no)) : "错题详情";
    } else if (parts[0] === "review") {
      if (parts[1] === "session") { view = renderSession(); nav = "dashboard"; crumb = "复习台 / 进行中"; }
      else { view = renderReviewSetup(route.params); nav = "dashboard"; crumb = "复习台"; }
    } else if (parts[0] === "stats") {
      view = renderStats(); nav = "stats"; crumb = "学习数据";
    } else if (parts[0] === "bookmarks") {
      view = renderBookmarks(); nav = "bookmarks"; crumb = "收藏夹";
    } else if (parts[0] === "help") {
      view = renderHelp(); nav = "help"; crumb = "使用说明";
    } else if (parts[0] === "search") {
      ui.searchQuery = route.params.get("q") || "";
      view = renderSearchPage(route.params); nav = "dashboard"; crumb = "搜索";
    } else if (parts[0] === "module") {
      view = renderModuleHome(parts[1]); nav = "dashboard"; crumb = (MODMAP[parts[1]] ? MODMAP[parts[1]].name : "模块");
    } else if (parts[0] === "selftest") {
      view = (window.JYSelftest ? window.JYSelftest.render() : '<div class="empty"><h3>自测模块未加载</h3></div>');
      nav = "selftest"; crumb = "自测背诵";
    } else if (parts[0] === "audio") {
      view = (window.JYAudio ? window.JYAudio.render() : '<div class="empty"><h3>音频模块未加载</h3></div>');
      nav = "audio"; crumb = "带背音频";
    } else if (parts[0] === "import") {
      view = (window.JYImport ? window.JYImport.render : function () { return '<div class="empty"><h3>导入模块未加载</h3></div>'; })();
      nav = "imports"; crumb = "上传批改";
    } else if (parts[0] === "print") {
      view = renderPrint(parts[1]); nav = "sections"; crumb = "打印 / 错题清单";
    } else {
      view = '<div class="empty"><div class="icon">🧭</div><h3>页面不存在</h3><p>回到首页继续复习吧。</p><p style="margin-top:12px"><a class="btn btn-primary" href="#/">回首页</a></p></div>';
    }

    var isSearch = parts[0] === "search";
    if (!isSearch && route.key !== lastRouteKey) ui.searchQuery = "";
    var app = document.getElementById("app");
    app.innerHTML = shell(view, nav, crumb);
    if (route.key !== lastRouteKey) {
      lastRouteKey = route.key;
      window.scrollTo(0, 0);
    }
    if (isSearch) hideSearch(); else updateSearchDropdown();
    if (parts[0] === "selftest" && window.JYSelftest) { try { window.JYSelftest.mount(); } catch (e) { console.error(e); } }
    if (parts[0] === "audio" && window.JYAudio) { try { window.JYAudio.mount(); } catch (e) { console.error(e); } }
    if (parts[0] === "import" && window.JYImport) { try { window.JYImport.mount(); } catch (e) { console.error(e); } }
  }

  function shell(view, nav, crumb) {
    var mastered = QUESTIONS.filter(function (q) { return statusOf(q.id) === "mastered"; }).length;
    var pct = TOTAL ? Math.round(mastered / TOTAL * 100) : 0;
    var navHtml = [
      { id: "dashboard", href: "#/", label: "今日复习", icon: "home" },
      { id: "sections", href: "#/sections", label: "分章错题", icon: "book" },
      { id: "selftest", href: "#/selftest", label: "自测背诵", icon: "target" },
      { id: "bank", href: "bank.html", label: "全题库", icon: "target" },
      { id: "mindmap", href: "mindmap.html", label: "思维导图", icon: "layers" },
      { id: "audio", href: "#/audio", label: "带背音频", icon: "volume" },
      { id: "imports", href: "#/import", label: "上传批改", icon: "upload" },
      { id: "papers", href: "#/papers", label: "刷卷子", icon: "paper" },
      { id: "topics", href: "#/topics", label: "知识专题", icon: "layers" },
      { id: "stats", href: "#/stats", label: "学习数据", icon: "chart" },
      { id: "bookmarks", href: "#/bookmarks", label: "收藏夹", icon: "star" },
      { id: "help", href: "#/help", label: "使用说明", icon: "help" }
    ].map(function (n) {
      return '<a href="' + n.href + '" class="' + (nav === n.id ? "active" : "") + '"><span class="nav-ico">' + ICON[n.icon] + '</span>' + n.label + '</a>';
    }).join("");

    var mod = activeModule();
    var modHtml = MODULES.map(function (m) {
      var on = m.id === ui.module;
      var href = m.enabled ? "#/module/" + m.id : "#/module/" + m.id;
      return '<a class="mod-chip ' + (on ? "on" : "") + (m.enabled ? "" : " off") + '" href="' + href + '">' +
        '<i></i><b>' + esc(m.short) + '</b>' + (m.enabled ? '' : '<em>待补</em>') + '</a>';
    }).join("");

    return '<div class="app-shell">' +
      '<aside class="sidebar ' + (ui.sidebarOpen ? "open" : "") + '" id="sidebar">' +
        '<div class="brand"><div class="brand-mark">⚡</div><div><b>错题诊所</b><span>' + esc(mod.name) + ' · 错题复习站</span></div></div>' +
        '<div class="mod-switch">' + modHtml + '</div>' +
        '<nav class="side-nav">' + navHtml + '</nav>' +
        '<div class="side-label">错题进度</div>' +
        '<div class="side-card">' +
          '<div class="ring" style="--p:' + pct + '"><span>' + (TOTAL ? pct + '%' : '—') + '</span></div>' +
          '<b>已掌握 ' + mastered + ' / ' + TOTAL + '</b>' +
          '<small>每道错题按“不会 / 模糊 / 会 / 很熟”自评，系统会自动安排下次复习。</small>' +
          '<a href="#/review">开始今日复习 ' + ICON.arrow + '</a>' +
        '</div>' +
        '<div class="side-foot">小冲 ⚡ · v' + esc(DATA.meta.version) + ' · ' + esc(DATA.meta.updated) + '</div>' +
      '</aside>' +
      '<div class="sidebar-backdrop ' + (ui.sidebarOpen ? "show" : "") + '" data-action="close-sidebar"></div>' +
      '<div class="main">' +
        '<header class="topbar">' +
          '<button class="menu-btn" data-action="toggle-sidebar" aria-label="打开菜单">' + ICON.menu + '</button>' +
          '<div class="crumb">' + crumb + '</div>' +
          '<div class="topbar-spacer"></div>' +
          '<div class="search-wrap">' +
            '<span class="search-ico">' + ICON.search + '</span>' +
            '<input id="globalSearch" type="search" placeholder="搜索题目、知识点、人物…" value="' + esc(ui.searchQuery) + '" autocomplete="off">' +
            '<div class="search-results" id="searchResults"></div>' +
          '</div>' +
          '<a class="btn btn-primary" href="#/review">' + ICON.play + '<span>开始复习</span></a>' +
        '</header>' +
        '<main class="content">' + view + '</main>' +
        '<footer class="site-footer">' + esc(mod.name) + ' · 错题复习站 · <b>小冲 ⚡</b> 整理 · 数据更新 ' + esc(DATA.meta.updated) + '</footer>' +
      '</div>' +
    '</div>';
  }

  /* ---------------- dashboard ---------------- */
  function dueQuestions() {
    return QUESTIONS.filter(function (q) { return isDue(q.id); });
  }
  function kpStats() {
    var map = {};
    QUESTIONS.forEach(function (q) {
      if (!map[q.kp]) map[q.kp] = { kp: q.kp, qids: [], secs: {}, topicIds: {} };
      map[q.kp].qids.push(q.id);
      map[q.kp].secs[q.sec] = true;
      q.topicIds.forEach(function (tid) { map[q.kp].topicIds[tid] = true; });
    });
    return Object.keys(map).map(function (k) {
      var x = map[k];
      var levels = x.qids.map(function (id) { return (store.progress[id] && store.progress[id].level) || 0; });
      var avg = levels.reduce(function (a, b) { return a + b; }, 0) / levels.length;
      var mastered = x.qids.filter(function (id) { return statusOf(id) === "mastered"; }).length;
      var weak = x.qids.filter(function (id) { return statusOf(id) === "new" || statusOf(id) === "weak"; }).length;
      return {
        kp: x.kp, qids: x.qids, secs: Object.keys(x.secs), topicIds: Object.keys(x.topicIds),
        count: x.qids.length, avg: avg, mastered: mastered, weak: weak,
        score: x.qids.length * 10 + (5 - avg) * 4 + weak * 3
      };
    }).sort(function (a, b) { return b.score - a.score; });
  }
  function renderComingSoon(m) {
    var cards = [
      { t: "章节错题", d: "按章、按节归档，错题与知识专题一一对应。" },
      { t: "知识专题", d: "易混概念对照、口诀、陷阱、考场策略。" },
      { t: "智能组卷", d: "按薄弱点加权抽题，计时作答，自动出分。" },
      { t: "间隔重复", d: "按掌握度自动排期，到期提醒复习。" }
    ].map(function (x) {
      return '<div class="soon-card"><b>' + x.t + '</b><p>' + x.d + '</p></div>';
    }).join("");
    return '<section class="soon-hero">' +
      '<div class="soon-badge">预留模块 · 待录入</div>' +
      '<h1>' + esc(m.name) + '</h1>' +
      '<p>这个模块的位置已经留好。你把教育法学的刷题 PDF 放进来，我就按同样的流程批改、拆知识点、录入错题，界面和数据都会自动接上，不需要再改结构。</p>' +
      '<div class="hero-actions">' +
        '<a class="btn btn-primary btn-lg" href="#/module/psy">先看教育心理学 →</a>' +
        '<a class="btn btn-ghost btn-lg" href="#/module/edu">回到教育学</a>' +
      '</div>' +
    '</section>' +
    '<div class="soon-grid">' + cards + '</div>' +
    '<div class="card soon-note"><h2>录入时会自动生成</h2>' +
      '<div class="guide-grid">' +
        '<div><b>逐题解析</b><p class="muted small">题干、选项、你的答案、正确答案、错因、口诀，一条不落。</p></div>' +
        '<div><b>薄弱点分析</b><p class="muted small">按题型、按知识模块统计正确率，找出真正的失分口。</p></div>' +
        '<div><b>自测表 + 组卷</b><p class="muted small">知识点自评、错题重练、A/B 卷直到过关。</p></div>' +
      '</div>' +
    '</div>';
  }
  function renderModuleHome(id) {
    var m = MODMAP[id];
    if (!m) return '<div class="empty"><div class="icon">🧭</div><h3>模块不存在</h3><p><a class="btn btn-primary" href="#/">回首页</a></p></div>';
    if (!m.enabled || !CHAPTERS.length) return renderComingSoon(m);
    return renderDashboard();
  }

  function renderDashboard() {
    var due = dueQuestions();
    var counts = statusCounts();
    var mastered = counts.mastered;
    var today = todayStr();
    var todayDone = store.activity[today] || 0;
    var goal = store.settings.dailyGoal || 20;
    var goalPct = Math.min(100, Math.round(todayDone / goal * 100));
    var kps = kpStats().slice(0, 5);
    var topics = TOPICS.slice(0, 3);

    var chapterCards = CHAPTERS.map(function (ch) {
      var cst = chapterStats(ch);
      return '<a class="chapter-card" href="#/chapter/' + ch.id + '">' +
        '<div class="chapter-top"><h3>' + esc(ch.title) + '</h3><span class="sec-no">' + cst.wrong + ' 错题</span></div>' +
        '<p>' + ch.sections.map(function (sec) { return esc(sec.no) + ' ' + esc(sec.short); }).join(' · ') + '</p>' +
        '<div class="chapter-stats"><span>正确率 <b>' + cst.rate + '%</b></span><span>已掌握 <b>' + cst.mastered + '/' + cst.totalQ + '</b></span><span>待复习 <b>' + cst.due + '</b></span></div>' +
        '<div class="progress-track"><span style="width:' + cst.pct + '%"></span></div>' +
        '<div class="progress-meta"><span>掌握度 ' + cst.pct + '%</span><span>进入本章 →</span></div>' +
      '</a>';
    }).join("");

    var weakHtml = kps.map(function (x, i) {
      var t = x.topicIds.length ? TOPICMAP[x.topicIds[0]] : null;
      var href = t ? "#/topic/" + t.id : "#/section/" + x.secs[0];
      var pct = Math.round(x.mastered / x.count * 100);
      return '<a class="weak-item" href="' + href + '">' +
        '<span class="weak-rank">' + (i + 1) + '</span>' +
        '<span class="weak-body"><b>' + esc(x.kp) + '</b><span>' + x.count + ' 道错题 · 已掌握 ' + x.mastered + '/' + x.count + '</span><span class="weak-bar"><i style="width:' + pct + '%"></i></span></span>' +
        '<span class="weak-score">' + x.count + ' 题</span>' +
      '</a>';
    }).join("");

    var topicHtml = topics.map(renderTopicCard).join("");

    return '<section class="hero">' +
      '<div class="hero-copy">' +
        '<div class="eyebrow">' + esc(activeModule().name) + ' · ' + CHAPTERS.length + ' 章 · ' + SECTIONS.length + ' 节 · ' + TOTAL + ' 条错题记录</div>' +
        '<h1>把错题，变成会做的题。</h1>' +
        '<p>这里收着 ' + CHAPTERS.length + ' 章 ' + SECTIONS.length + ' 节刷题里最值得反复看的错题。按章节、按知识点、按掌握度复习；每复习一次，下一次出现的时间会自动往后排。</p>' +
        '<div class="hero-actions">' +
          '<a class="btn btn-primary btn-lg" href="#/review?scope=due&count=10">' + ICON.play + '开始今日复习</a>' +
          '<a class="btn btn-ghost btn-lg" href="#/sections">' + ICON.book + '按章节刷错题</a>' +
        '</div>' +
        '<div class="hero-mini"><span><b>' + WRONG_TOTAL + '</b>道知识错题</span><span><b>' + FORMAT_TOTAL + '</b>道作答规范</span><span><b>' + TOPICS.length + '</b>个知识专题</span></div>' +
      '</div>' +
      '<div class="hero-visual">' +
        '<div class="ring hero-ring" style="--p:' + Math.round(mastered / TOTAL * 100) + '"><span>' + Math.round(mastered / TOTAL * 100) + '%</span></div>' +
        '<small>全部错题掌握度</small>' +
      '</div>' +
    '</section>' +
    '<div class="stats-grid">' +
      '<div class="stat-card red"><div class="lab">错题总数</div><div class="num">' + WRONG_TOTAL + '</div><div class="sub">另有 ' + FORMAT_TOTAL + ' 道作答规范</div></div>' +
      '<div class="stat-card amber"><div class="lab">今日待复习</div><div class="num">' + due.length + '</div><div class="sub">按间隔重复自动排期</div></div>' +
      '<div class="stat-card green"><div class="lab">已掌握</div><div class="num">' + mastered + '</div><div class="sub">共 ' + TOTAL + ' 道错题</div></div>' +
      '<div class="stat-card ink"><div class="lab">刷题总正确率</div><div class="num">' + DATA.meta.rate + '%</div><div class="sub">' + DATA.meta.correct + ' / ' + DATA.meta.answered + ' 题</div></div>' +
    '</div>' +
    '<div class="dash-grid">' +
      '<div class="dash-col">' +
        '<div class="today-card">' +
          '<div class="today-top"><div><h2>今日复习</h2><p>' + (due.length ? "先处理到期错题，再补薄弱知识点。" : "今天没有到期错题，可以随机抽几道保持手感。") + '</p></div><div class="today-count">' + todayDone + '<small>/ ' + goal + ' 题</small></div></div>' +
          '<div class="progress-track"><span style="width:' + goalPct + '%"></span></div>' +
          '<div class="progress-meta"><span>今日已完成 ' + todayDone + ' 题</span><span>' + (due.length ? due.length + ' 道待复习' : "已完成") + '</span></div>' +
          '<div class="hero-actions" style="margin-top:16px">' +
            (due.length ? '<a class="btn btn-primary" href="#/review?scope=due&count=10">' + ICON.play + '开始复习 ' + Math.min(10, due.length) + ' 题</a>' : '<a class="btn btn-primary" href="#/review?scope=all&count=10&order=random">' + ICON.play + '随机抽 10 题</a>') +
            '<a class="btn" href="#/review">自定义复习</a>' +
          '</div>' +
        '</div>' +
        '<div class="section-block">' +
          '<div class="section-block-head"><h2><span class="dot"></span>章节地图</h2><a class="link" href="#/sections">查看全部 →</a></div>' +
          '<div style="display:grid;gap:10px">' + chapterCards + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="dash-col">' +
        '<div class="card">' +
          '<div class="section-block-head"><h2 style="font-size:16px">最该先补的 5 个知识点</h2><a class="link" href="#/stats">全部 →</a></div>' +
          '<div class="weak-list">' + (weakHtml || '<p class="muted small">暂无数据。</p>') + '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="section-block-head"><h2 style="font-size:16px">知识专题</h2><a class="link" href="#/topics">全部 →</a></div>' +
          '<div style="display:flex;flex-direction:column;gap:8px">' + topicHtml.replace(/class="topic-card"/g, 'class="topic-card" style="min-height:0;padding:14px 15px"') + '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  /* ---------------- chapters / sections ---------------- */
  function chapterQuestions(ch) {
    var ids = {};
    ch.sections.forEach(function (sec) { ids[sec.id] = true; });
    return QUESTIONS.filter(function (q) { return ids[q.sec]; });
  }
  function chapterStats(ch) {
    var qs = chapterQuestions(ch);
    var ids = qs.map(function (q) { return q.id; });
    var counts = statusCounts(ids);
    var answered = 0, correct = 0;
    ch.sections.forEach(function (sec) {
      answered += sec.stats.answered || 0;
      correct += sec.stats.correct || 0;
    });
    var disputed = qs.filter(function (q) { return q.status === "disputed"; }).length;
    var effective = Math.max(1, answered - disputed);
    return {
      qs: qs,
      totalQ: qs.length,
      wrong: qs.filter(function (q) { return q.status === "wrong"; }).length,
      format: qs.filter(function (q) { return q.status === "format"; }).length,
      answered: answered,
      correct: correct,
      rate: answered ? Math.round(correct / effective * 1000) / 10 : 0,
      mastered: counts.mastered,
      due: qs.filter(function (q) { return isDue(q.id); }).length,
      pct: qs.length ? Math.round(counts.mastered / qs.length * 100) : 0,
      topics: TOPICS.filter(function (t) { return ch.sections.some(function (sec) { return sec.id === t.sec; }); }).length
    };
  }
  function chapterToc(activeCh, activeSec) {
    var links = CHAPTERS.map(function (ch) {
      var open = ch.id === activeCh;
      var st = chapterStats(ch);
      return '<div class="toc-group ' + (open ? "open" : "") + '">' +
        '<a class="toc-ch ' + (open ? "active" : "") + '" href="#/chapter/' + ch.id + '">' +
          '<span class="toc-no">' + pad(ch.no) + '</span>' +
          '<span class="toc-name"><b>' + esc(ch.title) + '</b><small>' + ch.sections.length + ' 节 · ' + st.wrong + ' 道错题</small></span>' +
          '<span class="toc-chev">▾</span>' +
        '</a>' +
        (open ? '<div class="toc-secs">' + ch.sections.map(function (sec) {
          return '<a class="' + (sec.id === activeSec ? "active" : "") + '" href="#/section/' + sec.id + '"><span>' + esc(sec.no) + '</span><b>' + esc(sec.short) + '</b><i>' + sec.stats.wrong + '</i></a>';
        }).join("") + '</div>' : '') +
      '</div>';
    }).join("");
    return '<aside class="chapter-toc no-print">' +
      '<div class="toc-title">章节目录</div>' +
      '<a class="toc-all ' + (!activeCh ? "active" : "") + '" href="#/sections">' + ICON.book + '<span>全部章节</span><i>' + CHAPTERS.length + '</i></a>' +
      links +
    '</aside>';
  }
  function renderSections() {
    var cards = CHAPTERS.map(function (ch) {
      var st = chapterStats(ch);
      var secChips = ch.sections.map(function (sec) {
        return '<span class="co-sec"><em>' + esc(sec.no) + '</em>' + esc(sec.short) + '<b>' + sec.stats.wrong + '</b></span>';
      }).join("");
      return '<a class="chapter-overview" href="#/chapter/' + ch.id + '">' +
        '<div class="co-head">' +
          '<div class="co-no">' + pad(ch.no) + '</div>' +
          '<div class="co-title"><h3>' + esc(ch.title) + '</h3><p>' + ch.sections.length + ' 节 · ' + st.wrong + ' 道错题 · 正确率 ' + st.rate + '%</p></div>' +
          '<span class="co-arrow">' + ICON.arrow + '</span>' +
        '</div>' +
        '<div class="co-secs">' + secChips + '</div>' +
        '<div class="co-progress">' +
          '<div class="progress-track"><span style="width:' + st.pct + '%"></span></div>' +
          '<div class="progress-meta"><span>错题掌握度 ' + st.pct + '%</span><span>待复习 ' + st.due + ' · 专题 ' + st.topics + '</span></div>' +
        '</div>' +
      '</a>';
    }).join("");

    return '<div class="page-head"><div><h1>分章错题</h1><p>先选章，再进节。章节会越加越多，目录按章归档，点第一章就看第一章。</p></div><div class="head-actions"><a class="btn" href="#/papers">' + ICON.paper + '刷卷子</a><a class="btn btn-primary" href="#/review">' + ICON.play + '开始复习</a></div></div>' +
      '<div class="chapter-layout">' + chapterToc("") +
        '<div class="chapter-main">' +
          '<div class="chapter-grid">' + cards + '</div>' +
          '<div class="card chapter-guide"><h2>怎么用这个目录</h2><div class="guide-grid">' +
            '<div><b>按章进入</b><p class="muted small">每一章是一张卡片，点进去只看本章的小节、薄弱点和错题。</p></div>' +
            '<div><b>按节刷题</b><p class="muted small">章内再选节，错题、知识专题、诊断报告分开看。</p></div>' +
            '<div><b>按薄弱点组卷</b><p class="muted small">到“刷卷子”按薄弱点加权抽题，计时做完自动出分。</p></div>' +
          '</div></div>' +
        '</div>' +
      '</div>';
  }

  function sectionCard(s, ch) {
    var ids = QUESTIONS.filter(function (q) { return q.sec === s.id; }).map(function (q) { return q.id; });
    var counts = statusCounts(ids);
    var pct = ids.length ? Math.round(counts.mastered / ids.length * 100) : 0;
    var top = kpStats().filter(function (x) { return x.secs.indexOf(s.id) >= 0; }).slice(0, 2);
    return '<div class="section-card">' +
      '<div class="sc-head">' +
        '<span class="sc-no">' + esc(s.no) + '</span>' +
        '<div class="sc-title"><h3>' + esc(s.title) + '</h3><p>' + esc(s.source) + ' · 正确率 ' + s.stats.rate + '%</p></div>' +
        '<span class="sec-no">' + s.stats.wrong + ' 错题</span>' +
      '</div>' +
      '<div class="sc-mid">' +
        '<div class="sc-progress"><div class="progress-track"><span style="width:' + pct + '%"></span></div><div class="progress-meta"><span>已掌握 ' + counts.mastered + '/' + ids.length + ' · ' + pct + '%</span><span>' + (counts["new"] + counts.weak) + ' 道待补</span></div></div>' +
        '<div class="sc-weak">' + top.map(function (x, i) {
          return '<span class="sc-weak-item"><i>' + (i + 1) + '</i>' + esc(x.kp) + '</span>';
        }).join("") + '</div>' +
      '</div>' +
      '<div class="sc-actions"><a class="btn btn-primary btn-sm" href="#/section/' + s.id + '">看错题</a><a class="btn btn-sm" href="#/section/' + s.id + '?tab=topics">知识专题</a><a class="btn btn-sm" href="#/section/' + s.id + '?tab=diagnosis">诊断报告</a><a class="btn btn-sm" href="#/papers?scope=section:' + s.id + '">组本节卷</a></div>' +
    '</div>';
  }

  function renderChapter(chId) {
    var ch = CHMAP[chId];
    if (!ch) return '<div class="empty"><div class="icon">📚</div><h3>没有这一章</h3><p>请从分章错题进入。</p></div>';
    var st = chapterStats(ch);
    var secCards = ch.sections.map(function (s) { return sectionCard(s, ch); }).join("");
    var secIds = ch.sections.map(function (s) { return s.id; });
    var weak = kpStats().filter(function (x) {
      return x.secs.some(function (id) { return secIds.indexOf(id) >= 0; });
    }).slice(0, 6);
    var weakHtml = weak.map(function (x, i) {
      var t = x.topicIds.length ? TOPICMAP[x.topicIds[0]] : null;
      var href = t ? "#/topic/" + t.id : "#/section/" + x.secs[0];
      var p = Math.round(x.mastered / x.count * 100);
      return '<a class="weak-item" href="' + href + '"><span class="weak-rank">' + (i + 1) + '</span><span class="weak-body"><b>' + esc(x.kp) + '</b><span>' + x.count + ' 道错题 · 已掌握 ' + x.mastered + '/' + x.count + '</span><span class="weak-bar"><i style="width:' + p + '%"></i></span></span><span class="weak-score">' + p + '%</span></a>';
    }).join("");
    var clusters = [];
    ch.sections.forEach(function (sec) {
      ((sec.diagnosis && sec.diagnosis.clusters) || []).forEach(function (c) {
        clusters.push({ title: c.title, note: c.note, qids: c.qids, sec: sec });
      });
    });
    var clusterHtml = clusters.slice(0, 6).map(function (c) {
      return '<div class="cluster-mini"><b>' + esc(c.title) + '</b><p>' + esc(c.note) + '</p><div class="q-links">' + c.qids.slice(0, 6).map(function (id) {
        var q = QMAP[id];
        return q ? '<a href="#/question/' + id + '">Q' + pad(q.no) + '</a>' : "";
      }).join("") + '</div></div>';
    }).join("");

    return '<div class="chapter-layout">' + chapterToc(ch.id) +
      '<div class="chapter-main">' +
        '<div class="chapter-hero">' +
          '<div class="ch-no">' + pad(ch.no) + '</div>' +
          '<div class="ch-body"><div class="eyebrow">分章错题 · 第 ' + ch.no + ' 章</div><h1>' + esc(ch.title) + '</h1>' +
            '<p>本章共 ' + ch.sections.length + ' 节 · ' + st.wrong + ' 道知识错题' + (st.format ? ' · ' + st.format + ' 道作答规范' : '') + ' · ' + st.topics + ' 个知识专题</p>' +
            '<div class="ch-mini"><span><b>' + st.rate + '%</b> 正确率</span><span><b>' + st.mastered + '/' + st.totalQ + '</b> 已掌握</span><span><b>' + st.due + '</b> 待复习</span></div>' +
          '</div>' +
          '<div class="ch-actions"><a class="btn btn-ghost btn-sm" href="#/review?scope=chapter:' + ch.id + '&count=10">' + ICON.play + '复习本章</a><a class="btn btn-ghost btn-sm" href="#/papers?scope=chapter:' + ch.id + '">' + ICON.paper + '本章组卷</a></div>' +
        '</div>' +
        '<div class="stats-grid">' +
          '<div class="stat-card red"><div class="lab">本章错题</div><div class="num">' + st.wrong + '</div><div class="sub">' + ch.sections.length + ' 个小节</div></div>' +
          '<div class="stat-card amber"><div class="lab">待复习</div><div class="num">' + st.due + '</div><div class="sub">含未复习与到期题</div></div>' +
          '<div class="stat-card green"><div class="lab">已掌握</div><div class="num">' + st.mastered + '</div><div class="sub">共 ' + st.totalQ + ' 道错题</div></div>' +
          '<div class="stat-card ink"><div class="lab">刷题正确率</div><div class="num">' + st.rate + '%</div><div class="sub">' + st.correct + ' / ' + st.answered + ' 题</div></div>' +
        '</div>' +
        '<div class="section-block"><div class="section-block-head"><h2><span class="dot"></span>本章小节</h2><span class="muted small">点进小节看错题与专题</span></div><div class="sec-list">' + secCards + '</div></div>' +
        '<div class="chapter-two">' +
          '<div class="card"><div class="section-block-head"><h2 style="font-size:16px">本章薄弱点</h2><a class="link" href="#/stats">全部 →</a></div><div class="weak-list">' + (weakHtml || '<p class="muted small">暂无数据。</p>') + '</div></div>' +
          '<div class="card"><div class="section-block-head"><h2 style="font-size:16px">错题聚类</h2><span class="muted tiny">按错因归堆</span></div><div class="cluster-mini-list">' + (clusterHtml || '<p class="muted small">暂无。</p>') + '</div></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderSection(secId, params) {
    var s = SECMAP[secId];
    if (!s) return '<div class="empty"><div class="icon">📭</div><h3>没有这一节</h3><p>请从分章错题进入。</p></div>';
    var tab = params.get("tab") || ui.sectionTab[secId] || "questions";
    ui.sectionTab[secId] = tab;

    var qs = QUESTIONS.filter(function (q) { return q.sec === secId; });
    var counts = statusCounts(qs.map(function (q) { return q.id; }));
    var due = qs.filter(function (q) { return isDue(q.id); }).length;
    var topics = TOPICS.filter(function (t) { return t.sec === secId; });

    var head = '<div class="page-head">' +
      '<div><div class="eyebrow" style="color:var(--brand-2)">' + esc(s.chapter) + ' · ' + esc(s.no) + '</div><h1>' + esc(s.title) + '</h1><p>' + esc(s.source) + ' · 正确率 ' + s.stats.rate + '% · ' + s.stats.wrong + ' 道知识错题' + (s.stats.format ? ' + ' + s.stats.format + ' 道作答规范' : '') + '</p></div>' +
      '<div class="head-actions"><a class="btn" href="#/chapter/' + s.chapterId + '">' + ICON.back + '返回本章</a><a class="btn" href="#/print/' + s.id + '">' + ICON.print + '打印</a><a class="btn btn-primary" href="#/review?scope=section:' + s.id + '&count=10">' + ICON.play + '复习本节</a></div>' +
    '</div>';

    var stats = '<div class="stats-grid">' +
      '<div class="stat-card red"><div class="lab">本节错题</div><div class="num">' + s.stats.wrong + '</div><div class="sub">' + (s.stats.format ? '另含 ' + s.stats.format + ' 道作答规范' : '全部为知识性错题') + '</div></div>' +
      '<div class="stat-card amber"><div class="lab">待复习</div><div class="num">' + due + '</div><div class="sub">含未复习与到期题</div></div>' +
      '<div class="stat-card green"><div class="lab">已掌握</div><div class="num">' + counts.mastered + '</div><div class="sub">共 ' + qs.length + ' 道</div></div>' +
      '<div class="stat-card ink"><div class="lab">正确率</div><div class="num">' + s.stats.rate + '%</div><div class="sub">' + s.stats.correct + ' / ' + s.stats.answered + ' 题</div></div>' +
    '</div>';

    var tabs = '<div class="tabs">' +
      '<button class="tab ' + (tab === "questions" ? "active" : "") + '" data-action="section-tab" data-sec="' + s.id + '" data-tab="questions">错题 <span class="count">' + qs.length + '</span></button>' +
      '<button class="tab ' + (tab === "topics" ? "active" : "") + '" data-action="section-tab" data-sec="' + s.id + '" data-tab="topics">知识专题 <span class="count">' + topics.length + '</span></button>' +
      '<button class="tab ' + (tab === "diagnosis" ? "active" : "") + '" data-action="section-tab" data-sec="' + s.id + '" data-tab="diagnosis">诊断报告</button>' +
    '</div>';

    var body = "";
    if (tab === "topics") {
      body = '<div class="topic-grid">' + topics.map(renderTopicCard).join("") + '</div>';
    } else if (tab === "diagnosis") {
      body = renderDiagnosis(s);
    } else {
      body = renderQuestionList(s, qs);
    }

    return head + stats + tabs + body;
  }

  function renderQuestionList(s, qs) {
    var f = ui.sectionFilters[s.id];
    if (!f) {
      f = { status: "all", type: "all", sort: "no", openAll: false };
      ui.sectionFilters[s.id] = f;
    }
    var types = [];
    qs.forEach(function (q) { if (types.indexOf(q.type) < 0) types.push(q.type); });

    var statuses = [
      ["all", "全部"], ["new", "未复习"], ["weak", "薄弱"], ["reviewing", "巩固中"], ["mastered", "已掌握"]
    ];
    var statusHtml = statuses.map(function (x) {
      return '<button class="' + (f.status === x[0] ? "active" : "") + '" data-action="section-filter" data-sec="' + s.id + '" data-key="status" data-value="' + x[0] + '">' + x[1] + '</button>';
    }).join("");

    var typeHtml = '<option value="all"' + (f.type === "all" ? " selected" : "") + '>全部题型</option>' +
      types.map(function (t) { return '<option value="' + esc(t) + '"' + (f.type === t ? " selected" : "") + '>' + esc(t) + '</option>'; }).join("");

    var sortHtml = '<option value="no"' + (f.sort === "no" ? " selected" : "") + '>按题号</option>' +
      '<option value="importance"' + (f.sort === "importance" ? " selected" : "") + '>按重要度</option>' +
      '<option value="status"' + (f.sort === "status" ? " selected" : "") + '>按掌握度</option>';

    var list = qs.filter(function (q) {
      if (f.status !== "all" && statusOf(q.id) !== f.status) return false;
      if (f.type !== "all" && q.type !== f.type) return false;
      return true;
    });
    var rank = { "new": 0, "weak": 1, "reviewing": 2, "mastered": 3 };
    list.sort(function (a, b) {
      if (f.sort === "importance") return b.importance - a.importance || a.no - b.no;
      if (f.sort === "status") return rank[statusOf(a.id)] - rank[statusOf(b.id)] || a.no - b.no;
      return a.no - b.no;
    });

    var toolbar = '<div class="toolbar">' +
      '<div class="segmented">' + statusHtml + '</div>' +
      '<select class="select" data-section-type="' + s.id + '">' + typeHtml + '</select>' +
      '<select class="select" data-section-sort="' + s.id + '">' + sortHtml + '</select>' +
      '<div class="spacer"></div>' +
      '<label class="check-label"><input type="checkbox" data-action="toggle-open-all" data-sec="' + s.id + '"' + (f.openAll ? " checked" : "") + '> 展开全部解析</label>' +
    '</div>';

    var cards = list.length ? list.map(function (q) { return renderQCard(q); }).join("") :
      '<div class="empty"><div class="icon">✅</div><h3>这个筛选下没有题</h3><p>换个状态或题型看看。</p></div>';

    return toolbar + '<div class="q-list">' + cards + '</div>';
  }

  /* ---------------- question card ---------------- */
  function optionLetter(o) {
    if (o && typeof o === "object") return o.k || "";
    var m = String(o == null ? "" : o).match(/^\s*([A-E])[.．]\s*/);
    return m ? m[1] : "";
  }
  function optionText(o) {
    if (o && typeof o === "object") return o.v || "";
    return String(o == null ? "" : o).replace(/^\s*[A-E][.．]\s*/, "");
  }
  function renderQCard(q, opts) {
    opts = opts || {};
    var st = statusOf(q.id);
    var sm = STATUS_META[st];
    var p = store.progress[q.id] || {};
    var open = opts.open || (ui.sectionFilters[q.sec] && ui.sectionFilters[q.sec].openAll);
    var topicLinks = q.topicIds.map(function (id) { return TOPICMAP[id]; }).filter(Boolean).map(function (t) {
      return '<a class="topic-link" href="#/topic/' + t.id + '">' + ICON.layers + esc(t.title.split("：")[0]) + '</a>';
    }).join("");
    var optionsHtml = q.options.length ? '<div class="options-box">' + q.options.map(function (o) {
      return '<div class="opt"><b>' + esc(optionLetter(o)) + '</b>' + esc(optionText(o)) + '</div>';
    }).join("") + '</div>' : "";

    return '<article class="q-card status-' + st + (q.status === "format" ? " format" : "") + '" id="' + q.id + '">' +
      '<div class="q-head">' +
        '<span class="q-no">Q' + pad(q.no) + '</span>' +
        '<span class="badge badge-type" data-type="' + esc(q.type) + '">' + esc(q.type) + '</span>' +
        '<span class="badge badge-kp">' + esc(q.kp) + '</span>' +
        '<span class="badge badge-' + st + '">' + sm.label + '</span>' +
        (q.status === "format" ? '<span class="badge badge-format">作答规范</span>' : '') +
        '<span class="spacer"></span>' +
        '<button class="icon-btn ' + (p.starred ? "starred" : "") + '" data-action="star" data-qid="' + q.id + '" title="收藏">' + (p.starred ? ICON.starFill : ICON.star) + '</button>' +
      '</div>' +
      '<details' + (open ? " open" : "") + '>' +
        '<summary>' +
          '<span class="q-stem">' + esc(q.stem) + '</span>' +
          '<span class="q-summary-foot"><span class="hint">' + (q.status === "format" ? "这道题是作答规范提醒" : "回忆一下，再展开看答案与解析") + '</span><span class="chev">▾</span></span>' +
        '</summary>' +
        '<div class="q-body">' +
          '<div class="answer-row">' +
            '<span class="mine">我的答案：<b>' + esc(q.mine) + '</b></span>' +
            '<span class="right">正确答案：<b>' + esc(q.answer) + '</b></span>' +
            (q.errorType ? '<span class="err">错因：<b>' + esc(q.errorType) + '</b></span>' : '') +
          '</div>' +
          optionsHtml +
          '<div class="block"><h4>解析</h4><p>' + nl2br(q.analysis) + '</p></div>' +
          (q.tip ? '<div class="block tip"><h4>易错提醒 / 拓展</h4><p>' + nl2br(q.tip) + '</p></div>' : '') +
          (q.special ? '<div class="block special"><h4>作答规范</h4><p>' + nl2br(q.special) + '</p></div>' : '') +
          (topicLinks ? '<div class="topic-links">' + topicLinks + '</div>' : '') +
          '<div class="note-row no-print"><textarea data-note="' + q.id + '" placeholder="写一句自己的错因 / 提醒（自动保存在本机）">' + esc(p.note || "") + '</textarea></div>' +
          '<div class="q-actions no-print">' +
            '<button class="btn btn-sm btn-tutor" data-action="ai-tutor" data-qid="' + q.id + '">✦ 问 AI</button>' +
            '<button class="btn btn-sm" data-action="due-today" data-qid="' + q.id + '">加入今日复习</button>' +
            '<button class="btn btn-sm" data-action="set-level" data-qid="' + q.id + '" data-level="2">标记薄弱</button>' +
            '<button class="btn btn-sm" data-action="set-level" data-qid="' + q.id + '" data-level="5">标记已掌握</button>' +
            '<button class="btn btn-sm" data-action="goto-review-q" data-qid="' + q.id + '">单题重做</button>' +
          '</div>' +
        '</div>' +
      '</details>' +
    '</article>';
  }

  /* ---------------- diagnosis ---------------- */
  function renderDiagnosis(s) {
    var d = s.diagnosis || { summary: "", types: [], modules: [], clusters: [], strategy: [] };
    var typeRows = (d.types || []).map(function (t) {
      var cls = t.rate < 60 ? "bad" : t.rate < 80 ? "warn" : "";
      return '<tr><td><b>' + esc(t.name) + '</b></td><td>' + t.total + '</td><td>' + t.correct + '</td><td>' + t.wrong + '</td><td><div class="mini-bar ' + cls + '"><i style="width:' + t.rate + '%"></i></div></td><td>' + t.rate + '%</td></tr>';
    }).join("");
    var moduleRows = (d.modules || []).map(function (m) {
      var cls = m.rate < 60 ? "bad" : m.rate < 80 ? "warn" : "";
      return '<tr><td><b>' + esc(m.name) + '</b></td><td>' + m.total + '</td><td>' + m.wrong + '</td><td><div class="mini-bar ' + cls + '"><i style="width:' + m.rate + '%"></i></div></td><td>' + m.rate + '%</td></tr>';
    }).join("");
    var clusters = (d.clusters || []).map(function (c) {
      return '<div class="cluster"><b>' + esc(c.title) + '</b><p>' + esc(c.note) + '</p><div class="q-links">' + c.qids.map(function (id) {
        var q = QMAP[id];
        return q ? '<a href="#/question/' + id + '">Q' + pad(q.no) + '</a>' : "";
      }).join("") + '</div></div>';
    }).join("");
    var strategy = (d.strategy || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join("");

    return '<div class="callout">' + esc(d.summary) + '</div>' +
      '<div class="diag-grid">' +
        '<div class="diag-card"><h3>按题型看</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>题型</th><th>题量</th><th>正确</th><th>错误</th><th>正确率</th><th></th></tr></thead><tbody>' + typeRows + '</tbody></table></div></div>' +
        '<div class="diag-card"><h3>按模块看</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>模块</th><th>题量</th><th>错误</th><th>正确率</th><th></th></tr></thead><tbody>' + moduleRows + '</tbody></table></div></div>' +
        '<div class="diag-card" style="grid-column:1/-1"><h3>错题聚类：你到底是哪几类错</h3><div class="cluster-list">' + clusters + '</div></div>' +
        '<div class="diag-card" style="grid-column:1/-1"><h3>考场策略（直接能用）</h3><ol class="strategy-list">' + strategy + '</ol></div>' +
      '</div>';
  }

  /* ---------------- topics ---------------- */
  function topicMastery(t) {
    var ids = t.qids.filter(function (id) { return QMAP[id]; });
    var m = ids.filter(function (id) { return statusOf(id) === "mastered"; }).length;
    return { total: ids.length, mastered: m, pct: ids.length ? Math.round(m / ids.length * 100) : 0 };
  }
  function renderTopicCard(t) {
    var m = topicMastery(t);
    return '<a class="topic-card" href="#/topic/' + t.id + '">' +
      '<div class="tc-top"><span class="badge badge-topic">' + esc(t.sectionTitle) + '</span><span class="badge badge-hot">' + m.total + ' 道错题</span></div>' +
      '<h3>' + esc(t.title) + '</h3>' +
      '<p class="sub">' + esc(t.subtitle) + '</p>' +
      '<div class="one">' + esc(t.oneLine) + '</div>' +
      '<div class="tc-foot">' + t.tags.map(function (x) { return '<span class="tag">' + esc(x) + '</span>'; }).join("") + '<span class="pct">' + m.pct + '%</span></div>' +
    '</a>';
  }
  function renderTopics() {
    var filter = ui.topicFilter;
    var filters = [["all", "全部"]].concat(SECTIONS.map(function (s) { return [s.id, s.no]; }));
    var filterHtml = filters.map(function (x) {
      return '<button class="' + (filter === x[0] ? "active" : "") + '" data-action="topic-filter" data-value="' + x[0] + '">' + x[1] + '</button>';
    }).join("");
    var groups = SECTIONS.map(function (s) {
      if (filter !== "all" && filter !== s.id) return "";
      var ts = TOPICS.filter(function (t) { return t.sec === s.id; });
      return '<div class="section-block"><div class="section-block-head"><h2><span class="dot"></span>' + esc(s.no) + ' · ' + esc(s.short) + '</h2><span class="muted small">' + ts.length + ' 个专题</span></div><div class="topic-grid">' + ts.map(renderTopicCard).join("") + '</div></div>';
    }).join("");
    return '<div class="page-head"><div><h1>知识专题</h1><p>把错题背后的知识点串起来：核心概念、口诀、易混对比、考场用法。</p></div><div class="head-actions"><a class="btn btn-primary" href="#/review?scope=weak&count=10">' + ICON.play + '练薄弱题</a></div></div>' +
      '<div class="segmented" style="margin-bottom:16px">' + filterHtml + '</div>' + groups;
  }

  function expandTopic(id) {
    var t = TOPICMAP[id];
    if (!t) return;
    toast("AI 正在生成讲解，约 10-20 秒…");
    var ctx = (t.qids || []).map(function (qid) {
      var q = QMAP[qid]; return q ? ("Q" + q.no + " " + q.stem + "（答案 " + q.answer + "）") : "";
    }).filter(Boolean).join("\n").slice(0, 1200);
    var req;
    if (window.JYAI) {
      req = window.JYAI.expand(t.title, ctx);
    } else {
      req = fetch("/api/ai/expand", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kp: t.title, context: ctx })
      }).then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || "生成失败"); return j; }); });
    }
    req.then(function (j) {
        var d = j.data || {};
        ["oneLine", "core", "compare", "mnemonic", "mnemonicExplain", "traps", "exam"].forEach(function (k) {
          if (d[k] !== undefined && d[k] !== null && d[k] !== "") t[k] = d[k];
        });
        if (d.subtitle) t.subtitle = d.subtitle;
        t.tags = (t.tags || []).filter(function (x) { return x !== "待拓展"; });
        if (t.tags.indexOf("AI 拓展") < 0) t.tags.push("AI 拓展");
        var ex = EXTRAS.topics.filter(function (x) { return x.id === id; })[0];
        if (ex) { Object.assign(ex, t); saveExtras(); }
        render(); toast("已生成讲解");
      })
      .catch(function (e) { toast("生成失败：" + e.message); });
  }

  function renderTopic(id) {
    var t = TOPICMAP[id];
    if (!t) return '<div class="empty"><div class="icon">📚</div><h3>没有这个专题</h3><p>请从知识专题进入。</p></div>';
    var m = topicMastery(t);
    var core = t.core.map(function (c, i) {
      return '<div class="core-card"><h3><span class="num">' + (i + 1) + '</span>' + esc(c.h) + '</h3><p>' + nl2br(c.p) + '</p></div>';
    }).join("");
    var compare = "";
    if (t.compare) {
      compare = '<div class="core-card"><h3>' + esc(t.compare.title) + '</h3><div class="table-wrap"><table class="compare-table"><thead><tr>' + t.compare.headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join("") + '</tr></thead><tbody>' + t.compare.rows.map(function (r) {
        return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join("") + '</tr>';
      }).join("") + '</tbody></table></div></div>';
    }
    var traps = t.traps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join("");
    var rel = t.qids.map(function (qid) {
      var q = QMAP[qid];
      if (!q) return "";
      var st = statusOf(qid);
      return '<a class="rel-q" href="#/question/' + qid + '"><span class="qid">Q' + pad(q.no) + '</span><span class="stem">' + esc(q.stem) + '</span><span class="badge badge-' + st + '">' + STATUS_META[st].label + '</span></a>';
    }).join("");
    var idx = TOPICS.indexOf(t);
    var prev = idx > 0 ? TOPICS[idx - 1] : null;
    var next = idx < TOPICS.length - 1 ? TOPICS[idx + 1] : null;

    return '<div class="topic-hero">' +
      '<div class="eyebrow">' + esc(t.sectionTitle) + ' · 知识专题</div>' +
      '<h1>' + esc(t.title) + '</h1>' +
      '<p>' + esc(t.subtitle) + '</p>' +
      '<div class="tags">' + t.tags.map(function (x) { return '<span class="tag">' + esc(x) + '</span>'; }).join("") + '<span class="tag">关联 ' + m.total + ' 道错题</span><span class="tag">掌握度 ' + m.pct + '%</span></div>' +
      '<div class="tutor-invite no-print" style="margin-top:14px"><b>让助教带你把这张卡片真正学透</b><span>不直接复述讲解，用四步提问逼你自己讲出来。</span><button class="btn btn-sm btn-tutor" data-action="ai-tutor-topic" data-id="' + t.id + '">✦ 问 AI 助教</button></div>' +
    '</div>' +
    '<div class="topic-body">' +
      '<div class="topic-main">' +
        (!t.core || !t.core.length ? '<div class="ai-expand-card"><b>这个知识点还没有讲解</b><p class="muted small">它来自你导入的试卷。可以让 AI 生成核心讲解、易混对比、口诀和陷阱，之后会永久保存在本题库里。</p><button class="btn btn-primary btn-sm" data-action="ai-expand" data-id="' + t.id + '">AI 生成讲解</button></div>' : '') +
        '<div class="one-line"><small>一句话记住</small>' + esc(t.oneLine) + '</div>' +
        core +
        compare +
      '</div>' +
      '<div class="topic-side">' +
        '<div class="mnemonic-card"><small>口诀</small><div class="memo">' + esc(t.mnemonic) + '</div><p>' + esc(t.mnemonicExplain) + '</p></div>' +
        '<div class="core-card"><h3>易混 / 陷阱</h3><ul class="trap-list">' + traps + '</ul></div>' +
        '<div class="exam-box"><b>考场用法</b>' + esc(t.exam) + '</div>' +
        '<div class="core-card"><h3>关联错题</h3>' + (rel || '<p class="muted small">暂无。</p>') + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="topic-nav">' +
      (prev ? '<a class="btn" href="#/topic/' + prev.id + '">' + ICON.back + ' ' + esc(prev.title.split("：")[0]) + '</a>' : '<span></span>') +
      (next ? '<a class="btn" href="#/topic/' + next.id + '">' + esc(next.title.split("：")[0]) + ' ' + ICON.arrow + '</a>' : '<span></span>') +
    '</div>';
  }

  /* ---------------- question detail ---------------- */
  function renderQuestion(id) {
    var q = PMAP[id];
    if (!q) return '<div class="empty"><div class="icon">🔎</div><h3>没有这道题</h3><p>可能已被移除。</p></div>';
    var topics = q.topicIds.map(function (tid) { return TOPICMAP[tid]; }).filter(Boolean);
    var same = QUESTIONS.filter(function (x) { return x.kp === q.kp && x.id !== q.id; });
    return '<div class="page-head"><div><div class="eyebrow" style="color:var(--brand-2)">' + esc(SECMAP[q.sec].no) + ' · ' + esc(SECMAP[q.sec].short) + '</div><h1>Q' + pad(q.no) + ' · ' + esc(q.kp) + '</h1><p>' + esc(q.source) + ' · ' + esc(q.type) + ' · 重要度 ' + q.importance + '/3</p></div><div class="head-actions"><a class="btn" href="#/section/' + q.sec + '">' + ICON.back + '回本节</a></div></div>' +
      '<div class="q-list">' + renderQCard(q, { open: true }) + '</div>' +
      '<div class="tutor-invite no-print"><b>这个知识点没学透？</b><span>AI 助教只提问、不直接给答案，带你走完概念拆解 → 底层逻辑 → 费曼举例 → 自我反驳。</span><button class="btn btn-sm btn-tutor" data-action="ai-tutor" data-qid="' + q.id + '">✦ 问 AI 助教</button></div>' +
      (topics.length ? '<div class="section-block"><div class="section-block-head"><h2><span class="dot"></span>相关知识点</h2></div><div class="topic-grid">' + topics.map(renderTopicCard).join("") + '</div></div>' : '') +
      (same.length ? '<div class="section-block"><div class="section-block-head"><h2><span class="dot"></span>同知识点错题</h2><span class="muted small">' + same.length + ' 道</span></div><div class="q-list">' + same.map(function (x) { return renderQCard(x); }).join("") + '</div></div>' : '');
  }

  /* ---------------- review setup ---------------- */
  function poolFor(scope) {
    if (scope === "all") return QUESTIONS.slice();
    if (scope === "weak") return QUESTIONS.filter(function (q) { return statusOf(q.id) === "new" || statusOf(q.id) === "weak"; });
    if (scope === "bookmarks") return QUESTIONS.filter(function (q) { return store.progress[q.id] && store.progress[q.id].starred; });
    if (scope.indexOf("section:") === 0) {
      var sec = scope.slice(8);
      return QUESTIONS.filter(function (q) { return q.sec === sec; });
    }
    if (scope.indexOf("chapter:") === 0) {
      var ch = CHMAP[scope.slice(8)];
      return ch ? chapterQuestions(ch) : [];
    }
    return QUESTIONS.filter(function (q) { return isDue(q.id); });
  }
  function scopeLabel(scope) {
    if (scope === "due") return "今日到期";
    if (scope === "all") return "全部错题";
    if (scope === "weak") return "薄弱题";
    if (scope === "bookmarks") return "收藏题";
    if (scope.indexOf("section:") === 0) {
      var s = SECMAP[scope.slice(8)];
      return s ? s.no + " · " + s.short : "本节错题";
    }
    if (scope.indexOf("chapter:") === 0) {
      var ch = CHMAP[scope.slice(8)];
      return ch ? ch.title : "本章错题";
    }
    return "复习";
  }
  function renderReviewSetup(params) {
    var setup = ui.reviewSetup;
    if (params) {
      var pkey = params.toString();
      if (pkey && pkey !== ui._reviewParamKey) {
        ui._reviewParamKey = pkey;
        var ps = params.get("scope");
        var pc = params.get("count");
        var po = params.get("order");
        if (ps) setup.scope = ps;
        if (pc) setup.count = pc === "all" ? "all" : Number(pc);
        if (po) setup.order = po;
      }
    }
    var scopes = [];
    if (setup.scope.indexOf("chapter:") === 0 && CHMAP[setup.scope.slice(8)]) {
      var activeCh = CHMAP[setup.scope.slice(8)];
      scopes.push({ id: "chapter:" + activeCh.id, title: "本章 · " + activeCh.title, desc: activeCh.sections.length + " 个小节" });
    }
    scopes = scopes.concat([
      { id: "due", title: "今日到期", desc: "按间隔重复排期" },
      { id: "weak", title: "薄弱题", desc: "未复习 + 薄弱" },
      { id: "all", title: "全部错题", desc: "全部章节错题" },
      { id: "bookmarks", title: "收藏题", desc: "你标星的题" }
    ]).concat(SECTIONS.map(function (s) {
      return { id: "section:" + s.id, title: s.no, desc: s.short };
    }));
    var scopeCards = scopes.map(function (x) {
      var n = poolFor(x.id).length;
      return '<button class="scope-card ' + (setup.scope === x.id ? "active" : "") + '" data-action="scope" data-scope="' + x.id + '"><b>' + esc(x.title) + '</b><span>' + esc(x.desc) + '</span><span class="num">' + n + '</span></button>';
    }).join("");
    var pool = poolFor(setup.scope);
    var countOptions = [5, 10, 20, 30].map(function (n) {
      return '<option value="' + n + '"' + (String(setup.count) === String(n) ? " selected" : "") + '>' + n + ' 题</option>';
    }).join("") + '<option value="all"' + (String(setup.count) === "all" ? " selected" : "") + '>全部 ' + pool.length + ' 题</option>';
    var orderOptions = '<option value="smart"' + (setup.order === "smart" ? " selected" : "") + '>智能排序（薄弱优先）</option><option value="random"' + (setup.order === "random" ? " selected" : "") + '>随机打乱</option>';

    return '<div class="review-wrap">' +
      '<div class="page-head"><div><div class="eyebrow" style="color:var(--brand-2)">复习台</div><h1>今天想复习哪一批？</h1><p>选范围、题量、顺序，然后开始。答完一题自评“不会 / 模糊 / 会 / 很熟”，系统会自动安排下次复习。</p></div><div class="head-actions"><a class="btn" href="#/stats">' + ICON.chart + '看数据</a></div></div>' +
      '<div class="card">' +
        '<h3 style="margin-top:0">1. 选择范围</h3>' +
        '<div class="review-setup-grid">' + scopeCards + '</div>' +
        '<h3>2. 题量与顺序</h3>' +
        '<div class="review-config">' +
          '<div class="field"><label>题量</label><select class="select" data-review-count>' + countOptions + '</select></div>' +
          '<div class="field"><label>顺序</label><select class="select" data-review-order>' + orderOptions + '</select></div>' +
          '<button class="btn btn-primary btn-lg" data-action="start-review">' + ICON.play + '开始复习</button>' +
        '</div>' +
        '<div class="review-note">当前范围共 <b>' + pool.length + '</b> 题。建议每天 10–20 题；先做“今日到期”，再做“薄弱题”。答错不可怕，按真实感觉自评才有复习效果。</div>' +
      '</div>' +
      '<div class="card" style="margin-top:16px"><h3 style="margin-top:0">怎么自评？</h3><div class="diag-grid">' +
        '<div><b>不会</b><p class="muted small">明天再出现。适合完全没思路、靠猜的题。</p></div>' +
        '<div><b>模糊</b><p class="muted small">2 天后再出现。适合有印象但说不清依据的题。</p></div>' +
        '<div><b>会</b><p class="muted small">按当前等级延长间隔。适合能讲出理由的题。</p></div>' +
        '<div><b>很熟</b><p class="muted small">跳两级延长间隔。适合能举一反三的题。</p></div>' +
      '</div></div>' +
    '</div>';
  }

  /* ---------------- review session ---------------- */
  function currentQ() {
    var s = ui.session;
    if (!s) return null;
    return PMAP[s.queue[s.index]] || null;
  }
  function normalizeJudge(s) {
    s = String(s == null ? "" : s).trim();
    if (/^(√|对|正确|t|true|yes|是)/i.test(s)) return "T";
    if (/^(×|错|错误|f|false|no|否)/i.test(s)) return "F";
    return s;
  }
  function answerLetters(s) {
    return (String(s).toUpperCase().match(/[A-E]/g) || []).sort().join("");
  }
  function checkAnswer(q, selected) {
    if (!selected || (Array.isArray(selected) && !selected.length)) return false;
    if (q.type === "判断") return normalizeJudge(selected) === normalizeJudge(q.answer);
    if (q.type === "单选" || q.type === "多选") return answerLetters(selected) === answerLetters(q.answer);
    return null;
  }
  function selectedDisplay(q, selected) {
    if (!selected || (Array.isArray(selected) && !selected.length)) return "未作答";
    if (q.type === "判断") return normalizeJudge(selected) === "T" ? "√（正确）" : "×（错误）";
    if (Array.isArray(selected)) return selected.join("");
    return String(selected);
  }
  function startReview() {
    var setup = ui.reviewSetup;
    var pool = poolFor(setup.scope);
    var rank = { "new": 0, "weak": 1, "reviewing": 2, "mastered": 3 };
    if (setup.order === "random") pool = shuffle(pool);
    else pool.sort(function (a, b) {
      return rank[statusOf(a.id)] - rank[statusOf(b.id)] || b.importance - a.importance || a.no - b.no;
    });
    if (setup.count !== "all") pool = pool.slice(0, Number(setup.count));
    if (!pool.length) {
      toast("这个范围里没有题，换一个范围试试。");
      return;
    }
    ui.session = {
      queue: pool.map(function (q) { return q.id; }),
      index: 0,
      selected: null,
      revealed: false,
      result: null,
      ratings: [],
      answers: [],
      scope: setup.scope,
      scopeLabel: scopeLabel(setup.scope),
      startedAt: Date.now(),
      done: false
    };
    go("#/review/session");
  }
  function renderSession() {
    var s = ui.session;
    if (!s) {
      setTimeout(function () { go("#/review"); }, 0);
      return '<div class="empty"><div class="icon">⏳</div><h3>没有进行中的复习</h3><p>去复习台选一批题吧。</p><p style="margin-top:12px"><a class="btn btn-primary" href="#/review">去复习台</a></p></div>';
    }
    if (s.done) return renderCompletion(s);
    var q = currentQ();
    if (!q) return '<div class="empty"><div class="icon">✅</div><h3>这一轮结束了</h3><p><a class="btn btn-primary" href="#/review">再来一轮</a></p></div>';
    var total = s.queue.length;
    var pct = Math.round((s.index) / total * 100);
    var st = statusOf(q.id);

    var optionsHtml = "";
    if (q.type === "判断") {
      optionsHtml = '<div class="judge-row">' +
        '<button class="option judge-btn ' + (s.selected === "T" ? "selected" : "") + '" data-action="select-judge" data-value="T"><span class="letter">√</span><span class="opt-text">正确</span></button>' +
        '<button class="option judge-btn ' + (s.selected === "F" ? "selected" : "") + '" data-action="select-judge" data-value="F"><span class="letter">×</span><span class="opt-text">错误</span></button>' +
      '</div>';
    } else if (q.options.length) {
      optionsHtml = '<div class="review-options">' + q.options.map(function (o) {
        var letter = optionLetter(o);
        var sel = Array.isArray(s.selected) ? s.selected.indexOf(letter) >= 0 : s.selected === letter;
        return '<button class="option ' + (sel ? "selected" : "") + '" data-action="select-option" data-letter="' + letter + '"><span class="letter">' + esc(letter) + '</span><span class="opt-text">' + esc(optionText(o)) + '</span></button>';
      }).join("") + '</div>' + (q.type === "多选" ? '<p class="muted tiny" style="margin:8px 0 0">多选题：选完所有你认为正确的选项，再提交。</p>' : '');
    } else {
      optionsHtml = '<input class="fill-input" id="fillAnswer" placeholder="在这里填写答案…" value="' + esc(s.selected || "") + '">';
    }

    var actionHtml = !s.revealed ?
      '<div class="review-actions"><button class="btn btn-primary btn-lg" data-action="submit-answer">' + ICON.check + '提交答案</button><button class="btn btn-lg" data-action="reveal-answer">不会，直接看答案</button><div class="spacer"></div><button class="btn btn-sm" data-action="skip-question">跳过</button></div>' :
      renderReveal(q, s);

    var noteVal = (store.progress[q.id] && store.progress[q.id].note) || "";

    return '<div class="review-wrap">' +
      '<div class="review-top">' +
        '<button class="btn btn-sm" data-action="exit-review">' + ICON.back + '<span>退出</span></button>' +
        '<button class="btn btn-sm btn-tutor" data-action="ai-tutor" data-qid="' + q.id + '">✦<span>问 AI</span></button>' +
        '<div class="review-progress"><div class="meta"><span>第 ' + (s.index + 1) + ' / ' + total + ' 题</span><span>' + esc(s.scopeLabel) + '</span></div><div class="track"><i style="width:' + pct + '%"></i></div></div>' +
      '</div>' +
      '<div class="review-card">' +
        '<div class="review-meta">' +
          '<span class="q-no">Q' + pad(q.no) + '</span>' +
          '<span class="badge badge-type" data-type="' + esc(q.type) + '">' + esc(q.type) + '</span>' +
          '<span class="badge badge-kp">' + esc(q.kp) + '</span>' +
          '<span class="badge badge-' + st + '">' + STATUS_META[st].label + '</span>' +
          (q.status === "format" ? '<span class="badge badge-format">作答规范</span>' : '') +
        '</div>' +
        '<h2 class="review-stem">' + esc(q.stem) + '</h2>' +
        optionsHtml +
        actionHtml +
        (s.revealed ? '<div class="review-note-box no-print"><input data-note="' + q.id + '" placeholder="记一句错因 / 提醒（可留空）" value="' + esc(noteVal) + '"></div>' : '') +
      '</div>' +
    '</div>';
  }

  function renderReveal(q, s) {
    var cls = s.result === true ? "correct" : s.result === false ? "wrong" : "unknown";
    var title = s.result === true ? "答对了" : s.result === false ? "答错了" : "请对照答案";
    var msg = s.result === true ? "别急，看看解析里的易错点，确认不是蒙对的。" : s.result === false ? "这正是你要补的漏洞。看完解析，按真实感觉自评。" : "填空题请自己对照答案，判断是否能讲出依据。";
    var topicLinks = q.topicIds.map(function (id) { return TOPICMAP[id]; }).filter(Boolean).map(function (t) {
      return '<a class="topic-link" href="#/topic/' + t.id + '">' + ICON.layers + esc(t.title.split("：")[0]) + '</a>';
    }).join("");
    return '<div class="result-banner ' + cls + '"><b>' + title + '</b> · ' + msg + '</div>' +
      '<div class="reveal-box">' +
        '<div class="reveal-answer"><span class="mine">你的答案：<b>' + esc(selectedDisplay(q, s.selected)) + '</b></span><span class="right">正确答案：<b>' + esc(q.answer) + '</b></span></div>' +
        '<div class="block"><h4>解析</h4><p>' + nl2br(q.analysis) + '</p></div>' +
        (q.tip ? '<div class="block tip"><h4>易错提醒 / 拓展</h4><p>' + nl2br(q.tip) + '</p></div>' : '') +
        (q.special ? '<div class="block special"><h4>作答规范</h4><p>' + nl2br(q.special) + '</p></div>' : '') +
        (topicLinks ? '<div class="topic-links">' + topicLinks + '</div>' : '') +
        '<div class="tutor-invite no-print"><b>还是没想通？</b><span>让 AI 助教用四步提问带你自己拆开，不直接给答案。</span><button class="btn btn-sm btn-tutor" data-action="ai-tutor" data-qid="' + q.id + '">✦ 问 AI 助教</button></div>' +
        '<div class="rate-row">' +
          '<button class="rate-btn again" data-action="rate" data-rating="again"><b>不会</b><span>明天再来</span></button>' +
          '<button class="rate-btn hard" data-action="rate" data-rating="hard"><b>模糊</b><span>2 天后</span></button>' +
          '<button class="rate-btn good" data-action="rate" data-rating="good"><b>会</b><span>按等级延长</span></button>' +
          '<button class="rate-btn easy" data-action="rate" data-rating="easy"><b>很熟</b><span>跳两级</span></button>' +
        '</div>' +
      '</div>';
  }

  function submitAnswer() {
    var s = ui.session;
    if (!s || s.revealed) return;
    var q = currentQ();
    if (!q) return;
    var sel = s.selected;
    if (q.type === "填空") {
      var input = document.getElementById("fillAnswer");
      sel = input ? input.value.trim() : "";
    }
    if (!sel || (Array.isArray(sel) && !sel.length)) {
      toast("先选一个答案，或点“不会，直接看答案”。");
      return;
    }
    s.selected = sel;
    s.result = checkAnswer(q, sel);
    s.revealed = true;
    var p = ensure(q.id);
    if (s.result === true) p.correct = (p.correct || 0) + 1;
    else if (s.result === false) p.wrong = (p.wrong || 0) + 1;
    p.history.push({ date: todayStr(), type: "answer", result: s.result });
    s.answers.push({ qid: q.id, result: s.result, selected: sel });
    save();
    render();
  }
  function revealAnswer() {
    var s = ui.session;
    if (!s || s.revealed) return;
    var q = currentQ();
    if (!q) return;
    if (q.type === "填空") {
      var input = document.getElementById("fillAnswer");
      s.selected = input ? input.value.trim() : "";
    }
    s.revealed = true;
    s.result = null;
    save();
    render();
  }
  function rate(rating) {
    var s = ui.session;
    if (!s || !s.revealed) return;
    var q = currentQ();
    if (!q) return;
    var p = ensure(q.id);
    var level = p.level || 0;
    var newLevel = level, interval = 1;
    if (rating === "again") { newLevel = 1; interval = 1; }
    else if (rating === "hard") { newLevel = Math.max(2, level); interval = 2; }
    else if (rating === "good") { newLevel = Math.min(7, level + 1); interval = INTERVALS[newLevel]; }
    else if (rating === "easy") { newLevel = Math.min(7, level + 2); interval = INTERVALS[newLevel]; }
    p.level = newLevel;
    p.due = addDays(todayStr(), interval);
    p.last = todayStr();
    p.reviews = (p.reviews || 0) + 1;
    p.history.push({ date: todayStr(), type: "rate", rating: rating, level: newLevel, interval: interval });
    store.activity[todayStr()] = (store.activity[todayStr()] || 0) + 1;
    s.ratings.push(rating);
    save();
    if (window.JYTutor) window.JYTutor.close();
    if (s.index + 1 >= s.queue.length) {
      finishSession();
    } else {
      s.index++;
      s.selected = null;
      s.revealed = false;
      s.result = null;
      render();
    }
  }
  function skipQuestion() {
    var s = ui.session;
    if (!s) return;
    if (window.JYTutor) window.JYTutor.close();
    if (s.index + 1 >= s.queue.length) finishSession();
    else {
      s.index++;
      s.selected = null;
      s.revealed = false;
      s.result = null;
      render();
    }
  }
  function finishSession() {
    var s = ui.session;
    if (!s) return;
    s.done = true;
    var correct = s.answers.filter(function (a) { return a.result === true; }).length;
    var wrong = s.answers.filter(function (a) { return a.result === false; }).length;
    store.sessions.push({
      date: todayStr(),
      at: new Date().toISOString(),
      scope: s.scope,
      scopeLabel: s.scopeLabel,
      total: s.queue.length,
      answered: s.answers.length,
      correct: correct,
      wrong: wrong,
      ratings: s.ratings.slice()
    });
    if (store.sessions.length > 30) store.sessions = store.sessions.slice(-30);
    save();
    render();
  }
  function renderCompletion(s) {
    var correct = s.answers.filter(function (a) { return a.result === true; }).length;
    var wrong = s.answers.filter(function (a) { return a.result === false; }).length;
    var answered = s.answers.length;
    var ratePct = answered ? Math.round(correct / answered * 100) : 0;
    var counts = { again: 0, hard: 0, good: 0, easy: 0 };
    s.ratings.forEach(function (r) { if (counts[r] != null) counts[r]++; });
    return '<div class="review-wrap"><div class="complete-card">' +
      '<div class="big">🎉</div>' +
      '<h1>这一轮完成了</h1>' +
      '<p>' + esc(s.scopeLabel) + ' · 共 ' + s.queue.length + ' 题 · 用时约 ' + Math.max(1, Math.round((Date.now() - s.startedAt) / 60000)) + ' 分钟</p>' +
      '<div class="complete-stats">' +
        '<div><b>' + answered + '</b><span>已作答</span></div>' +
        '<div><b style="color:var(--green)">' + correct + '</b><span>答对</span></div>' +
        '<div><b style="color:var(--red)">' + wrong + '</b><span>答错</span></div>' +
        '<div><b>' + ratePct + '%</b><span>本轮正确率</span></div>' +
      '</div>' +
      '<div class="legend" style="justify-content:center;margin-bottom:18px"><span>不会 ' + counts.again + '</span><span>模糊 ' + counts.hard + '</span><span>会 ' + counts.good + '</span><span>很熟 ' + counts.easy + '</span></div>' +
      '<div class="hero-actions" style="justify-content:center">' +
        '<button class="btn btn-primary btn-lg" data-action="restart-review">' + ICON.reset + '再来一轮</button>' +
        '<a class="btn btn-lg" href="#/stats">' + ICON.chart + '看学习数据</a>' +
        '<a class="btn btn-lg" href="#/">回首页</a>' +
      '</div>' +
    '</div></div>';
  }

  /* ---------------- papers ---------------- */
  var BANKS = DATA.bankPlatforms || [];
  function fmtClock(ms) {
    if (ms < 0) ms = 0;
    var total = Math.floor(ms / 1000);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var sec = total % 60;
    return (h ? pad(h) + ":" : "") + pad(m) + ":" + pad(sec);
  }
  function paperAllPool() { return QUESTIONS.concat(VARIANTS); }
  function paperPool(scope, type) {
    var pool = paperAllPool();
    if (scope === "all") {
      /* 全部 */
    } else if (scope === "weak") {
      pool = pool.filter(function (q) { return statusOf(q.id) === "new" || statusOf(q.id) === "weak"; });
    } else if (scope.indexOf("chapter:") === 0) {
      var ch = CHMAP[scope.slice(8)];
      pool = ch ? chapterQuestions(ch) : [];
    } else if (scope.indexOf("section:") === 0) {
      var sec = scope.slice(8);
      pool = pool.filter(function (q) { return q.sec === sec; });
    }
    if (type && type !== "all") pool = pool.filter(function (q) { return q.type === type; });
    return pool;
  }
  function paperWeight(q) {
    var st = statusOf(q.id);
    var w = st === "new" ? 4 : st === "weak" ? 5 : st === "reviewing" ? 2 : 0.8;
    w += (q.importance || 2) * 1.4;
    var sec = SECMAP[q.sec];
    if (sec) w += Math.max(0, (90 - sec.stats.rate) / 12);
    var prog = store.progress[q.id];
    if (prog && (prog.wrong || 0) > (prog.correct || 0)) w += 2;
    if (q.status === "targeted") w += 1.2;
    return w + Math.random() * 2;
  }
  function weightedSample(pool, n) {
    if (n >= pool.length) return shuffle(pool);
    var bag = pool.map(function (q) { return { q: q, w: paperWeight(q) }; });
    var out = [];
    while (out.length < n && bag.length) {
      var total = 0;
      bag.forEach(function (x) { total += x.w; });
      var r = Math.random() * total;
      var idx = 0;
      for (var i = 0; i < bag.length; i++) {
        r -= bag[i].w;
        if (r <= 0) { idx = i; break; }
      }
      out.push(bag[idx].q);
      bag.splice(idx, 1);
    }
    if (n >= 5) {
      var hasVariant = out.some(function (q) { return q.status === "targeted"; });
      var variants = pool.filter(function (q) { return q.status === "targeted"; });
      if (!hasVariant && variants.length) out[out.length - 1] = variants[Math.floor(Math.random() * variants.length)];
    }
    return out;
  }
  function paperScopeTitle(scope) {
    if (scope === "weak") return "薄弱点攻坚卷";
    if (scope === "all") return "全科模拟卷";
    if (scope.indexOf("chapter:") === 0) {
      var ch = CHMAP[scope.slice(8)];
      return ch ? ch.title + " · 章节卷" : "章节卷";
    }
    if (scope.indexOf("section:") === 0) {
      var sec = SECMAP[scope.slice(8)];
      return sec ? sec.no + " · " + sec.short + " 专项卷" : "小节专项卷";
    }
    return "教育学练习卷";
  }
  function paperScopeLabel(scope) {
    if (scope === "weak") return "薄弱点优先";
    if (scope === "all") return "全部错题与变式题";
    if (scope.indexOf("chapter:") === 0) {
      var ch = CHMAP[scope.slice(8)];
      return ch ? ch.title : "本章";
    }
    if (scope.indexOf("section:") === 0) {
      var sec = SECMAP[scope.slice(8)];
      return sec ? sec.no + " · " + sec.short : "本节";
    }
    return "自定义";
  }
  function paperFocusKps(pool, limit) {
    var map = {};
    pool.forEach(function (q) { map[q.kp] = (map[q.kp] || 0) + 1; });
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, limit || 4);
  }
  function paperSetupLabel() {
    var setup = ui.paperSetup;
    var typeTxt = setup.type === "all" ? "" : " · " + setup.type + "专练";
    return paperScopeTitle(setup.scope) + typeTxt;
  }
  function startPaper(overrides) {
    var setup = Object.assign({}, ui.paperSetup, overrides || {});
    ui.paperSetup = setup;
    var pool = paperPool(setup.scope, setup.type);
    if (!pool.length) {
      toast("这个范围里没有题，换个范围或题型试试。");
      return;
    }
    var count = setup.count === "all" ? pool.length : Math.min(Number(setup.count), pool.length);
    var picked = weightedSample(pool, count);
    var order = {};
    SECTIONS.forEach(function (sec, i) { order[sec.id] = i; });
    picked.sort(function (a, b) {
      if (a.sec !== b.sec) return (order[a.sec] || 0) - (order[b.sec] || 0);
      return (a.no || 0) - (b.no || 0);
    });
    var items = picked.map(function (q) {
      return { qid: q.id, selected: q.type === "多选" ? [] : "", result: null };
    });
    var paper = {
      id: "paper-" + Date.now(),
      title: paperScopeTitle(setup.scope) + (setup.type !== "all" ? " · " + setup.type + "专练" : ""),
      scope: setup.scope,
      type: setup.type,
      minutes: Number(setup.minutes) || 0,
      setup: setup,
      items: items,
      total: items.length,
      createdAt: new Date().toISOString(),
      startedAt: Date.now(),
      elapsedMs: 0,
      endsAt: Number(setup.minutes) > 0 ? Date.now() + Number(setup.minutes) * 60000 : 0,
      submitted: false
    };
    ui.paper = paper;
    store.paperDraft = paper;
    save();
    go("#/paper/session");
  }
  function paperAnswered(item) {
    if (Array.isArray(item.selected)) return item.selected.length > 0;
    return String(item.selected == null ? "" : item.selected).trim() !== "";
  }
  function paperAnswerText(item) {
    if (!paperAnswered(item)) return "未作答";
    if (Array.isArray(item.selected)) return item.selected.join("");
    var q = PMAP[item.qid];
    if (q && q.type === "判断") return normalizeJudge(item.selected) === "T" ? "√（正确）" : "×（错误）";
    return String(item.selected);
  }
  function paperSelected(item, letter) {
    if (Array.isArray(item.selected)) return item.selected.indexOf(letter) >= 0;
    return item.selected === letter;
  }
  function renderPapers(params) {
    var setup = ui.paperSetup;
    if (params) {
      var pkey = params.toString();
      if (pkey && pkey !== ui._paperParamKey) {
        ui._paperParamKey = pkey;
        var ps = params.get("scope");
        if (ps) setup.scope = ps;
      }
    }
    var pool = paperPool(setup.scope, setup.type);
    var focus = paperFocusKps(pool, 5);
    var allCount = paperAllPool().length;

    var scopeOptions = '<optgroup label="智能范围"><option value="weak"' + (setup.scope === "weak" ? " selected" : "") + '>薄弱点优先（推荐）</option><option value="all"' + (setup.scope === "all" ? " selected" : "") + '>全部错题 + 变式题</option></optgroup>' +
      '<optgroup label="按章">' + CHAPTERS.map(function (ch) {
        return '<option value="chapter:' + ch.id + '"' + (setup.scope === "chapter:" + ch.id ? " selected" : "") + '>' + esc(ch.title) + '</option>';
      }).join("") + '</optgroup>' +
      '<optgroup label="按节">' + SECTIONS.map(function (sec) {
        return '<option value="section:' + sec.id + '"' + (setup.scope === "section:" + sec.id ? " selected" : "") + '>' + esc(sec.no) + ' · ' + esc(sec.short) + '</option>';
      }).join("") + '</optgroup>';
    var typeOptions = [["all", "全部题型"], ["单选", "单选"], ["多选", "多选"], ["判断", "判断"], ["填空", "填空"]].map(function (x) {
      return '<option value="' + x[0] + '"' + (setup.type === x[0] ? " selected" : "") + '>' + x[1] + '</option>';
    }).join("");
    var countOptions = [10, 20, 30].map(function (n) {
      return '<option value="' + n + '"' + (String(setup.count) === String(n) ? " selected" : "") + '>' + n + ' 题</option>';
    }).join("") + '<option value="all"' + (setup.count === "all" ? " selected" : "") + '>全部 ' + pool.length + ' 题</option>';
    var timeOptions = [[0, "不限时"], [15, "15 分钟"], [30, "30 分钟"], [45, "45 分钟"], [60, "60 分钟"]].map(function (x) {
      return '<option value="' + x[0] + '"' + (String(setup.minutes) === String(x[0]) ? " selected" : "") + '>' + x[1] + '</option>';
    }).join("");

    var draft = store.paperDraft && !store.paperDraft.submitted ? store.paperDraft : null;
    var draftHtml = draft ? '<div class="paper-draft"><div><b>有一份没做完的卷子</b><span>' + esc(draft.title) + ' · 已答 ' + draft.items.filter(paperAnswered).length + ' / ' + draft.items.length + ' 题</span></div><div class="head-actions"><button class="btn btn-primary btn-sm" data-action="paper-resume">继续答题</button><button class="btn btn-sm" data-action="paper-discard">放弃</button></div></div>' : "";
    var last = store.lastPaper && store.lastPaper.submitted ? store.lastPaper : null;
    var lastHtml = last ? '<div class="paper-last"><div><b>上次试卷：' + esc(last.title) + '</b><span>得分率 ' + last.rate + '% · 答对 ' + last.correct + ' / ' + last.total + ' · ' + (last.autoSubmitted ? '自动交卷' : '手动交卷') + '</span></div><a class="btn btn-sm" href="#/paper/session">看结果 / 错题</a></div>' : "";

    var presets = [
      { title: "薄弱点攻坚卷", desc: "按薄弱度加权抽 20 题，30 分钟", scope: "weak", type: "all", count: 20, minutes: 30, tag: "推荐" },
      { title: "10 分钟速测", desc: "10 题快测，专抓手感", scope: "weak", type: "all", count: 10, minutes: 10, tag: "碎片时间" },
      { title: "判断题专练", desc: "15 道判断，练概念边界", scope: "weak", type: "判断", count: 15, minutes: 15, tag: "易错" },
      { title: "全科模拟卷", desc: "30 题，45 分钟，接近考试节奏", scope: "all", type: "all", count: 30, minutes: 45, tag: "模考" }
    ];
    var presetHtml = presets.map(function (x) {
      return '<button class="paper-preset" data-action="paper-preset" data-scope="' + x.scope + '" data-type="' + x.type + '" data-count="' + x.count + '" data-minutes="' + x.minutes + '">' +
        '<span class="pp-tag">' + esc(x.tag) + '</span><b>' + esc(x.title) + '</b><p>' + esc(x.desc) + '</p><span class="pp-go">' + ICON.play + '开始</span></button>';
    }).join("");

    var history = store.papers.slice(0, 8);
    var historyHtml = history.length ? '<div class="table-wrap"><table class="data-table paper-history"><thead><tr><th>日期</th><th>试卷</th><th>得分率</th><th>答对</th><th>用时</th></tr></thead><tbody>' + history.map(function (x) {
      return '<tr><td>' + shortDate((x.date || "").slice(0, 10)) + '</td><td><b>' + esc(x.title) + '</b></td><td><b style="color:' + (x.rate >= 80 ? "var(--green)" : x.rate >= 60 ? "var(--amber)" : "var(--red)") + '">' + x.rate + '%</b></td><td>' + x.correct + ' / ' + x.total + '</td><td>' + (x.minutes ? x.minutes + " 分" : "—") + '</td></tr>';
    }).join("") + '</tbody></table></div>' : '<div class="empty small-empty"><div class="icon">📄</div><h3>还没有试卷记录</h3><p>先组一套薄弱点攻坚卷。</p></div>';

    var weakMap = {};
    pool.forEach(function (q) { weakMap[q.kp] = (weakMap[q.kp] || 0) + 1; });
    var weakKps = Object.keys(weakMap).sort(function (a, b) { return weakMap[b] - weakMap[a]; }).slice(0, 4).map(function (kp) { return { kp: kp, count: weakMap[kp] }; });
    var bankHtml = renderBankLinks(weakKps, true);

    return '<div class="page-head"><div><h1>刷卷子</h1><p>按薄弱点加权组卷，计时答题，交卷后自动出分、定位漏洞，再给你题库加练入口。</p></div><div class="head-actions"><a class="btn" href="#/sections">' + ICON.book + '回分章错题</a><a class="btn btn-primary" href="#/review">' + ICON.play + '错题复习</a></div></div>' +
      draftHtml + lastHtml +
      '<div class="paper-layout">' +
        '<div class="paper-main">' +
          '<div class="card paper-builder">' +
            '<div class="pb-head"><div><h2>智能组卷</h2><p>题库 ' + allCount + ' 题（' + QUESTIONS.length + ' 条错题记录 + ' + VARIANTS.length + ' 道靶向变式），按掌握度、重要度和章节正确率加权抽题。</p></div><span class="pb-badge">' + ICON.target + '薄弱点优先</span></div>' +
            '<div class="pb-grid">' +
              '<div class="field"><label>范围</label><select class="select" data-paper-scope>' + scopeOptions + '</select></div>' +
              '<div class="field"><label>题型</label><select class="select" data-paper-type>' + typeOptions + '</select></div>' +
              '<div class="field"><label>题量</label><select class="select" data-paper-count>' + countOptions + '</select></div>' +
              '<div class="field"><label>时间</label><select class="select" data-paper-minutes>' + timeOptions + '</select></div>' +
            '</div>' +
            '<div class="pb-focus"><b>本卷会优先抽：</b>' + (focus.length ? focus.map(function (k) { return '<span class="tag">' + esc(k) + '</span>'; }).join("") : '<span class="muted small">暂无</span>') + '</div>' +
            '<div class="pb-foot"><span class="muted small">当前范围 ' + pool.length + ' 题 · 生成后开始计时，答案自动暂存在本机。</span><button class="btn btn-primary btn-lg" data-action="start-paper">' + ICON.paper + '生成试卷</button></div>' +
          '</div>' +
          '<div class="section-block"><div class="section-block-head"><h2><span class="dot"></span>直接开卷</h2><span class="muted small">不想调参数就点这里</span></div><div class="preset-grid">' + presetHtml + '</div></div>' +
          '<div class="card"><div class="section-block-head"><h2 style="font-size:17px">最近试卷</h2><span class="muted small">只保留最近 30 份</span></div>' + historyHtml + '</div>' +
        '</div>' +
        '<aside class="paper-side">' +
          '<div class="card bank-card"><div class="section-block-head"><h2 style="font-size:16px">题库加练</h2><span class="badge badge-topic">外部</span></div><p class="muted small">点平台名，会带着你的薄弱点去对应题库搜索同类题。题库内容在站外打开，不影响本机进度。</p>' + bankHtml +
            '<div class="bank-custom"><b>自定义搜题</b><input id="bankQuery" placeholder="输入知识点 / 人物，如：孔子"><div class="bank-custom-row"><select id="bankPlatform" class="select">' + BANKS.map(function (b) { return '<option value="' + b.id + '">' + esc(b.name) + '</option>'; }).join("") + '</select><button class="btn btn-sm btn-primary" data-action="bank-search">去搜</button></div></div>' +
          '</div>' +
          '<div class="card"><h2 style="font-size:16px">组卷规则</h2><ul class="rule-list"><li>未复习、薄弱题权重最高；已掌握题只少量出现。</li><li>重要度 3 的题优先，低正确率章节加权。</li><li>每套卷至少混入一道靶向变式题。</li><li>交卷后答错题自动回到今日复习。</li></ul></div>' +
        '</aside>' +
      '</div>';
  }

  function renderPaperSession() {
    var p = ui.paper || (store.paperDraft && !store.paperDraft.submitted ? store.paperDraft : null) || (store.lastPaper && store.lastPaper.submitted ? store.lastPaper : null);
    if (!p) {
      return '<div class="empty"><div class="icon">📄</div><h3>没有进行中的试卷</h3><p>去组一套卷子吧。</p><p style="margin-top:12px"><a class="btn btn-primary" href="#/papers">去刷卷子</a></p></div>';
    }
    ui.paper = p;
    if (p.submitted) return renderPaperResult(p);
    if (p.endsAt && Date.now() >= p.endsAt) {
      setTimeout(function () { submitPaper(true); }, 50);
    }
    var answered = p.items.filter(paperAnswered).length;
    var timerText = p.endsAt ? fmtClock(p.endsAt - Date.now()) : "不限时";
    var qHtml = p.items.map(function (item, i) { return renderPaperQuestion(item, i); }).join("");
    var sheet = p.items.map(function (item, i) {
      var cls = paperAnswered(item) ? "answered" : "";
      return '<button class="sheet-num ' + cls + '" data-action="paper-jump" data-qid="' + item.qid + '">' + (i + 1) + '</button>';
    }).join("");

    return '<div class="exam-head no-print">' +
        '<div class="exam-title"><div class="eyebrow">' + esc(paperScopeLabel(p.scope)) + ' · 计时答题</div><h1>' + esc(p.title) + '</h1><p>' + p.total + ' 题 · 满分 ' + p.total + ' 分 · ' + (p.minutes ? p.minutes + ' 分钟' : "不限时") + ' · 已答 ' + answered + ' / ' + p.total + '</p></div>' +
        '<div class="exam-clock" id="paperTimer">' + timerText + '</div>' +
        '<div class="exam-actions"><button class="btn btn-sm" data-action="paper-print">' + ICON.print + '打印</button><button class="btn btn-coral btn-sm" data-action="paper-submit">' + ICON.check + '交卷</button></div>' +
      '</div>' +
      '<div class="exam-layout">' +
        '<div class="exam-paper">' + qHtml + '</div>' +
        '<aside class="exam-side no-print">' +
          '<div class="answer-sheet"><h3>答题卡</h3><div class="sheet-grid">' + sheet + '</div><div class="sheet-legend"><span><i class="dot answered"></i>已答</span><span><i class="dot"></i>未答</span></div><button class="btn btn-primary btn-block" data-action="paper-submit">交卷并出分</button><button class="btn btn-block btn-sm" style="margin-top:6px" data-action="paper-exit">保存并退出</button><p class="muted tiny">答案实时暂存在本机，刷新页面不会丢。</p></div>' +
        '</aside>' +
      '</div>';
  }

  function renderPaperQuestion(item, i) {
    var q = PMAP[item.qid];
    if (!q) return "";
    var options = "";
    if (q.type === "判断") {
      options = '<div class="judge-row">' +
        '<button class="option judge-btn ' + (item.selected === "T" ? "selected" : "") + '" data-action="paper-select" data-qid="' + q.id + '" data-value="T"><span class="letter">√</span><span class="opt-text">正确</span></button>' +
        '<button class="option judge-btn ' + (item.selected === "F" ? "selected" : "") + '" data-action="paper-select" data-qid="' + q.id + '" data-value="F"><span class="letter">×</span><span class="opt-text">错误</span></button>' +
      '</div>';
    } else if (q.type === "填空" || !q.options.length) {
      options = '<input class="fill-input" data-paper-fill="' + q.id + '" placeholder="填写答案…" value="' + esc(item.selected || "") + '">';
    } else {
      options = '<div class="review-options">' + q.options.map(function (o) {
        var letter = optionLetter(o);
        return '<button class="option ' + (paperSelected(item, letter) ? "selected" : "") + '" data-action="paper-select" data-qid="' + q.id + '" data-value="' + letter + '"><span class="letter">' + esc(letter) + '</span><span class="opt-text">' + esc(optionText(o)) + '</span></button>';
      }).join("") + '</div>' + (q.type === "多选" ? '<p class="muted tiny" style="margin:8px 0 0">多选题：选全所有正确选项。</p>' : "");
    }
    return '<section class="paper-q" id="pq-' + q.id + '">' +
      '<div class="pq-head"><span class="pq-no">' + (i + 1) + '</span><span class="badge badge-type" data-type="' + esc(q.type) + '">' + esc(q.type) + '</span><span class="badge badge-kp">' + esc(q.kp) + '</span>' + (q.status === "targeted" ? '<span class="badge badge-hot">变式</span>' : "") + '<span class="spacer"></span><span class="pq-score">1 分</span></div>' +
      '<div class="pq-stem">' + esc(q.stem) + '</div>' +
      options +
    '</section>';
  }

  function submitPaper(auto) {
    var p = ui.paper;
    if (!p || p.submitted || p._grading) return;
    p._grading = true;
    p.items.forEach(function (item) {
      var el = document.querySelector('[data-paper-fill="' + item.qid + '"]');
      if (el) item.selected = el.value.trim();
    });
    var correct = 0, wrong = 0, blank = 0, self = 0;
    p.items.forEach(function (item) {
      var q = PMAP[item.qid];
      if (!paperAnswered(item)) { item.result = null; item.blank = true; blank++; return; }
      var r = checkAnswer(q, item.selected);
      if (q.type === "填空") {
        var n1 = String(item.selected || "").replace(/\s+/g, "").toLowerCase();
        var n2 = String(q.answer || "").replace(/\s+/g, "").toLowerCase();
        r = n1 && n1 === n2 ? true : null;
      }
      item.result = r;
      if (r === true) correct++;
      else if (r === false) wrong++;
      else self++;
    });
    p.correct = correct;
    p.wrong = wrong;
    p.blank = blank;
    p.self = self;
    p.total = p.items.length;
    p.score = correct;
    p.rate = p.total ? Math.round(correct / p.total * 1000) / 10 : 0;
    p.submitted = true;
    p.submittedAt = Date.now();
    var elapsed = (p.elapsedMs || 0) + (p.startedAt ? p.submittedAt - p.startedAt : 0);
    p.timeUsed = p.endsAt ? Math.min(p.minutes * 60000, elapsed) : elapsed;
    p.autoSubmitted = !!auto;

    p.items.forEach(function (item) {
      var q = PMAP[item.qid];
      if (!q) return;
      var prog = ensure(q.id);
      prog.history.push({ date: todayStr(), type: "paper", result: item.result });
      if (item.result === false) {
        prog.level = Math.max(1, Math.min(prog.level || 0, 2));
        prog.reviews = Math.max(1, prog.reviews || 0);
        prog.due = todayStr();
      }
    });
    store.papers.unshift({
      id: p.id, date: todayStr(), at: new Date().toISOString(), title: p.title,
      scope: p.scope, type: p.type, total: p.total, correct: p.correct, wrong: p.wrong,
      blank: p.blank, self: p.self, rate: p.rate, minutes: Math.max(1, Math.round(p.timeUsed / 60000)),
      autoSubmitted: p.autoSubmitted
    });
    if (store.papers.length > 30) store.papers = store.papers.slice(0, 30);
    store.paperDraft = null;
    store.lastPaper = p;
    save();
    render();
    toast(auto ? "时间到，已自动交卷" : "已交卷，看看错在哪");
  }

  function paperTypeStats(p) {
    var map = {};
    p.items.forEach(function (item) {
      var q = PMAP[item.qid];
      if (!q) return;
      if (!map[q.type]) map[q.type] = { type: q.type, total: 0, correct: 0 };
      map[q.type].total++;
      if (item.result === true) map[q.type].correct++;
    });
    return Object.keys(map).map(function (k) {
      var x = map[k];
      x.rate = x.total ? Math.round(x.correct / x.total * 1000) / 10 : 0;
      return x;
    });
  }
  function renderPaperResult(p) {
    var typeStats = paperTypeStats(p);
    var wrongKpMap = {};
    p.items.forEach(function (item) {
      if (item.result !== false) return;
      var q = PMAP[item.qid];
      if (!q) return;
      if (!wrongKpMap[q.kp]) wrongKpMap[q.kp] = { kp: q.kp, count: 0 };
      wrongKpMap[q.kp].count++;
    });
    var wrongKps = Object.keys(wrongKpMap).map(function (k) { return wrongKpMap[k]; }).sort(function (a, b) { return b.count - a.count; });
    var focusKps = wrongKps.length ? wrongKps.slice(0, 6) : paperFocusKps(p.items.map(function (x) { return PMAP[x.qid]; }), 4).map(function (k) { return { kp: k, count: 0 }; });
    var reviewRows = p.items.map(function (item, i) {
      var q = PMAP[item.qid];
      if (!q) return "";
      var cls = item.result === true ? "correct" : item.result === false ? "wrong" : "unknown";
      var label = item.result === true ? "正确" : item.result === false ? "错误" : (paperAnswered(item) ? "待自评" : "未作答");
      var topics = q.topicIds.map(function (id) { return TOPICMAP[id]; }).filter(Boolean).map(function (t) {
        return '<a class="topic-link" href="#/topic/' + t.id + '">' + ICON.layers + esc(t.title.split("：")[0]) + '</a>';
      }).join("");
      return '<details class="paper-review ' + cls + '"' + (item.result === false ? " open" : "") + '>' +
        '<summary><span class="pr-no">' + (i + 1) + '</span><span class="pr-stem">' + esc(q.stem) + '</span><span class="badge badge-' + (item.result === true ? "mastered" : item.result === false ? "weak" : "new") + '">' + label + '</span></summary>' +
        '<div class="pr-body"><div class="answer-row"><span class="mine">你的答案：<b>' + esc(paperAnswerText(item)) + '</b></span><span class="right">正确答案：<b>' + esc(q.answer) + '</b></span></div>' +
          '<div class="block"><h4>解析</h4><p>' + nl2br(q.analysis) + '</p></div>' +
          (q.tip ? '<div class="block tip"><h4>易错提醒</h4><p>' + nl2br(q.tip) + '</p></div>' : '') +
          (topics ? '<div class="topic-links">' + topics + '</div>' : "") +
        '</div></details>';
    }).join("");
    var typeRows = typeStats.map(function (t) {
      return '<tr><td><b>' + esc(t.type) + '</b></td><td>' + t.total + '</td><td>' + t.correct + '</td><td><div class="mini-bar ' + (t.rate < 60 ? "bad" : t.rate < 80 ? "warn" : "") + '"><i style="width:' + t.rate + '%"></i></div></td><td>' + t.rate + '%</td></tr>';
    }).join("");
    var ringCls = p.rate >= 80 ? "" : p.rate >= 60 ? "amber" : "red";
    var reviewCount = p.items.filter(function (it) { return it.result !== true; }).length;
    var bankHtml = renderBankLinks(focusKps, false);

    return '<div class="page-head"><div><div class="eyebrow" style="color:var(--brand-2)">试卷结果 · ' + esc(paperScopeLabel(p.scope)) + '</div><h1>' + esc(p.title) + '</h1><p>' + p.total + ' 题 · ' + (p.autoSubmitted ? "时间到自动交卷" : "手动交卷") + ' · 用时 ' + Math.max(1, Math.round(p.timeUsed / 60000)) + ' 分钟</p></div><div class="head-actions"><button class="btn" data-action="paper-retry">' + ICON.reset + '再组一卷</button><a class="btn btn-primary" href="#/papers">' + ICON.paper + '回刷卷子</a></div></div>' +
      '<div class="paper-result-hero">' +
        '<div class="ring result-ring ' + ringCls + '" style="--p:' + p.rate + '"><span>' + p.rate + '%</span></div>' +
        '<div class="prh-main"><div class="eyebrow">得分率</div><h2>' + (p.rate >= 80 ? "这套卷子稳了。" : p.rate >= 60 ? "有漏洞，但能补。" : "先回炉，再重做。") + '</h2><p>答对 ' + p.correct + ' 题 · 答错 ' + p.wrong + ' 题 · 未答 ' + p.blank + ' 题' + (p.self ? ' · 待自评 ' + p.self + ' 题' : '') + '</p><div class="hero-actions"><button class="btn btn-primary" data-action="paper-review-wrong"' + (reviewCount ? "" : " disabled") + '>' + ICON.play + '回炉重做（' + reviewCount + '）</button><button class="btn" data-action="paper-print">' + ICON.print + '打印结果</button></div></div>' +
        '<div class="prh-side"><div class="mini-stat"><b>' + p.score + '</b><span>得分 / ' + p.total + '</span></div><div class="mini-stat"><b>' + Math.max(1, Math.round(p.timeUsed / 60000)) + '</b><span>用时（分钟）</span></div></div>' +
      '</div>' +
      '<div class="paper-layout">' +
        '<div class="paper-main">' +
          '<div class="card"><div class="section-block-head"><h2 style="font-size:17px">按题型看</h2><span class="muted small">先补正确率最低的题型</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>题型</th><th>题数</th><th>答对</th><th>正确率</th><th></th></tr></thead><tbody>' + typeRows + '</tbody></table></div></div>' +
          '<div class="section-block"><div class="section-block-head"><h2><span class="dot"></span>逐题回顾</h2><span class="muted small">错题默认展开，答对的收起</span></div><div class="paper-review-list">' + reviewRows + '</div></div>' +
        '</div>' +
        '<aside class="paper-side">' +
          '<div class="card bank-card"><div class="section-block-head"><h2 style="font-size:16px">这套卷暴露的薄弱点</h2></div>' +
            (wrongKps.length ? '<div class="tag-cloud">' + wrongKps.map(function (x) { return '<span class="tag">' + esc(x.kp) + (x.count > 1 ? ' ×' + x.count : '') + '</span>'; }).join("") + '</div>' : '<p class="muted small">没有答错题，去题库找同知识点拔高题。</p>') +
            '<h3 style="font-size:14px;margin-top:16px">去题库搜同类题</h3>' + bankHtml +
          '</div>' +
          '<div class="card"><h2 style="font-size:16px">下一步</h2><ol class="strategy-list"><li>先点“错题回炉”，把答错题按间隔重复过一遍。</li><li>再到题库搜同一知识点，做 5–10 道同类题。</li><li>明天重做本卷，目标正确率 90% 以上。</li></ol></div>' +
        '</aside>' +
      '</div>';
  }

  function bankUrl(platform, kp) {
    var q = (platform.site ? "site:" + platform.site + " " : "") + kp + " 教师招聘 教育学 单选题 答案";
    return platform.engine + encodeURIComponent(q);
  }
  function renderBankLinks(kps, compact) {
    if (!kps || !kps.length) return '<p class="muted small">暂无薄弱点。</p>';
    var list = kps.map(function (x) {
      var kp = typeof x === "string" ? x : x.kp;
      var count = typeof x === "string" ? 0 : x.count;
      var links = BANKS.slice(0, compact ? 5 : 8).map(function (b) {
        return '<a class="bank-link" href="' + bankUrl(b, kp) + '" target="_blank" rel="noopener noreferrer" title="' + esc(b.desc || b.name) + '">' + esc(b.name) + '</a>';
      }).join("");
      return '<div class="bank-kp"><div class="bank-kp-head"><b>' + esc(kp) + '</b>' + (count ? '<span>' + count + ' 道错题</span>' : '') + '</div><div class="bank-links">' + links + '</div></div>';
    }).join("");
    return '<div class="bank-list">' + list + '</div>';
  }

  /* ---------------- stats ---------------- */

  function aggregateTypes() {
    var map = {};
    SECTIONS.forEach(function (s) {
      s.diagnosis.types.forEach(function (t) {
        if (!map[t.name]) map[t.name] = { name: t.name, total: 0, correct: 0, wrong: 0 };
        map[t.name].total += t.total;
        map[t.name].correct += t.correct;
        map[t.name].wrong += t.wrong;
      });
    });
    return Object.keys(map).map(function (k) {
      var x = map[k];
      x.rate = x.total ? Math.round(x.correct / x.total * 1000) / 10 : 0;
      return x;
    }).sort(function (a, b) { return b.total - a.total; });
  }
  function last14Days() {
    var out = [];
    for (var i = 13; i >= 0; i--) {
      var d = addDays(todayStr(), -i);
      out.push({ date: d, label: shortDate(d), count: store.activity[d] || 0 });
    }
    return out;
  }
  function renderStats() {
    var counts = statusCounts();
    var total = TOTAL;
    var pct = Math.round(counts.mastered / total * 100);
    var types = aggregateTypes();
    var kps = kpStats().slice(0, 12);
    var activity = last14Days();
    var maxAct = Math.max.apply(null, activity.map(function (x) { return x.count; }).concat([1]));
    var totalReviews = Object.keys(store.activity).reduce(function (a, k) { return a + store.activity[k]; }, 0);

    var stack = '<div class="stackbar">' +
      '<i class="s-new" style="width:' + (counts["new"] / total * 100) + '%"></i>' +
      '<i class="s-weak" style="width:' + (counts.weak / total * 100) + '%"></i>' +
      '<i class="s-reviewing" style="width:' + (counts.reviewing / total * 100) + '%"></i>' +
      '<i class="s-mastered" style="width:' + (counts.mastered / total * 100) + '%"></i>' +
    '</div>';

    var sectionRows = SECTIONS.map(function (s) {
      var ids = QUESTIONS.filter(function (q) { return q.sec === s.id; }).map(function (q) { return q.id; });
      var c = statusCounts(ids);
      var p = Math.round(c.mastered / ids.length * 100);
      return '<div style="margin:12px 0"><div class="progress-meta"><span><b>' + esc(s.no) + ' · ' + esc(s.short) + '</b></span><span>已掌握 ' + c.mastered + '/' + ids.length + ' · ' + p + '%</span></div><div class="progress-track"><span style="width:' + p + '%"></span></div></div>';
    }).join("");

    var typeRows = types.map(function (t) {
      var cls = t.rate < 60 ? "bad" : t.rate < 80 ? "warn" : "";
      return '<tr><td><b>' + esc(t.name) + '</b></td><td>' + t.total + '</td><td>' + t.correct + '</td><td>' + t.wrong + '</td><td><div class="mini-bar ' + cls + '"><i style="width:' + t.rate + '%"></i></div></td><td>' + t.rate + '%</td></tr>';
    }).join("");

    var kpRows = kps.map(function (x, i) {
      var p = Math.round(x.mastered / x.count * 100);
      var t = x.topicIds.length ? TOPICMAP[x.topicIds[0]] : null;
      var href = t ? "#/topic/" + t.id : "#/section/" + x.secs[0];
      return '<a class="weak-item" href="' + href + '"><span class="weak-rank">' + (i + 1) + '</span><span class="weak-body"><b>' + esc(x.kp) + '</b><span>' + x.count + ' 道错题 · 平均等级 ' + (Math.round(x.avg * 10) / 10) + '</span><span class="weak-bar"><i style="width:' + p + '%"></i></span></span><span class="weak-score">' + p + '%</span></a>';
    }).join("");

    var actHtml = activity.map(function (x) {
      var h = Math.max(2, Math.round(x.count / maxAct * 100));
      return '<div class="activity-col"><span class="val">' + (x.count || "") + '</span><div class="bar ' + (x.count ? "has" : "") + '" style="height:' + h + '%"></div><span class="lab">' + x.label + '</span></div>';
    }).join("");

    return '<div class="page-head"><div><h1>学习数据</h1><p>掌握度、题型正确率、薄弱知识点和最近 14 天的复习量。</p></div><div class="head-actions"><a class="btn btn-primary" href="#/review">' + ICON.play + '继续复习</a></div></div>' +
      '<div class="stats-grid">' +
        '<div class="stat-card green"><div class="lab">已掌握</div><div class="num">' + counts.mastered + '</div><div class="sub">' + pct + '% 的错题</div></div>' +
        '<div class="stat-card red"><div class="lab">仍薄弱</div><div class="num">' + counts.weak + '</div><div class="sub">未复习 + 薄弱</div></div>' +
        '<div class="stat-card amber"><div class="lab">巩固中</div><div class="num">' + counts.reviewing + '</div><div class="sub">已复习 1–2 次</div></div>' +
        '<div class="stat-card ink"><div class="lab">累计复习</div><div class="num">' + totalReviews + '</div><div class="sub">次自评</div></div>' +
      '</div>' +
      '<div class="stats-two">' +
        '<div class="card"><h2>掌握度分布</h2>' + stack + '<div class="legend"><span><i style="background:#c9c3b4"></i>未复习 ' + counts["new"] + '</span><span><i style="background:#e07a63"></i>薄弱 ' + counts.weak + '</span><span><i style="background:#e0a83e"></i>巩固中 ' + counts.reviewing + '</span><span><i style="background:#2f9e68"></i>已掌握 ' + counts.mastered + '</span></div>' +
          '<h3 style="margin-top:18px">分节掌握度</h3>' + sectionRows +
        '</div>' +
        '<div class="card"><h2>按题型正确率</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>题型</th><th>题量</th><th>正确</th><th>错误</th><th>正确率</th><th></th></tr></thead><tbody>' + typeRows + '</tbody></table></div>' +
          '<h3 style="margin-top:18px">最近 14 天复习量</h3><div class="activity-chart">' + actHtml + '</div><p class="muted tiny">柱高代表当天完成自评的题数。</p>' +
        '</div>' +
      '</div>' +
      '<div class="card" style="margin-top:16px"><h2>薄弱知识点排行</h2><p class="muted small">按错题数量、平均掌握等级、未复习数量综合排序。</p><div class="weak-list">' + (kpRows || '<p class="muted">暂无。</p>') + '</div></div>' +
      '<div class="card" style="margin-top:16px"><h2>数据管理</h2><p class="muted small">进度保存在本机浏览器。换电脑、换浏览器或清理缓存前，先导出备份。</p><div class="data-actions"><button class="btn btn-soft" data-action="export">' + ICON.download + '导出进度</button><button class="btn" data-action="import">' + ICON.upload + '导入进度</button><button class="btn btn-danger" data-action="reset">' + ICON.reset + '重置进度</button></div><input type="file" id="importFile" accept=".json,application/json" class="hidden"></div>';
  }

  /* ---------------- bookmarks ---------------- */
  function renderBookmarks() {
    var list = QUESTIONS.filter(function (q) { return store.progress[q.id] && store.progress[q.id].starred; });
    return '<div class="page-head"><div><h1>收藏夹</h1><p>你标星的题。适合考前最后过一遍。</p></div><div class="head-actions"><a class="btn btn-primary" href="#/review?scope=bookmarks&count=10">' + ICON.play + '复习收藏题</a></div></div>' +
      (list.length ? '<div class="q-list">' + list.map(function (q) { return renderQCard(q); }).join("") + '</div>' :
        '<div class="empty"><div class="icon">⭐</div><h3>还没有收藏</h3><p>在错题卡片右上角点星标，就会出现在这里。</p></div>');
  }

  /* ---------------- search ---------------- */
  function searchAll(query) {
    var q = String(query || "").trim().toLowerCase();
    if (!q) return { questions: [], topics: [] };
    var qs = QUESTIONS.filter(function (x) {
      var hay = [x.stem, x.kp, x.analysis, x.tip, x.errorType, x.mine, x.answer, x.options.join(" ")].join(" ").toLowerCase();
      return hay.indexOf(q) >= 0;
    }).slice(0, 40);
    var ts = TOPICS.filter(function (x) {
      var hay = [x.title, x.subtitle, x.oneLine, x.mnemonic, x.mnemonicExplain, x.exam].concat(
        x.core.map(function (c) { return c.h + " " + c.p; }),
        x.traps,
        x.compare ? x.compare.rows.map(function (r) { return r.join(" "); }) : []
      ).join(" ").toLowerCase();
      return hay.indexOf(q) >= 0;
    }).slice(0, 20);
    return { questions: qs, topics: ts };
  }
  function renderSearchPage(params) {
    var q = params.get("q") || "";
    ui.searchQuery = q;
    var res = searchAll(q);
    var resultHtml = "";
    if (q) {
      if (!res.questions.length && !res.topics.length) {
        resultHtml = '<div class="empty"><div class="icon">🔍</div><h3>没有找到“' + esc(q) + '”</h3><p>试试人物名、知识点名或题干关键词。</p></div>';
      } else {
        if (res.questions.length) {
          resultHtml += '<div class="search-group"><h2>错题 <span class="count">' + res.questions.length + '</span></h2>' + res.questions.map(function (x) {
            return '<a class="result-item" href="#/question/' + x.id + '"><b>Q' + pad(x.no) + ' · ' + esc(x.stem) + '</b><span>' + esc(SECMAP[x.sec].no) + ' · ' + esc(x.kp) + ' · 正确答案 ' + esc(x.answer) + '</span></a>';
          }).join("") + '</div>';
        }
        if (res.topics.length) {
          resultHtml += '<div class="search-group"><h2>知识专题 <span class="count">' + res.topics.length + '</span></h2>' + res.topics.map(function (x) {
            return '<a class="result-item" href="#/topic/' + x.id + '"><b>' + esc(x.title) + '</b><span>' + esc(x.subtitle) + '</span></a>';
          }).join("") + '</div>';
        }
      }
    } else {
      resultHtml = '<div class="empty"><div class="icon">🔍</div><h3>输入关键词开始搜索</h3><p>可以搜：孔子、教学相长、相对独立性、赫尔巴特、批判教育学……</p></div>';
    }
    return '<div class="page-head"><div><h1>搜索</h1><p>在 ' + TOTAL + ' 道错题和 ' + TOPICS.length + ' 个知识专题里查找。</p></div></div>' +
      '<form class="search-page-form" data-search-form><input id="searchPageInput" type="search" placeholder="搜索题目、知识点、人物…" value="' + esc(q) + '" autocomplete="off"><button class="btn btn-primary" type="submit">' + ICON.search + '搜索</button></form>' +
      resultHtml;
  }
  function updateSearchDropdown() {
    var input = document.getElementById("globalSearch");
    var box = document.getElementById("searchResults");
    if (!input || !box) return;
    var q = input.value.trim();
    ui.searchQuery = q;
    if (!q) { box.classList.remove("show"); box.innerHTML = ""; return; }
    var res = searchAll(q);
    var items = [];
    res.questions.slice(0, 6).forEach(function (x) {
      items.push('<a class="search-result" href="#/question/' + x.id + '"><span class="badge badge-type sr-badge" data-type="' + esc(x.type) + '">' + esc(x.type) + '</span><span><b>Q' + pad(x.no) + ' · ' + esc(x.stem) + '</b><span>' + esc(x.kp) + '</span></span></a>');
    });
    res.topics.slice(0, 4).forEach(function (x) {
      items.push('<a class="search-result" href="#/topic/' + x.id + '"><span class="badge badge-topic sr-badge">专题</span><span><b>' + esc(x.title) + '</b><span>' + esc(x.subtitle) + '</span></span></a>');
    });
    if (!items.length) items.push('<div class="search-empty">没有找到“' + esc(q) + '”</div>');
    box.innerHTML = items.join("") + '<a class="search-result" href="#/search?q=' + encodeURIComponent(q) + '"><span class="badge badge-section sr-badge">全部</span><span><b>查看全部搜索结果</b><span>搜索“' + esc(q) + '”</span></span></a>';
    box.classList.add("show");
  }
  function hideSearch() {
    var box = document.getElementById("searchResults");
    if (box) box.classList.remove("show");
  }

  /* ---------------- help ---------------- */
  function renderHelp() {
    var changelog = (DATA.changelog || []).map(function (x) {
      return '<li><time>' + esc(x.date) + '</time>' + esc(x.text) + '</li>';
    }).join("");
    return '<div class="page-head"><div><h1>使用说明</h1><p>这个站怎么用、数据存在哪、后续怎么加新错题。</p></div><div class="head-actions"><a class="btn" href="#/print/1-1">' + ICON.print + '打印错题清单</a></div></div>' +
      '<div class="help-grid">' +
        '<div class="card"><h2>四步复习法</h2><ol class="step-list">' +
          '<li><b>先回忆，再看答案。</b>错题卡片默认收起解析，先在心里做一遍，再展开对照。</li>' +
          '<li><b>按章节补知识点。</b>每节都有“知识专题”，把错题背后的概念、口诀、易混点串起来。</li>' +
          '<li><b>用复习台自评。</b>选“今日到期”或“薄弱题”，答完按“不会 / 模糊 / 会 / 很熟”自评，系统自动排下次复习。</li>' +
          '<li><b>看数据找漏洞。</b>学习数据页会按知识点、题型、掌握度排序，告诉你先补哪里。</li>' +
          '<li><b>用试卷验收。</b>到“刷卷子”按薄弱点组卷，计时做完自动出分；答错题会自动回到今日复习。</li>' +
        '</ol></div>' +
        '<div class="card"><h2>复习节奏</h2><p class="small">建议每天 10–20 题，优先“今日到期”。间隔重复的节奏是：不会→明天；模糊→2 天后；会→按等级 4/7/15 天；很熟→跳两级。</p><p class="small">不要一次刷完所有错题。错题复习的目标是“下次遇到能讲出理由”，不是“今天看完”。</p><div class="callout green"><b>小建议：</b>每次复习先遮住答案，用嘴把考点讲一遍；讲不顺的题，直接点“模糊”。</div></div>' +
        '<div class="card"><h2>刷卷子怎么用</h2><p class="small">“刷卷子”有两条路：一是智能组卷，按掌握度、重要度和章节正确率加权抽题，薄弱点优先；二是直接开卷，选薄弱攻坚、速测、判断题专练或全科模拟。</p><p class="small">答题时答案自动暂存在本机，刷新不丢；交卷后按题型和知识点出分析，答错题自动回到今日复习。试卷结果页还会按薄弱点给出粉笔、中公、华图、菁优网等题库的定向搜索入口。</p><div class="callout"><b>注意：</b>站外题库需要登录或付费时，按各平台规则使用；本站只保存你自己的作答记录，不搬运题库内容。</div></div>' +
        '<div class="card"><h2>AI 助教怎么用</h2><p class="small">刷错题时点右上角或解析下方的 <b>✦ 问 AI 助教</b>。助教不会直接报答案，而是按“概念拆解 → 底层逻辑 → 费曼举例 → 自我辩论”四步，一次只问你 1–2 个问题。</p><p class="small">不知道怎么说时，点“我卡住了”；想跳步，点上面的“拆解概念 / 底层逻辑 / 举个例子 / 反驳我”。知识专题页也能从“问 AI 助教”进入。</p><div class="callout"><b>AI 怎么配：</b>在助教面板里点“AI 设置”填 OpenAI 兼容接口、模型和 Key；本地服务模式存电脑 <b>server/config.json</b>，纯静态模式只存本机浏览器。DeepSeek、通义、智谱、OpenAI 都可以。</div></div>' +
        '<div class="card"><h2>带背音频怎么用</h2><p class="small">左侧“带背音频”按科目选章节，分 <b>讲解版</b>（一条条讲）和 <b>问句版</b>（先问、停 4 秒、再给参考答案）。可以切换晓晓 / 云希 / 晓伊等声线，调音量、倍速，开轻钢琴背景音乐，设 15–60 分钟定时关闭。</p><p class="small">音频按章节预生成，手机打开即播；本组文稿在播放器下方可展开对照。新加章节后运行 <b>tools/gen-audio.py</b> 和 <b>tools/build-audio-manifest.mjs</b> 即可补音频。</p></div>' +
        '<div class="card"><h2>数据存在哪里</h2><p class="small">复习进度、笔记、收藏、自评记录都保存在本机浏览器的 <b>localStorage</b>，不上传任何服务器。换电脑、换浏览器或清理缓存前，先到“学习数据”页导出 JSON 备份。</p><div class="data-actions"><button class="btn btn-soft" data-action="export">' + ICON.download + '导出进度</button><button class="btn" data-action="import">' + ICON.upload + '导入进度</button></div><input type="file" id="importFile" accept=".json,application/json" class="hidden"></div>' +
        '<div class="card"><h2>后续怎么加新错题</h2><p class="small">后续你刷完新的卷子，把卷子/答案发我，我批改后会把新错题、解析、延伸知识点追加到 <b>data/site-data.js</b>。题目的 id 保持唯一，已有进度不会丢。</p><p class="small">新增章节时，在 <b>chapters</b> 里加一节，再在 <b>questions</b> 和 <b>topics</b> 里追加对应内容即可。具体格式见站点根目录的 <b>README.md</b>。</p><div class="code-block">{\n  "id": "q-1-4-03",\n  "sec": "1-4",\n  "no": 3,\n  "type": "单选",\n  "kp": "知识点名称",\n  "stem": "题干",\n  "options": ["A. …", "B. …"],\n  "mine": "你的答案",\n  "answer": "正确答案",\n  "analysis": "解析",\n  "tip": "易错提醒",\n  "topicIds": ["t-xxx"]\n}</div></div>' +
        '<div class="card"><h2>上传批改 / 手机使用</h2><p class="small">电脑上双击 <b>错题站-启动.cmd</b> 启动服务，再双击 <b>手机访问-开启（管理员）.cmd</b> 做一次端口转发；手机连同一 WiFi，扫码打开就能用，浏览器菜单里“添加到主屏幕”当作 App。</p><p class="small">上传批改在左侧“上传批改”：PDF 走文字解析，拍照卷走 AI 识别；批完一键入库，错题进间隔重复，知识点生成专题卡片（可点“AI 生成讲解”）。</p><div class="callout"><b>AI 怎么配：</b>上传批改页右上角“AI 设置”，填 OpenAI 兼容接口、支持图片的模型和 Key。Key 只存在电脑的 server/config.json。</div><p class="small muted">改完电脑上的文件，手机下拉刷新就是最新版；断网时用最后一次缓存的版本。</p></div>' +
        '<div class="card"><h2>快捷键</h2><p class="small"><span class="kbd">/</span> 聚焦搜索；<span class="kbd">Enter</span> 提交答案；<span class="kbd">1</span> 不会、<span class="kbd">2</span> 模糊、<span class="kbd">3</span> 会、<span class="kbd">4</span> 很熟（答案展开后）。</p><p class="small">手机上直接点按钮即可；侧边栏用左上角菜单打开。</p></div>' +
        '<div class="card"><h2>更新日志</h2><ul class="changelog">' + changelog + '</ul><p class="muted tiny" style="margin-top:12px">当前版本 v' + esc(DATA.meta.version) + ' · 数据更新 ' + esc(DATA.meta.updated) + ' · 小冲 ⚡</p></div>' +
      '</div>';
  }

  /* ---------------- print ---------------- */
  function renderPrint(secId) {
    var s = SECMAP[secId];
    if (!s) return '<div class="empty"><div class="icon">🖨️</div><h3>没有这一节</h3><p>请从分章错题进入。</p></div>';
    var qs = QUESTIONS.filter(function (q) { return q.sec === secId; });
    var topics = TOPICS.filter(function (t) { return t.sec === secId; });
    var qHtml = qs.map(function (q) {
      return '<div class="print-q"><div class="stem">Q' + pad(q.no) + '【' + esc(q.type) + '】' + esc(q.stem) + '</div>' +
        (q.options.length ? '<div class="ana">' + q.options.map(function (o) { return esc(o); }).join("　") + '</div>' : '') +
        '<div class="ans">我的答案：' + esc(q.mine) + '　正确答案：' + esc(q.answer) + '</div>' +
        '<div class="ana"><b>解析：</b>' + nl2br(q.analysis) + '</div>' +
        (q.tip ? '<div class="ana"><b>易错提醒：</b>' + nl2br(q.tip) + '</div>' : '') +
      '</div>';
    }).join("");
    var topicHtml = topics.map(function (t) {
      return '<div class="print-topic"><h3>' + esc(t.title) + '</h3><p><b>一句话：</b>' + esc(t.oneLine) + '</p><p><b>口诀：</b>' + esc(t.mnemonic) + '</p><p><b>易混：</b>' + esc(t.traps.join("；")) + '</p></div>';
    }).join("");
    return '<div class="print-view">' +
      '<div class="print-head"><div><h1>' + esc(s.chapterTitle) + ' · ' + esc(s.no) + ' ' + esc(s.title) + '</h1><p>错题清单 · ' + s.stats.wrong + ' 道知识错题' + (s.stats.format ? ' + ' + s.stats.format + ' 道作答规范' : '') + ' · 打印日期 ' + todayStr() + '</p></div><button class="btn no-print" data-action="print">' + ICON.print + '打印 / 存 PDF</button></div>' +
      '<h2 style="font-size:17px;border-left:4px solid var(--brand);padding-left:9px">一、错题与解析</h2>' + qHtml +
      '<h2 style="font-size:17px;border-left:4px solid var(--brand);padding-left:9px;margin-top:26px">二、本节知识专题</h2>' + topicHtml +
      '<p class="muted tiny" style="margin-top:24px">教育学 · 错题复习站 · 小冲 ⚡ 整理 · 答案与解析来自你的刷题批改记录。</p>' +
    '</div>';
  }

  /* ---------------- actions ---------------- */
  function setLevel(qid, level) {
    var p = ensure(qid);
    p.level = Number(level) || 0;
    p.last = todayStr();
    if (p.level === 0) {
      p.reviews = 0;
      p.due = todayStr();
    } else {
      p.reviews = Math.max(1, p.reviews || 1);
      p.due = addDays(todayStr(), p.level >= 5 ? 30 : 2);
    }
    p.history.push({ date: todayStr(), type: "manual", level: p.level });
    save();
    toast(p.level >= 5 ? "已标记为已掌握" : p.level === 0 ? "已重置为未复习" : "已标记为薄弱");
    render();
  }
  function toggleStar(qid) {
    var p = ensure(qid);
    p.starred = !p.starred;
    save();
    toast(p.starred ? "已加入收藏" : "已取消收藏");
    render();
  }
  function dueToday(qid) {
    var p = ensure(qid);
    p.due = todayStr();
    save();
    toast("已加入今日复习");
    render();
  }
  function exportData() {
    var payload = {
      app: "jyx-wrongbook",
      version: 1,
      exportedAt: new Date().toISOString(),
      progress: store.progress,
      activity: store.activity,
      sessions: store.sessions,
      papers: store.papers,
      paperDraft: store.paperDraft,
      lastPaper: store.lastPaper,
      settings: store.settings,
      extras: EXTRAS
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "错题诊所备份_" + todayStr() + ".json";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast("已导出进度备份");
  }
  function importData(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var p = JSON.parse(reader.result);
        if (!p || !p.progress || typeof p.progress !== "object") throw new Error("缺少 progress 字段");
        if (!confirm("导入会覆盖当前浏览器里的复习进度，确定吗？")) return;
        store.progress = p.progress;
        store.activity = p.activity && typeof p.activity === "object" ? p.activity : {};
        store.sessions = Array.isArray(p.sessions) ? p.sessions : [];
        store.papers = Array.isArray(p.papers) ? p.papers : [];
        store.paperDraft = p.paperDraft && typeof p.paperDraft === "object" ? p.paperDraft : null;
        store.lastPaper = p.lastPaper && typeof p.lastPaper === "object" ? p.lastPaper : null;
        store.settings = Object.assign({ dailyGoal: 20 }, p.settings || {});
        if (p.extras) {
          ["chapters", "questions", "topics"].forEach(function (k) {
            if (!Array.isArray(p.extras[k])) return;
            p.extras[k].forEach(function (item) {
              if (item && item.id && !EXTRAS[k].some(function (x) { return x.id === item.id; })) EXTRAS[k].push(item);
            });
          });
          saveExtras();
          mergeExtrasToData();
        }
        save();
        buildIndexes(ui.module);
        render();
        toast("导入成功");
      } catch (e) {
        toast("导入失败：" + e.message);
      }
    };
    reader.readAsText(file);
  }
  function resetData() {
    if (!confirm("确定重置所有复习进度、笔记和收藏吗？此操作不可撤销，建议先导出备份。")) return;
    if (!confirm("再确认一次：真的要清空吗？")) return;
    store = freshStore();
    save();
    toast("已重置");
    render();
  }

  function handleAction(el, e) {
    var action = el.getAttribute("data-action");
    var qid = el.getAttribute("data-qid");
    switch (action) {
      case "toggle-sidebar":
        ui.sidebarOpen = !ui.sidebarOpen;
        render();
        break;
      case "close-sidebar":
        ui.sidebarOpen = false;
        render();
        break;
      case "section-tab":
        var sec = el.getAttribute("data-sec");
        var tab = el.getAttribute("data-tab");
        ui.sectionTab[sec] = tab;
        go("#/section/" + sec + "?tab=" + tab);
        break;
      case "section-filter":
        var sId = el.getAttribute("data-sec");
        var key = el.getAttribute("data-key");
        var val = el.getAttribute("data-value");
        if (!ui.sectionFilters[sId]) ui.sectionFilters[sId] = { status: "all", type: "all", sort: "no", openAll: false };
        ui.sectionFilters[sId][key] = val;
        render();
        break;
      case "toggle-open-all":
        var sec2 = el.getAttribute("data-sec");
        if (!ui.sectionFilters[sec2]) ui.sectionFilters[sec2] = { status: "all", type: "all", sort: "no", openAll: false };
        ui.sectionFilters[sec2].openAll = el.checked;
        render();
        break;
      case "topic-filter":
        ui.topicFilter = el.getAttribute("data-value");
        render();
        break;
      case "ai-expand":
        expandTopic(el.getAttribute("data-id"));
        break;
      case "ai-tutor":
        if (window.JYTutor) window.JYTutor.open(el.getAttribute("data-qid"));
        break;
      case "ai-tutor-topic":
        if (window.JYTutor) window.JYTutor.openTopic(el.getAttribute("data-id"));
        break;
      case "scope":
        ui.reviewSetup.scope = el.getAttribute("data-scope");
        render();
        break;
      case "start-review":
        startReview();
        break;
      case "select-option":
        if (!ui.session || ui.session.revealed) return;
        var letter = el.getAttribute("data-letter");
        var q = currentQ();
        if (!q) return;
        if (q.type === "多选") {
          var arr = Array.isArray(ui.session.selected) ? ui.session.selected.slice() : [];
          var idx = arr.indexOf(letter);
          if (idx >= 0) arr.splice(idx, 1); else arr.push(letter);
          ui.session.selected = arr;
        } else {
          ui.session.selected = letter;
        }
        render();
        break;
      case "select-judge":
        if (!ui.session || ui.session.revealed) return;
        ui.session.selected = el.getAttribute("data-value");
        render();
        break;
      case "submit-answer":
        submitAnswer();
        break;
      case "reveal-answer":
        revealAnswer();
        break;
      case "rate":
        rate(el.getAttribute("data-rating"));
        break;
      case "skip-question":
        skipQuestion();
        break;
      case "exit-review":
        if (window.JYTutor) window.JYTutor.close();
        if (!ui.session || ui.session.done || confirm("退出本次复习？已评分的进度会保留。")) {
          ui.session = null;
          go("#/review");
        }
        break;
      case "restart-review":
        if (ui.session) {
          ui.reviewSetup.scope = ui.session.scope;
          ui.session = null;
          startReview();
        } else {
          go("#/review");
        }
        break;
      case "star":
        toggleStar(qid);
        break;
      case "set-level":
        setLevel(qid, el.getAttribute("data-level"));
        break;
      case "due-today":
        dueToday(qid);
        break;
      case "goto-review-q":
        var qq = PMAP[qid];
        if (!qq) return;
        ui.session = {
          queue: [qid], index: 0, selected: null, revealed: false, result: null,
          ratings: [], answers: [], scope: "single", scopeLabel: "单题重做",
          startedAt: Date.now(), done: false
        };
        go("#/review/session");
        break;
      case "start-paper":
        startPaper();
        break;
      case "paper-preset":
        startPaper({
          scope: el.getAttribute("data-scope"),
          type: el.getAttribute("data-type"),
          count: Number(el.getAttribute("data-count")),
          minutes: Number(el.getAttribute("data-minutes"))
        });
        break;
      case "paper-select":
        if (!ui.paper || ui.paper.submitted) return;
        var pqid = el.getAttribute("data-qid");
        var pitem = null;
        ui.paper.items.forEach(function (it) { if (it.qid === pqid) pitem = it; });
        if (!pitem) return;
        var pqq = PMAP[pqid];
        var pval = el.getAttribute("data-value");
        if (pqq && pqq.type === "多选") {
          var parr = Array.isArray(pitem.selected) ? pitem.selected.slice() : [];
          var pidx = parr.indexOf(pval);
          if (pidx >= 0) parr.splice(pidx, 1); else parr.push(pval);
          pitem.selected = parr;
        } else {
          pitem.selected = pval;
        }
        store.paperDraft = ui.paper;
        save();
        render();
        break;
      case "paper-jump":
        var jumpEl = document.getElementById("pq-" + el.getAttribute("data-qid"));
        if (jumpEl) jumpEl.scrollIntoView({ behavior: "smooth", block: "start" });
        break;
      case "paper-submit":
        if (!ui.paper || ui.paper.submitted) return;
        var unanswered = ui.paper.items.filter(function (it) { return !paperAnswered(it); }).length;
        if (unanswered && !confirm("还有 " + unanswered + " 题未作答，确定交卷吗？")) return;
        submitPaper(false);
        break;
      case "paper-print":
        window.print();
        break;
      case "paper-exit":
        if (!ui.paper) { go("#/papers"); break; }
        if (confirm("保存答案并退出？计时会暂停，下次可继续。")) {
          if (ui.paper.startedAt) {
            ui.paper.elapsedMs = (ui.paper.elapsedMs || 0) + (Date.now() - ui.paper.startedAt);
            ui.paper.startedAt = 0;
          }
          if (ui.paper.endsAt) {
            ui.paper.remainingMs = Math.max(0, ui.paper.endsAt - Date.now());
            ui.paper.endsAt = 0;
          }
          store.paperDraft = ui.paper;
          save();
          ui.paper = null;
          go("#/papers");
        }
        break;
      case "paper-resume":
        if (!store.paperDraft) { toast("没有可继续的试卷"); break; }
        ui.paper = store.paperDraft;
        if (!ui.paper.submitted) {
          ui.paper.startedAt = Date.now();
          if (ui.paper.remainingMs > 0 && !ui.paper.endsAt) {
            ui.paper.endsAt = Date.now() + ui.paper.remainingMs;
            ui.paper.remainingMs = 0;
          }
        }
        go("#/paper/session");
        break;
      case "paper-discard":
        if (!store.paperDraft) break;
        if (!confirm("放弃这份未完成的试卷？已答内容会清空。")) break;
        store.paperDraft = null;
        ui.paper = null;
        save();
        toast("已放弃试卷");
        render();
        break;
      case "paper-retry":
        if (ui.paper && ui.paper.setup) startPaper(ui.paper.setup);
        else go("#/papers");
        break;
      case "bank-search":
        var bankInput = document.getElementById("bankQuery");
        var bankSelect = document.getElementById("bankPlatform");
        var bankKp = bankInput ? bankInput.value.trim() : "";
        if (!bankKp) { toast("先输入一个知识点或人物名"); break; }
        var bank = null;
        var bankId = bankSelect ? bankSelect.value : "so";
        BANKS.forEach(function (b) { if (b.id === bankId) bank = b; });
        if (!bank) bank = BANKS[0];
        if (bank) window.open(bankUrl(bank, bankKp), "_blank");
        break;
      case "paper-review-wrong":
        if (!ui.paper) return;
        var wrongIds = ui.paper.items.filter(function (it) { return it.result !== true; }).map(function (it) { return it.qid; });
        if (!wrongIds.length) { toast("这套卷全部答对，换一套加练吧。"); return; }
        ui.session = {
          queue: wrongIds, index: 0, selected: null, revealed: false, result: null,
          ratings: [], answers: [], scope: "paper", scopeLabel: "试卷错题回炉",
          startedAt: Date.now(), done: false
        };
        go("#/review/session");
        break;
      case "export":
        exportData();
        break;
      case "import":
        var input = document.getElementById("importFile");
        if (input) input.click();
        break;
      case "reset":
        resetData();
        break;
      case "print":
        window.print();
        break;
      default:
        break;
    }
  }

  /* ---------------- events ---------------- */
  document.addEventListener("click", function (e) {
    var actionEl = e.target.closest("[data-action]");
    if (actionEl) {
      handleAction(actionEl, e);
    }
    if (!e.target.closest(".search-wrap")) hideSearch();
    var navLink = e.target.closest(".side-nav a");
    if (navLink) {
      ui.sidebarOpen = false;
    }
  });

  document.addEventListener("change", function (e) {
    var el = e.target;
    if (el.matches("[data-section-type]")) {
      var sec = el.getAttribute("data-section-type");
      if (!ui.sectionFilters[sec]) ui.sectionFilters[sec] = { status: "all", type: "all", sort: "no", openAll: false };
      ui.sectionFilters[sec].type = el.value;
      render();
    } else if (el.matches("[data-section-sort]")) {
      var sec2 = el.getAttribute("data-section-sort");
      if (!ui.sectionFilters[sec2]) ui.sectionFilters[sec2] = { status: "all", type: "all", sort: "no", openAll: false };
      ui.sectionFilters[sec2].sort = el.value;
      render();
    } else if (el.matches("[data-review-count]")) {
      ui.reviewSetup.count = el.value === "all" ? "all" : Number(el.value);
      render();
    } else if (el.matches("[data-review-order]")) {
      ui.reviewSetup.order = el.value;
      render();
    } else if (el.matches("[data-paper-scope]")) {
      ui.paperSetup.scope = el.value;
      render();
    } else if (el.matches("[data-paper-type]")) {
      ui.paperSetup.type = el.value;
      render();
    } else if (el.matches("[data-paper-count]")) {
      ui.paperSetup.count = el.value === "all" ? "all" : Number(el.value);
      render();
    } else if (el.matches("[data-paper-minutes]")) {
      ui.paperSetup.minutes = Number(el.value);
      render();
    } else if (el.matches("[data-paper-fill]")) {
      if (!ui.paper || ui.paper.submitted) return;
      var fillId = el.getAttribute("data-paper-fill");
      ui.paper.items.forEach(function (it) { if (it.qid === fillId) it.selected = el.value.trim(); });
      store.paperDraft = ui.paper;
      save();
      var sheetBtn = document.querySelector('.sheet-num[data-qid="' + fillId + '"]');
      if (sheetBtn) sheetBtn.classList.toggle("answered", !!el.value.trim());
    } else if (el.matches("[data-note]")) {
      var qid = el.getAttribute("data-note");
      var p = ensure(qid);
      p.note = el.value.trim();
      save();
      toast("笔记已保存");
    } else if (el.id === "importFile") {
      if (el.files && el.files[0]) importData(el.files[0]);
      el.value = "";
    }
  });

  var searchTimer;
  document.addEventListener("input", function (e) {
    if (e.target.id === "globalSearch") {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(updateSearchDropdown, 120);
    }
  });

  document.addEventListener("keydown", function (e) {
    var tag = (e.target.tagName || "").toLowerCase();
    var typing = tag === "input" || tag === "textarea" || tag === "select";
    if (e.key === "Escape") {
      hideSearch();
      if (typing && e.target.id === "globalSearch") e.target.blur();
      return;
    }
    if (typing) {
      if (e.target.id === "globalSearch" && e.key === "Enter") {
        e.preventDefault();
        var term = e.target.value.trim();
        if (term) {
          hideSearch();
          go("#/search?q=" + encodeURIComponent(term));
        }
      }
      return;
    }
    if (e.key === "/" && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      var gi = document.getElementById("globalSearch");
      if (gi) gi.focus();
      return;
    }
    var route = routeInfo();
    if (route.parts[0] === "review" && route.parts[1] === "session" && ui.session && !ui.session.done) {
      if (!ui.session.revealed && e.key === "Enter") { e.preventDefault(); submitAnswer(); }
      if (ui.session.revealed && ["1", "2", "3", "4"].indexOf(e.key) >= 0) {
        e.preventDefault();
        rate(["again", "hard", "good", "easy"][Number(e.key) - 1]);
      }
    }
  });

  document.addEventListener("submit", function (e) {
    if (e.target.matches("[data-search-form]")) {
      e.preventDefault();
      var input = document.getElementById("searchPageInput");
      var q = input ? input.value.trim() : "";
      if (q) go("#/search?q=" + encodeURIComponent(q));
    }
  });

  window.addEventListener("hashchange", function () {
    ui.sidebarOpen = false;
    render();
  });

  /* ---------------- paper timer ---------------- */
  setInterval(function () {
    var p = ui.paper;
    if (!p || p.submitted || !p.endsAt) return;
    var el = document.getElementById("paperTimer");
    if (!el) return;
    var left = p.endsAt - Date.now();
    if (left <= 0) {
      el.textContent = "00:00";
      submitPaper(true);
    } else {
      el.textContent = fmtClock(left);
    }
  }, 1000);

  /* ---------------- public API（给 import.js 用） ---------------- */
  window.JY = {
    get DATA() { return DATA; },
    get QUESTIONS() { return QUESTIONS; },
    get SECTIONS() { return SECTIONS; },
    get TOPICS() { return TOPICS; },
    question: function (id) { return PMAP[id]; },
    topic: function (id) { return TOPICMAP[id]; },
    activeModule: activeModule,
    esc: esc,
    toast: toast,
    go: go,
    save: save,
    store: function () { return store; },
    extras: function () { return EXTRAS; },
    saveExtras: saveExtras,
    reload: function () { buildIndexes(ui.module); render(); },
    addImport: function (payload) {
      var parts = (payload.sections && payload.sections.length)
        ? payload.sections
        : [{ secId: payload.secId, sectionTitle: payload.sectionTitle, questions: payload.questions || [], topics: payload.topics || [], stats: payload.stats, diagnosis: payload.diagnosis }];
      var first = null;

      parts.forEach(function (part) {
        var sec = null, ch = null;
        DATA.chapters.some(function (c) {
          var hit = (c.sections || []).filter(function (x) { return x.id === part.secId; })[0];
          if (hit) { sec = hit; ch = c; return true; }
          return false;
        });

        /* 正常情况：落进已有章节；只有确实找不到时才兜底建一个导入节。 */
        if (!sec) {
          var modId = part.module || payload.moduleId;
          var chId = "impch-" + modId;
          ch = DATA.chapters.filter(function (c) { return c.id === chId; })[0];
          if (!ch) {
            ch = { id: chId, module: modId, no: 99, title: "导入的试卷", short: "导入试卷", intro: "通过“上传批改”导入、暂未匹配到教材章节的题目。", sections: [] };
            DATA.chapters.push(ch);
            if (!EXTRAS.chapters.some(function (c) { return c.id === ch.id; })) EXTRAS.chapters.push(ch);
          }
          sec = {
            id: part.secId, no: "待归类", chapter: ch.title, title: part.sectionTitle || "待归类",
            short: part.sectionTitle || "待归类", source: payload.source || "上传批改",
            stats: part.stats || { answered: 0, correct: 0, wrong: 0, format: 0, rate: 0 },
            diagnosis: part.diagnosis || null
          };
          ch.sections.push(sec);
        } else {
          sec.imported = (sec.imported || 0) + part.questions.length;
          sec.stats = sec.stats || { answered: 0, correct: 0, wrong: 0, format: 0, rate: 0 };
          sec.stats.answered += part.questions.length;
          sec.stats.wrong += part.questions.length;
          sec.stats.format = (sec.stats.format || 0) + ((part.stats && part.stats.format) || 0);
          sec.stats.rate = sec.stats.answered
            ? Math.round((sec.stats.answered - sec.stats.wrong) / sec.stats.answered * 1000) / 10
            : 0;
          if (!sec.diagnosis && part.diagnosis) sec.diagnosis = part.diagnosis;
        }

        part.questions.forEach(function (q) {
          if (DATA.questions.some(function (x) { return x.id === q.id; })) return;
          DATA.questions.push(q); EXTRAS.questions.push(q);
        });
        part.topics.forEach(function (t) {
          if (DATA.topics.some(function (x) { return x.id === t.id; })) return;
          DATA.topics.push(t); EXTRAS.topics.push(t);
        });
        if (!first) first = sec.id;
      });

      saveExtras();
      buildIndexes(ui.module);
      return first;
    },
    rebuildIndexes: function () { buildIndexes(ui.module); }
  };

  /* ---------------- boot ---------------- */
  setModule(ui.module);
  render();
})();
