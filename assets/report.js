/* ============================================================
   学情分析报告 · assets/report.js
   上传批改后立即生成：总览 / 逐题解析 / 薄弱点 / 自测表 / 过关卷
   可导出独立 HTML（打印成 PDF），不依赖服务器。
   ============================================================ */
(function () {
  "use strict";

  var RATE_KEY = "jyx_report_rate_v1";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pct(a, b) { return b > 0 ? Math.round(a / b * 1000) / 10 : 0; }
  function kpOf(it) { return (it && it.kp ? String(it.kp) : "").trim() || "未标注知识点"; }
  function typeScore(t) { return t === "多选" ? 3 : 2; }
  function fmtDate() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function readRates() {
    try { return JSON.parse(localStorage.getItem(RATE_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function writeRates(o) {
    try { localStorage.setItem(RATE_KEY, JSON.stringify(o)); } catch (e) { }
  }
  function getRate(key, kp) {
    var all = readRates();
    return (all[key] && all[key][kp]) || "";
  }
  function setRate(key, kp, val) {
    var all = readRates();
    all[key] = all[key] || {};
    all[key][kp] = val;
    writeRates(all);
  }

  /* ---------------- 统计 ---------------- */
  function compute(ctx) {
    var items = (ctx.items || []).filter(function (it) { return it && it.stem; });
    var st = { total: items.length, correct: 0, wrong: 0, blank: 0, noKey: 0, low: 0 };
    var kpMap = {}, typeMap = {};
    items.forEach(function (it) {
      var t = it.type || "单选";
      typeMap[t] = typeMap[t] || { name: t, total: 0, correct: 0, wrong: 0, blank: 0 };
      typeMap[t].total++;
      var k = kpOf(it);
      kpMap[k] = kpMap[k] || { name: k, total: 0, correct: 0, wrong: 0, blank: 0, items: [] };
      kpMap[k].total++;
      kpMap[k].items.push(it);
      if (String(it.confidence || "").toLowerCase() === "low") st.low++;
      if (it.ok === null || it.ok === undefined) { st.noKey++; return; }
      if (it.ok) {
        st.correct++; typeMap[t].correct++; kpMap[k].correct++;
      } else {
        st.wrong++; typeMap[t].wrong++; kpMap[k].wrong++;
        if (it.blank) { st.blank++; typeMap[t].blank++; kpMap[k].blank++; }
      }
    });
    st.answered = st.total - st.noKey;
    st.rate = pct(st.correct, st.answered);
    st.byType = Object.keys(typeMap).map(function (k) {
      var x = typeMap[k];
      x.rate = pct(x.correct, x.total);
      return x;
    });
    st.kps = Object.keys(kpMap).map(function (k) {
      var x = kpMap[k];
      x.rate = pct(x.correct, x.total);
      return x;
    }).sort(function (a, b) {
      return b.wrong - a.wrong || b.total - a.total || a.name.localeCompare(b.name, "zh");
    });
    st.wrongItems = items.filter(function (it) { return it.ok === false; });
    st.items = items;
    return st;
  }

  function fixFor(kp, items) {
    var text = (kp + " " + items.map(function (x) { return (x.stem || "") + (x.analysis || ""); }).join(" ")).slice(0, 800);
    if (/记忆|遗忘|过度学习|保持|复述/.test(text)) return "只抓两条线：有没有注意、有没有复述加工；过度学习只记“刚能背后再学 50%，总程度 150%”，见“越多越好”先判错。";
    if (/思维|间接|概括|抽象/.test(text)) return "先找题干动词：推测/由…知…→间接性；归纳/共同/一类→概括性。把动词写下来再选。";
    if (/注意|知觉|感觉/.test(text)) return "先分清“有没有目的、需不需要意志努力”，再套无意/有意/有意后注意；知觉抓整体性、选择性、理解性、恒常性四个词。";
    if (/概念|同化|形成/.test(text)) return "学前靠举例归纳（概念形成），学龄靠定义接旧知（概念同化）；同化的典型方式是接受学习，不是发现学习。";
    if (/皮亚杰|认知发展|阶段/.test(text)) return "先按年龄定位阶段，再抓每个阶段的一个标志动作（感知运动—客体永久；前运算—自我中心；具体运算—守恒；形式运算—假设演绎）。";
    if (/强化|条件反射|学习理论|斯金纳|巴甫洛夫/.test(text)) return "先分应答性/操作性，再分正强化、负强化、惩罚、消退；负强化是“去掉厌恶刺激让行为增加”，不是惩罚。";
    if (/需要|动机|马斯洛/.test(text)) return "马斯洛按由低到高背，缺失性需要在前、成长性需要在后；自我实现只有少数人达到。";
    return "回到教材原句，用一句话说清定义，再找 3 道同考点变式；能自己讲出“为什么其他选项错”才算过关。";
  }

  function suggestions(st) {
    var out = [];
    st.byType.forEach(function (t) {
      if (t.total >= 3 && t.rate < 80) {
        if (t.name === "多选") out.push("多选题正确率 " + t.rate + "%：改成“逐项判对错”，每个选项都写一句理由，再合并答案，不要凭整体感觉选。");
        else if (t.name === "判断") out.push("判断题正确率 " + t.rate + "%：盯绝对词（都、一定、完全、越多越好），出现先怀疑；再核对主体和条件。");
        else out.push(t.name + "正确率 " + t.rate + "%：错题按知识点归类，先补概念边界，再做同考点变式。");
      }
    });
    if (st.blank) out.push("有 " + st.blank + " 题未作答：考场先跳过，最后必须回填；平时训练按 1 题/分钟限时。");
    if (st.noKey) out.push("有 " + st.noKey + " 题没有标准答案，未计入正确率；请补答案后再看薄弱点结论。");
    var top = st.kps.filter(function (k) { return k.wrong > 0; }).slice(0, 3);
    if (top.length) out.push("优先补这 " + top.length + " 块：" + top.map(function (k) { return k.name + "（错 " + k.wrong + " 题）"; }).join("、") + "。");
    if (!out.length) out.push("本次没有明显短板。保持间隔重复：今天错的题，明天、第 4 天、第 7 天各重做一次。");
    return out.slice(0, 6);
  }

  function clusters(st) {
    return st.kps.filter(function (k) { return k.wrong > 0; }).slice(0, 8).map(function (k) {
      var wrong = k.items.filter(function (it) { return it.ok === false; });
      var notes = [];
      wrong.forEach(function (it) {
        var a = String(it.analysis || "").trim();
        if (a && notes.indexOf(a) < 0) notes.push(a);
      });
      return {
        name: k.name, count: wrong.length, items: wrong,
        why: notes.length ? notes.slice(0, 2).join(" ") : "这一组错题暂时没有 AI 解析，先按“定义—例子—易混点”三步自己补。",
        fix: fixFor(k.name, wrong)
      };
    });
  }

  function paperOf(st) {
    var list = st.wrongItems.slice();
    if (list.length < 5) {
      st.items.forEach(function (it) { if (list.indexOf(it) < 0) list.push(it); });
    }
    list = list.slice(0, 60);
    var total = list.reduce(function (a, it) { return a + typeScore(it.type); }, 0);
    return { items: list, total: total, pass: Math.ceil(total * 0.85) };
  }

  /* ---------------- 样式 ---------------- */
  var CSS = [
    ".rpt{--r-ink:#211b32;--r-muted:#6f6a80;--r-line:#e4dff0;--r-brand:#6d28d9;--r-soft:#f3edff;--r-red:#c0392b;--r-redsoft:#fdecea;--r-green:#1b7a45;--r-greensoft:#e9f6ee;--r-amber:#a16207;--r-ambersoft:#fdf3dd;--r-paper:#fffefb;color:var(--r-ink);font:15px/1.8 'Noto Serif SC','Songti SC','Microsoft YaHei',serif}",
    ".rpt *{box-sizing:border-box}",
    ".rpt .rpt-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 14px}",
    ".rpt .rpt-tab{border:1px solid var(--r-line);background:#fff;border-radius:999px;padding:7px 15px;font-size:13px;cursor:pointer;font-family:system-ui,sans-serif}",
    ".rpt .rpt-tab.active{background:var(--r-brand);border-color:var(--r-brand);color:#fff;font-weight:700}",
    ".rpt .rpt-actions{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}",
    ".rpt .rpt-kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;margin:12px 0}",
    ".rpt .rpt-kpi{border:1px solid var(--r-line);border-radius:12px;padding:12px 14px;background:#fff}",
    ".rpt .rpt-kpi .lab{font-size:12px;color:var(--r-muted);font-family:system-ui,sans-serif}",
    ".rpt .rpt-kpi .num{font-size:24px;font-weight:800;line-height:1.25;font-family:system-ui,sans-serif}",
    ".rpt .rpt-kpi.red .num{color:var(--r-red)}.rpt .rpt-kpi.green .num{color:var(--r-green)}.rpt .rpt-kpi.brand .num{color:var(--r-brand)}",
    ".rpt h2.rpt-h{font-size:19px;margin:26px 0 10px;padding-left:10px;border-left:4px solid var(--r-brand)}",
    ".rpt h3.rpt-h3{font-size:15px;margin:16px 0 8px}",
    ".rpt .rpt-note{background:var(--r-soft);color:#4d3d73;border-radius:10px;padding:10px 14px;font-size:13.5px;margin:10px 0}",
    ".rpt .rpt-warn{background:var(--r-ambersoft);color:#7a5108;border-radius:10px;padding:10px 14px;font-size:13.5px;margin:10px 0}",
    ".rpt table.rpt-table{width:100%;border-collapse:collapse;font-size:13.5px;font-family:system-ui,sans-serif;margin:8px 0}",
    ".rpt table.rpt-table th,.rpt table.rpt-table td{border:1px solid var(--r-line);padding:7px 9px;text-align:left;vertical-align:top}",
    ".rpt table.rpt-table th{background:#faf8ff;color:#4b3f6b;font-weight:700}",
    ".rpt table.rpt-table .c{text-align:center;white-space:nowrap}",
    ".rpt .rpt-bar{height:7px;border-radius:999px;background:#eee9f8;overflow:hidden;min-width:70px}",
    ".rpt .rpt-bar i{display:block;height:100%;background:linear-gradient(90deg,#a78bfa,#6d28d9)}",
    ".rpt .rpt-grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}",
    ".rpt .rpt-card{border:1px solid var(--r-line);border-radius:12px;background:#fff;padding:14px 16px}",
    ".rpt .rpt-cluster{border:1px solid var(--r-line);border-radius:12px;background:#fff;padding:13px 15px;margin:10px 0}",
    ".rpt .rpt-cluster .top{display:flex;justify-content:space-between;gap:10px;align-items:baseline}",
    ".rpt .rpt-cluster .top b{font-size:15px}",
    ".rpt .rpt-cluster .cnt{font-size:12px;color:var(--r-red);font-family:system-ui,sans-serif;white-space:nowrap}",
    ".rpt .rpt-cluster .why{font-size:13.5px;color:#3a3350;margin:6px 0}",
    ".rpt .rpt-cluster .fix{font-size:13.5px;color:#1f5c3f;background:var(--r-greensoft);border-radius:9px;padding:8px 12px;margin-top:7px}",
    ".rpt .rpt-q{border:1px solid var(--r-line);border-radius:12px;background:#fff;padding:13px 15px;margin:10px 0;page-break-inside:avoid}",
    ".rpt .rpt-q.wrong{border-color:#efc3bd;box-shadow:inset 4px 0 0 var(--r-red)}",
    ".rpt .rpt-q.blank{border-color:#ecd8ae;box-shadow:inset 4px 0 0 var(--r-amber)}",
    ".rpt .rpt-qtag{display:flex;gap:7px;flex-wrap:wrap;align-items:center;font-size:12px;color:var(--r-muted);font-family:system-ui,sans-serif;margin-bottom:5px}",
    ".rpt .rpt-badge{padding:1px 8px;border-radius:999px;border:1px solid var(--r-line);background:#faf9fd}",
    ".rpt .rpt-badge.no{background:var(--r-redsoft);color:var(--r-red);border-color:#f2c4be}",
    ".rpt .rpt-badge.ok{background:var(--r-greensoft);color:var(--r-green);border-color:#bfe3ce}",
    ".rpt .rpt-badge.mid{background:var(--r-ambersoft);color:var(--r-amber);border-color:#ecd8ae}",
    ".rpt .rpt-stem{font-size:14.5px;line-height:1.8;margin:2px 0 7px}",
    ".rpt .rpt-opts{display:grid;grid-template-columns:1fr 1fr;gap:3px 16px;font-size:13.5px;color:#3c3450;margin:0 0 8px}",
    ".rpt .rpt-ans{font-size:13px;font-family:system-ui,sans-serif;margin:5px 0}",
    ".rpt .rpt-ans b{color:var(--r-red)}.rpt .rpt-ans i{font-style:normal;color:var(--r-muted)}",
    ".rpt .rpt-ana{font-size:13.5px;color:#3a3350;background:#fbfaff;border-radius:9px;padding:8px 12px;margin-top:6px}",
    ".rpt .rpt-tip{font-size:13px;color:#1f5c3f;background:var(--r-greensoft);border-radius:9px;padding:7px 12px;margin-top:6px}",
    ".rpt .rpt-plan{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}",
    ".rpt .rpt-day{border:1px solid var(--r-line);border-radius:12px;background:#fff;padding:11px 13px;font-size:13px}",
    ".rpt .rpt-day b{display:block;font-family:system-ui,sans-serif;color:var(--r-brand);margin-bottom:4px}",
    ".rpt .rpt-weaklist{display:grid;gap:8px}",
    ".rpt .rpt-weakrow{display:flex;align-items:center;gap:10px;border:1px solid var(--r-line);border-radius:10px;padding:9px 12px;background:#fff}",
    ".rpt .rpt-rank{width:22px;height:22px;border-radius:50%;background:var(--r-soft);color:var(--r-brand);display:grid;place-items:center;font-size:12px;font-weight:800;font-family:system-ui,sans-serif;flex:none}",
    ".rpt .rpt-weakrow .nm{flex:1;font-size:13.5px}",
    ".rpt .rpt-weakrow .ct{font-size:12px;color:var(--r-muted);font-family:system-ui,sans-serif;white-space:nowrap}",
    ".rpt .rpt-paper-head{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:2px solid var(--r-ink);padding-bottom:10px;margin-bottom:12px}",
    ".rpt .rpt-paper-title{font-size:21px;font-weight:800}",
    ".rpt .rpt-paper-meta{font-size:12.5px;color:var(--r-muted);font-family:system-ui,sans-serif;text-align:right}",
    ".rpt .rpt-paper .rpt-q .rpt-ana,.rpt .rpt-paper .rpt-q .rpt-tip,.rpt .rpt-paper .rpt-ans{display:none}",
    ".rpt .rpt-print-only{display:none}",
    "@media(max-width:820px){.rpt .rpt-kpis{grid-template-columns:repeat(3,1fr)}.rpt .rpt-grid2,.rpt .rpt-plan{grid-template-columns:1fr}.rpt .rpt-opts{grid-template-columns:1fr}}",
    "@media print{body{background:#fff}.rpt .rpt-toolbar,.rpt .rpt-actions,.rpt .rpt-tabs,.rpt .rpt-flt{display:none!important}.rpt .rpt-kpis{grid-template-columns:repeat(6,1fr)}.rpt .rpt-q{break-inside:avoid;page-break-inside:avoid}.rpt h2.rpt-h{break-after:avoid}.rpt .rpt-note,.rpt .rpt-warn{break-inside:avoid}.rpt{font-size:12.5px}.rpt .rpt-stem{font-size:12.5px}.rpt .rpt-opts{grid-template-columns:1fr 1fr}}"
  ].join("\n");

  function shell(inner) {
    return '<style>' + CSS + '</style><div class="rpt">' + inner + '</div>';
  }

  /* ---------------- 片段 ---------------- */
  function header(ctx, st) {
    return '<div class="rpt-note" style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
      '<span><b>' + esc(ctx.title || "导入试卷") + '</b> · ' + esc(ctx.moduleName || "") + '</span>' +
      '<span>' + esc(ctx.date || fmtDate()) + ' · 共 ' + st.total + ' 题 · 正确率 ' + st.rate + '%</span></div>';
  }

  function kpis(st) {
    function k(lab, num, cls) { return '<div class="rpt-kpi ' + (cls || "") + '"><div class="lab">' + lab + '</div><div class="num">' + num + '</div></div>'; }
    return '<div class="rpt-kpis">' +
      k("总题量", st.total) +
      k("答对", st.correct, "green") +
      k("答错", st.wrong, "red") +
      k("未作答", st.blank, st.blank ? "red" : "") +
      k("正确率", st.rate + "%", "brand") +
      k("无标准答案", st.noKey, st.noKey ? "" : "") +
      '</div>';
  }

  function typeTable(st) {
    var rows = st.byType.map(function (t) {
      return '<tr><td><b>' + esc(t.name) + '</b></td><td class="c">' + t.total + '</td><td class="c">' + t.correct + '</td><td class="c">' + t.wrong + '</td><td><div class="rpt-bar"><i style="width:' + t.rate + '%"></i></div></td><td class="c">' + t.rate + '%</td></tr>';
    }).join("");
    return '<table class="rpt-table"><thead><tr><th>题型</th><th class="c">题量</th><th class="c">对</th><th class="c">错</th><th>正确率</th><th class="c"></th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function weakList(st, n) {
    var list = st.kps.filter(function (k) { return k.wrong > 0; }).slice(0, n || 6);
    if (!list.length) return '<p class="rpt-note">没有错题，暂时没有薄弱点。</p>';
    return '<div class="rpt-weaklist">' + list.map(function (k, i) {
      return '<div class="rpt-weakrow"><span class="rpt-rank">' + (i + 1) + '</span><span class="nm"><b>' + esc(k.name) + '</b></span><span class="ct">错 ' + k.wrong + ' / ' + k.total + ' 题</span></div>';
    }).join("") + '</div>';
  }

  function plan(st) {
    var top = st.kps.filter(function (k) { return k.wrong > 0; }).slice(0, 4);
    function name(i) { return top[i] ? top[i].name : "错题二刷"; }
    return '<div class="rpt-plan">' +
      '<div class="rpt-day"><b>第 1 天</b>重读「' + esc(name(0)) + '」教材原句，重做对应错题，口述错因。</div>' +
      '<div class="rpt-day"><b>第 2 天</b>补「' + esc(name(1)) + '」；多选逐项判对错，写出每个选项的理由。</div>' +
      '<div class="rpt-day"><b>第 3 天</b>补「' + esc(name(2)) + '」；把本次错题遮住答案重做一遍。</div>' +
      '<div class="rpt-day"><b>第 4 天</b>限时做下方 A 卷，≥ ' + paperOf(st).pass + ' 分过关；不过关只补对应知识点。</div>' +
      '</div>';
  }

  function suggestionHtml(st) {
    return '<ol style="margin:6px 0 6px 20px;padding:0">' + suggestions(st).map(function (s) {
      return '<li style="margin:5px 0">' + esc(s) + '</li>';
    }).join("") + '</ol>';
  }

  function overview(ctx, st) {
    var clustersHtml = clusters(st).slice(0, 4).map(function (c) {
      return '<div class="rpt-cluster"><div class="top"><b>' + esc(c.name) + '</b><span class="cnt">' + c.count + ' 题</span></div>' +
        '<div class="why"><b>错在哪：</b>' + esc(c.why) + '</div><div class="fix"><b>怎么改：</b>' + esc(c.fix) + '</div></div>';
    }).join("");
    return header(ctx, st) + kpis(st) +
      '<div class="rpt-grid2" style="margin-top:12px"><div class="rpt-card"><h3 class="rpt-h3" style="margin-top:0">分题型正确率</h3>' + typeTable(st) + '</div>' +
      '<div class="rpt-card"><h3 class="rpt-h3" style="margin-top:0">最该先补的块</h3>' + weakList(st, 6) + '</div></div>' +
      '<h2 class="rpt-h">四天提分计划</h2>' + plan(st) +
      '<h2 class="rpt-h">先做这几件事</h2>' + suggestionHtml(st) +
      (clustersHtml ? '<h2 class="rpt-h">错因速览</h2>' + clustersHtml : "");
  }

  function qCard(it, idx) {
    var cls = it.ok === false ? (it.blank ? " wrong blank" : " wrong") : "";
    var badge = it.ok === null || it.ok === undefined ? '<span class="rpt-badge mid">缺答案</span>' : it.ok ? '<span class="rpt-badge ok">正确</span>' : (it.blank ? '<span class="rpt-badge mid">未作答</span>' : '<span class="rpt-badge no">错误</span>');
    return '<div class="rpt-q' + cls + '" data-no="' + esc(it.no) + '">' +
      '<div class="rpt-qtag"><span>第 ' + esc(it.no) + ' 题</span><span class="rpt-badge">' + esc(it.type || "") + '</span>' +
      '<span class="rpt-badge">' + esc(kpOf(it)) + '</span>' + badge +
      (it.confidence === "low" ? '<span class="rpt-badge mid">识别存疑</span>' : "") + '</div>' +
      '<div class="rpt-stem">' + esc(it.stem) + '</div>' +
      (it.options && it.options.length ? '<div class="rpt-opts">' + it.options.map(function (o) { return '<span>' + esc(o.k + ". " + o.v) + '</span>'; }).join("") + '</div>' : "") +
      '<div class="rpt-ans">正确答案：<b>' + esc(it.answer || "—") + '</b>　我的作答：<i>' + esc(it.blank ? "未作答" : (it.mine || "—")) + '</i></div>' +
      (it.analysis ? '<div class="rpt-ana">' + esc(it.analysis) + '</div>' : "") +
      (it.tip ? '<div class="rpt-tip">抓手：' + esc(it.tip) + '</div>' : "") +
      '</div>';
  }

  function questions(st, filter) {
    var list = st.items;
    if (filter === "wrong") list = list.filter(function (it) { return it.ok === false; });
    else if (filter === "blank") list = list.filter(function (it) { return it.blank; });
    var flt = [["all", "全部 " + st.total], ["wrong", "只看错题 " + st.wrong], ["blank", "未作答 " + st.blank]].map(function (x) {
      return '<button class="rpt-tab' + (filter === x[0] ? " active" : "") + '" data-act="qfilter" data-f="' + x[0] + '">' + x[1] + '</button>';
    }).join("");
    return '<div class="rpt-flt rpt-toolbar">' + flt + '</div>' +
      (list.length ? list.map(function (it, i) { return qCard(it, i); }).join("") : '<p class="rpt-note">这一栏没有题目。</p>');
  }

  function weakPage(st) {
    var cs = clusters(st);
    if (!cs.length) return '<p class="rpt-note">本次没有错题。建议直接进入间隔重复，保持手感。</p>';
    return '<div class="rpt-note">不是“哪章错得多”，而是“哪种判断动作没建立”。下面 ' + cs.length + ' 组聚类覆盖了 ' + st.wrong + ' 道失分题。</div>' +
      cs.map(function (c, i) {
        return '<div class="rpt-cluster"><div class="top"><b>' + (i + 1) + '. ' + esc(c.name) + '</b><span class="cnt">' + c.count + ' 题</span></div>' +
          '<div class="why"><b>错在哪：</b>' + esc(c.why) + '</div>' +
          '<div class="fix"><b>怎么改：</b>' + esc(c.fix) + '</div>' +
          '<div style="margin-top:8px">' + c.items.map(function (it) { return qCard(it); }).join("") + '</div></div>';
      }).join("") +
      '<h2 class="rpt-h">提分建议</h2>' + suggestionHtml(st);
  }

  function selftest(st, key) {
    var rows = st.kps.map(function (k, i) {
      var sel = getRate(key, k.name);
      function opt(v, label) { return '<option value="' + v + '"' + (sel === v ? " selected" : "") + '>' + label + '</option>'; }
      return '<tr><td class="c">' + (i + 1) + '</td><td>' + esc(k.name) + '</td><td class="c">' + k.total + '</td><td class="c">' + k.wrong + '</td><td class="c">' + k.rate + '%</td>' +
        '<td class="c"><select data-rate="1" data-kp="' + esc(k.name) + '">' + opt("", "—") + opt("0", "未掌握") + opt("1", "模糊") + opt("2", "已掌握") + '</select></td></tr>';
    }).join("");
    var rated = st.kps.filter(function (k) { return getRate(key, k.name) !== ""; }).length;
    return '<div class="rpt-note">逐条自评，系统会存在这台设备上。已自评 ' + rated + ' / ' + st.kps.length + ' 个知识点。<button class="link-btn" data-act="rt-csv" style="margin-left:8px">导出 CSV</button></div>' +
      '<table class="rpt-table"><thead><tr><th class="c">#</th><th>知识点</th><th class="c">题量</th><th class="c">错题</th><th class="c">正确率</th><th class="c">自评</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="rpt-note">自评标准：能用自己的话讲清定义并排除干扰项 = 已掌握；见过但说不全 = 模糊；完全没印象 = 未掌握。</p>';
  }

  function paper(ctx, st) {
    var p = paperOf(st);
    var qs = p.items.map(function (it, i) {
      return '<div class="rpt-q"><div class="rpt-qtag"><span>' + (i + 1) + '.</span><span class="rpt-badge">' + esc(it.type) + '</span><span class="rpt-badge">' + typeScore(it.type) + ' 分</span></div>' +
        '<div class="rpt-stem">' + esc(it.stem) + '</div>' +
        (it.options && it.options.length ? '<div class="rpt-opts">' + it.options.map(function (o) { return '<span>' + esc(o.k + ". " + o.v) + '</span>'; }).join("") + '</div>' : "") +
        '</div>';
    }).join("");
    return '<div class="rpt-paper"><div class="rpt-paper-head"><div class="rpt-paper-title">' + esc(ctx.title || "导入试卷") + ' · 过关测试卷 A 卷</div>' +
      '<div class="rpt-paper-meta">满分 ' + p.total + ' 分 · 建议 40 分钟<br>过关线 ' + p.pass + ' 分（85%）</div></div>' +
      '<div class="rpt-note">本卷由本次错题自动生成：先遮住答案独立做，做完再对下方答案。单选/判断每题 2 分，多选每题 3 分。</div>' +
      '<div class="rpt-paper">' + qs + '</div></div>' +
      '<h2 class="rpt-h">答案与解析</h2>' + p.items.map(function (it, i) {
        return '<div class="rpt-q"><div class="rpt-qtag"><span>第 ' + (i + 1) + ' 题（原第 ' + esc(it.no) + ' 题）</span></div>' +
          '<div class="rpt-ans">答案：<b>' + esc(it.answer || "—") + '</b></div>' +
          (it.analysis ? '<div class="rpt-ana">' + esc(it.analysis) + '</div>' : "") + '</div>';
      }).join("");
  }
  /* ---------------- 对外 ---------------- */
  function render(ctx, opts) {
    opts = opts || {};
    var st = compute(ctx);
    if (!st.total) {
      return shell('<div class="rpt-note">没有可分析的题目。请返回“校对题目”，确认已识别出题目并填写答案后再生成报告。</div>');
    }
    var tab = opts.tab || "overview";
    var tabs = [["overview", "学习总览"], ["questions", "逐题解析"], ["weak", "薄弱点分析"], ["selftest", "自测表"], ["paper", "过关卷 A"]];
    var tabHtml = '<div class="rpt-toolbar">' + tabs.map(function (t) {
      return '<button class="rpt-tab' + (tab === t[0] ? " active" : "") + '" data-act="rtab" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join("") + '</div>';
    var body = tab === "questions" ? questions(st, opts.filter || "all")
      : tab === "weak" ? weakPage(st)
      : tab === "selftest" ? selftest(st, ctx.key || "")
      : tab === "paper" ? paper(ctx, st)
      : overview(ctx, st);
    var actions = '<div class="rpt-actions">' +
      '<button class="btn btn-sm" data-act="rt-download">下载完整报告 HTML</button>' +
      '<button class="btn btn-sm" data-act="rt-print">打印 / 另存 PDF</button>' +
      '<button class="btn btn-sm" data-act="rt-paper">打印 A 卷</button>' +
      '</div>';
    return shell(tabHtml + actions + body);
  }

  function docInner(ctx) {
    var st = compute(ctx);
    var p = paperOf(st);
    var allQ = st.items.map(function (it) { return qCard(it); }).join("");
    var weakHtml = clusters(st).map(function (c, i) {
      return '<div class="rpt-cluster"><div class="top"><b>' + (i + 1) + '. ' + esc(c.name) + '</b><span class="cnt">' + c.count + ' 题</span></div>' +
        '<div class="why"><b>错在哪：</b>' + esc(c.why) + '</div><div class="fix"><b>怎么改：</b>' + esc(c.fix) + '</div></div>';
    }).join("");
    var paperQs = p.items.map(function (it, i) {
      return '<div class="rpt-q"><div class="rpt-qtag"><span>' + (i + 1) + '.</span><span class="rpt-badge">' + esc(it.type) + '</span><span class="rpt-badge">' + typeScore(it.type) + ' 分</span></div>' +
        '<div class="rpt-stem">' + esc(it.stem) + '</div>' +
        (it.options && it.options.length ? '<div class="rpt-opts">' + it.options.map(function (o) { return '<span>' + esc(o.k + ". " + o.v) + '</span>'; }).join("") + '</div>' : "") + '</div>';
    }).join("");
    var answerHtml = p.items.map(function (it, i) {
      return '<div class="rpt-q"><div class="rpt-qtag"><span>第 ' + (i + 1) + ' 题</span><span class="rpt-badge">' + esc(kpOf(it)) + '</span></div>' +
        '<div class="rpt-ans">答案：<b>' + esc(it.answer || "—") + '</b>　你的作答：<i>' + esc(it.blank ? "未作答" : (it.mine || "—")) + '</i></div>' +
        (it.analysis ? '<div class="rpt-ana">' + esc(it.analysis) + '</div>' : "") + '</div>';
    }).join("");
    var rateRows = st.kps.map(function (k, i) {
      return '<tr><td class="c">' + (i + 1) + '</td><td>' + esc(k.name) + '</td><td class="c">' + k.total + '</td><td class="c">' + k.wrong + '</td><td class="c">' + k.rate + '%</td><td></td></tr>';
    }).join("");
    return '<div class="rpt">' +
      '<div class="rpt-note" style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><b>' + esc(ctx.title || "导入试卷") + ' · 学情分析报告</b><span>' + esc(ctx.date || fmtDate()) + ' · ' + esc(ctx.moduleName || "") + '</span></div>' +
      '<h2 class="rpt-h">一、学习总览</h2>' + kpis(st) +
      '<div class="rpt-note">本次共 ' + st.total + ' 题，答对 ' + st.correct + '，答错 ' + st.wrong + '，未作答 ' + st.blank + '；有效题量 ' + st.answered + '，正确率 <b>' + st.rate + '%</b>。' + (st.noKey ? ' 另有 ' + st.noKey + ' 题缺标准答案，未计入正确率。' : '') + '</div>' +
      typeTable(st) +
      '<h3 class="rpt-h3">最该先补的 6 块</h3>' + weakList(st, 6) +
      '<h2 class="rpt-h">二、四天提分计划</h2>' + plan(st) +
      '<h2 class="rpt-h">三、薄弱点分析与提分建议</h2>' +
      '<h3 class="rpt-h3">失分结构</h3>' +
      '<table class="rpt-table"><thead><tr><th>类型</th><th class="c">数量</th><th>说明</th></tr></thead><tbody>' +
      '<tr><td>知识性错误</td><td class="c">' + st.wrong + '</td><td>概念边界、定义、计算、多选漏项</td></tr>' +
      '<tr><td>作答问题</td><td class="c">' + st.blank + '</td><td>未作答 / 识别不清</td></tr>' +
      '<tr><td>缺标准答案</td><td class="c">' + st.noKey + '</td><td>不计入正确率，建议补答案</td></tr>' +
      '</tbody></table>' + weakHtml + suggestionHtml(st) +
      '<h2 class="rpt-h">四、逐题解析</h2>' + allQ +
      '<h2 class="rpt-h">五、知识点自测表</h2><p class="rpt-note">自评标准：能用自己的话讲清定义并排除干扰项 = 已掌握；见过但说不全 = 模糊；完全没印象 = 未掌握。</p>' +
      '<table class="rpt-table"><thead><tr><th class="c">#</th><th>知识点</th><th class="c">题量</th><th class="c">错题</th><th class="c">正确率</th><th class="c">自评（未掌握/模糊/已掌握）</th></tr></thead><tbody>' + rateRows + '</tbody></table>' +
      '<h2 class="rpt-h">六、过关测试卷 A 卷</h2>' +
      '<div class="rpt-paper-head"><div class="rpt-paper-title">' + esc(ctx.title || "导入试卷") + ' · A 卷</div><div class="rpt-paper-meta">满分 ' + p.total + ' 分 · 建议 40 分钟 · 过关 ' + p.pass + ' 分</div></div>' +
      '<p class="rpt-note">单选/判断每题 2 分，多选每题 3 分。先独立做，再看答案。</p>' + paperQs +
      '<h2 class="rpt-h">七、A 卷答案与解析</h2>' + answerHtml +
      '<div class="rpt-note" style="margin-top:20px">报告由错题诊所根据本次批改自动生成。AI 解析仅供参考，教材表述以你所用版本为准。建议按“四天计划”执行，第 4 天用 A 卷验收。</div>' +
      '<div style="margin-top:14px;color:#6f6a80;font-size:12px">生成时间：' + esc(new Date().toLocaleString("zh-CN")) + '</div>' +
      '</div>';
  }

  function standalone(ctx) {
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(ctx.title || "学情分析报告") + ' · 学情分析报告</title>' +
      '<style>body{margin:0;background:#f6f4fb;padding:22px}.rpt{max-width:960px;margin:0 auto;background:#fffefb;padding:36px 44px 50px;box-shadow:0 10px 40px rgba(35,25,60,.06)}' + CSS + '</style>' +
      '</head><body>' + docInner(ctx) + '</body></html>';
  }

  function safeName(s) {
    return String(s || "学情报告").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60);
  }
  function download(ctx) {
    var html = standalone(ctx);
    var blob = new Blob([html], { type: "text/html;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = safeName(ctx.title) + "_学情分析报告.html";
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    return true;
  }
  function printDoc(ctx) {
    var w = window.open("", "_blank");
    if (!w) return false;
    w.document.open();
    w.document.write(standalone(ctx));
    w.document.close();
    setTimeout(function () { try { w.focus(); w.print(); } catch (e) { } }, 450);
    return true;
  }
  function printPaper(ctx) {
    var st = compute(ctx);
    var p = paperOf(st);
    var qs = p.items.map(function (it, i) {
      return '<div class="rpt-q"><div class="rpt-qtag"><span>' + (i + 1) + '.</span><span class="rpt-badge">' + esc(it.type) + '</span><span class="rpt-badge">' + typeScore(it.type) + ' 分</span></div>' +
        '<div class="rpt-stem">' + esc(it.stem) + '</div>' +
        (it.options && it.options.length ? '<div class="rpt-opts">' + it.options.map(function (o) { return '<span>' + esc(o.k + ". " + o.v) + '</span>'; }).join("") + '</div>' : "") + '</div>';
    }).join("");
    var html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + esc(ctx.title) + ' A卷</title>' +
      '<style>body{margin:0;background:#fff;padding:18px}.rpt{max-width:900px;margin:0 auto}' + CSS + '</style></head><body><div class="rpt">' +
      '<div class="rpt-paper-head"><div class="rpt-paper-title">' + esc(ctx.title) + ' · 过关测试卷 A 卷</div><div class="rpt-paper-meta">满分 ' + p.total + ' 分 · 40 分钟<br>过关线 ' + p.pass + ' 分</div></div>' +
      '<p class="rpt-note">姓名：__________　日期：__________　得分：______</p>' + qs + '</div></body></html>';
    var w = window.open("", "_blank");
    if (!w) return false;
    w.document.open(); w.document.write(html); w.document.close();
    setTimeout(function () { try { w.focus(); w.print(); } catch (e) { } }, 400);
    return true;
  }
  function csv(ctx) {
    var st = compute(ctx);
    var lines = ["知识点,题量,错题,正确率,自评"];
    st.kps.forEach(function (k) {
      var rate = getRate(ctx.key || "", k.name);
      lines.push([k.name, k.total, k.wrong, k.rate + "%", rate === "2" ? "已掌握" : rate === "1" ? "模糊" : rate === "0" ? "未掌握" : ""].map(function (x) {
        return '"' + String(x).replace(/"/g, '""') + '"';
      }).join(","));
    });
    lines.push("");
    lines.push("题号,题型,知识点,正确答案,我的作答,判定");
    st.items.forEach(function (it) {
      lines.push([it.no, it.type, kpOf(it), it.answer || "", it.mine || "", it.ok === true ? "对" : it.ok === false ? "错" : "缺答案"].map(function (x) {
        return '"' + String(x).replace(/"/g, '""') + '"';
      }).join(","));
    });
    var blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = safeName(ctx.title) + "_自测表.csv";
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    return true;
  }

  window.JYReport = {
    render: render,
    compute: compute,
    download: download,
    print: printDoc,
    printPaper: printPaper,
    csv: csv,
    setRate: setRate,
    standalone: standalone
  };
})();
