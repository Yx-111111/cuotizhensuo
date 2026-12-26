/* 全题库刷题 · 独立模块（不依赖 app.js） */
(function () {
  "use strict";
  var DATA = window.JY_BANK || { sections: [], chapters: [] };
  var SEC = {}, SECLIST = DATA.sections || [];
  SECLIST.forEach(function (s) { SEC[s.id] = s; });
  var KEY = "jyx_bank_v1";
  var store = {};
  try { store = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { store = {}; }
  if (!store.rec) store.rec = {};
  if (!store.mod) store.mod = "all";
  var app = document.getElementById("app");
  var sub = document.getElementById("sub");
  var view = { mode: "list" };

  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function norm(s) {
    return String(s == null ? "" : s).toUpperCase()
      .replace(/[√✓]/g, "√").replace(/[×✗]/g, "×")
      .replace(/[，。；、：？！“”‘’（）()\s]/g, "");
  }
  function normJudge(s) {
    s = String(s == null ? "" : s).trim();
    if (/^(√|对|正确|t|true|yes|是)/i.test(s)) return "√";
    if (/^(×|错|错误|f|false|no|否)/i.test(s)) return "×";
    return s;
  }
  function optText(o) {
    if (o && typeof o === "object") return (o.k ? o.k + ". " : "") + (o.v || "");
    return String(o == null ? "" : o);
  }
  function rec(id) { return store.rec[id] || (store.rec[id] = { a: 0, c: 0, w: 0, last: 0 }); }
  function secStat(s) {
    var seen = 0, ok = 0, wrong = 0;
    s.questions.forEach(function (q) {
      var r = store.rec[q.id];
      if (r && r.a) { seen++; if (r.lastOk) ok++; else wrong++; }
    });
    return { seen: seen, ok: ok, wrong: wrong, total: s.questions.length };
  }
  function chaptersFor(mod) {
    return (DATA.chapters || []).filter(function (c) { return mod === "all" || c.module === mod; });
  }
  function modName(m) { return m === "psy" ? "教育心理学" : m === "edu" ? "教育学" : m === "real" ? "真题" : "全部"; }

  function renderList() {
    view = { mode: "list" };
    var mods = [{ id: "all", name: "全部" }, { id: "edu", name: "教育学" }, { id: "psy", name: "教育心理学" }, { id: "real", name: "真题" }];
    var chips = mods.map(function (m) {
      return '<button class="chip' + (store.mod === m.id ? " on" : "") + '" data-act="mod" data-mod="' + m.id + '">' + m.name + "</button>";
    }).join("");
    var html = '<div class="chips">' + chips + "</div>";
    var chs = chaptersFor(store.mod);
    if (!chs.length) html += '<div class="empty">这个模块还没有题库。</div>';
    chs.forEach(function (c) {
      var secs = (c.sections || []).map(function (id) { return SEC[id]; }).filter(Boolean);
      if (!secs.length) return;
      var total = 0, seen = 0, ok = 0;
      secs.forEach(function (s) { var st = secStat(s); total += st.total; seen += st.seen; ok += st.ok; });
      html += '<section class="ch-card"><div class="ch-head"><h2>' + esc(c.title) + '</h2><span class="meta">' +
        secs.length + " 节 · " + total + " 题 · 已练 " + seen + " 题" + (seen ? "（正确 " + ok + "）" : "") + "</span></div>";
      secs.forEach(function (s) {
        var st = secStat(s);
        var pct = st.total ? Math.round(st.seen / st.total * 100) : 0;
        html += '<div class="sec-row"><div class="t">' + esc(s.title) + '</div>' +
          '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
          '<div class="num">' + st.seen + "/" + st.total + " 题</div>" +
          '<a class="btn2 primary" href="#/s/' + s.id + '">开始</a>' +
          (st.wrong ? '<a class="btn2" href="#/w/' + s.id + '">错题 ' + st.wrong + "</a>" : "") +
          "</div>";
      });
      html += "</section>";
    });
    app.innerHTML = html;
    sub.textContent = "共 " + SECLIST.length + " 节 / " + SECLIST.reduce(function (n, s) { return n + s.questions.length; }, 0) + " 题 · 练习记录只存本机";
  }

  function start(secId, onlyWrong) {
    var s = SEC[secId];
    if (!s) { location.hash = "#/"; return; }
    var list = s.questions.slice();
    if (onlyWrong) list = list.filter(function (q) { var r = store.rec[q.id]; return r && r.lastOk === false; });
    if (!list.length) { app.innerHTML = '<div class="empty">本节还没有错题记录，先去练一遍吧。<p style="margin-top:12px"><a class="btn2 primary" href="#/s/' + secId + '">开始练习</a></p></div>'; return; }
    view = { mode: "practice", sec: s, list: list, i: 0, sel: [], submitted: false, okCount: 0, answered: 0, onlyWrong: onlyWrong };
    renderQ();
  }

  function renderQ() {
    var s = view.sec, q = view.list[view.i];
    if (!q) return renderSummary();
    view.sel = []; view.submitted = false;
    var type = q.type || "单选";
    var tagCls = type === "判断" ? "judge" : (type === "填空" ? "fill" : "");
    var html = '<div class="bk-top"><div><h1 style="font-size:20px">' + esc(s.title) + '</h1><div class="sub">' +
      esc(s.chapterTitle) + " · 第 " + (view.i + 1) + "/" + view.list.length + " 题" + (view.onlyWrong ? " · 只练错题" : "") + "</div></div>" +
      '<a class="btn2 bk-back" href="#/">← 题库</a></div>' +
      '<div class="pbar"><i style="width:' + Math.round(view.i / view.list.length * 100) + '%"></i></div>' +
      '<div class="qbox"><div class="qmeta"><span class="tag ' + tagCls + '">' + esc(type) + "</span>" +
      (q.kp ? '<span>考点：' + esc(q.kp) + "</span>" : "") + '<span style="margin-left:auto">第 ' + q.no + " 题</span></div>" +
      '<div class="stem">' + esc(q.stem) + "</div>";
    if (type === "判断") {
      html += '<div class="opts"><div class="opt" data-act="sel" data-v="√">√ 正确</div><div class="opt" data-act="sel" data-v="×">× 错误</div></div>';
    } else if (type === "填空") {
      html += '<div class="fillrow"><input id="fillInput" placeholder="输入答案，多个空用顿号或逗号隔开" autocomplete="off"></div>';
    } else {
      html += '<div class="opts">' + (q.options.length ? q.options.map(function (o) {
        var os = optText(o);
        var letter = (os.match(/^([A-E])[.、．]/) || [])[1] || "";
        return '<div class="opt" data-act="sel" data-v="' + letter + '">' + esc(os) + "</div>";
      }).join("") : '<div class="empty" style="padding:18px">这道题原卷没有录入选项，可直接看答案回忆。</div>') + "</div>";
    }
    html += '<div class="acts"><button class="btn2 primary" data-act="submit">提交</button>' +
      '<button class="btn2 ghost" data-act="prev"' + (view.i === 0 ? " disabled" : "") + ">上一题</button>" +
      '<button class="btn2 ghost" data-act="next">下一题</button></div>' +
      '<div class="res" id="res"></div></div>';
    app.innerHTML = html;
    sub.textContent = "选择后提交，立刻看答案和解析";
  }

  function selectedAnswer() {
    var q = view.list[view.i], type = q.type || "单选";
    if (type === "填空") { var el = document.getElementById("fillInput"); return el ? el.value.trim() : ""; }
    return view.sel.slice().sort().join("");
  }

  function isCorrect(user, ans, type) {
    if (!ans) return false;
    if (type === "填空") {
      var u = norm(user), a = norm(ans);
      if (!u) return false;
      if (u === a) return true;
      if (u.length >= 2 && (a.indexOf(u) >= 0 || u.indexOf(a) >= 0)) return true;
      return false;
    }
    if (type === "判断") return normJudge(user) === normJudge(ans);
    return norm(user) === norm(ans);
  }

  function submit() {
    if (view.submitted) return;
    var q = view.list[view.i], type = q.type || "单选";
    var user = selectedAnswer();
    if (!user) { flash("先选答案或填写内容"); return; }
    var ok = isCorrect(user, q.answer, type);
    view.submitted = true;
    var r = rec(q.id);
    r.a++; r.last = Date.now(); r.lastOk = ok; r.lastUser = user;
    if (ok) { r.c++; view.okCount++; } else { r.w++; }
    view.answered++;
    save();
    var res = document.getElementById("res");
    var cls = ok ? "ok" : "no";
    var verdict = ok ? "✓ 答对了" : "✗ 答错了";
    var ans = q.answer || "（暂无）";
    if (type === "判断") ans = normJudge(ans) === "√" ? "√ 正确" : normJudge(ans) === "×" ? "× 错误" : ans;
    var ana = q.analysis ? '<div class="ana"><span class="lab">解析：</span>' + esc(q.analysis) + "</div>" : '<div class="ana" style="color:#64748b">这题来自题库，暂时没有逐题解析；先记住正确答案，再回错题站看同类题。</div>';
    var tip = q.tip ? '<div class="ana"><span class="lab">易错点：</span>' + esc(q.tip) + "</div>" : "";
    res.className = "res " + cls;
    res.innerHTML = "<b>" + verdict + "</b>　你的答案：<b>" + esc(user) + "</b>　正确答案：<b>" + esc(ans) + "</b>" + ana + tip;
    // mark options
    Array.prototype.forEach.call(document.querySelectorAll(".opt"), function (el) {
      var v = el.getAttribute("data-v");
      if (v === ans || (ans.indexOf(v) >= 0 && v)) el.classList.add("ok");
      else if (view.sel.indexOf(v) >= 0) el.classList.add("no");
      el.setAttribute("data-act", "");
    });
    var btn = document.querySelector('[data-act="submit"]'); if (btn) btn.disabled = true;
    var nx = document.querySelector('[data-act="next"]');
    if (nx && view.i >= view.list.length - 1) nx.textContent = "看结果";
  }

  function next() {
    if (!view.submitted && view.i < view.list.length) { submit(); return; }
    if (view.i >= view.list.length - 1) return renderSummary();
    view.i++; renderQ();
  }
  function prev() { if (view.i > 0) { view.i--; renderQ(); } }

  function renderSummary() {
    var answered = view.answered || 0, ok = view.okCount || 0;
    var pct = answered ? Math.round(ok / answered * 100) : 0;
    var wrongIds = view.list.filter(function (q) { var r = store.rec[q.id]; return r && r.lastOk === false; });
    var html = '<div class="bk-top"><div><h1 style="font-size:20px">' + esc(view.sec.title) + ' · 本次结果</h1>' +
      '<div class="sub">' + esc(view.sec.chapterTitle) + "</div></div>" +
      '<a class="btn2 bk-back" href="#/">← 题库</a></div>' +
      '<div class="sum"><div class="big">' + (answered ? pct + "%" : "—") + '</div>' +
      '<p>已答 ' + answered + " 题，答对 " + ok + " 题，答错 " + (answered - ok) + " 题。</p>" +
      '<div class="acts"><button class="btn2 primary" data-act="restart">再练本节</button>' +
      (wrongIds.length ? '<button class="btn2" data-act="wrong">只练本次错题（' + wrongIds.length + '）</button>' : "") +
      '<a class="btn2 ghost" href="#/">返回题库目录</a></div></div>';
    app.innerHTML = html;
    view.mode = "summary";
  }

  function flash(msg) {
    var t = document.createElement("div");
    t.textContent = msg;
    t.style.cssText = "position:fixed;left:50%;bottom:30px;transform:translateX(-50%);background:#0f172a;color:#fff;padding:9px 16px;border-radius:999px;font-size:13px;z-index:99";
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 1600);
  }

  function route() {
    var h = location.hash.replace(/^#\/?/, "");
    var m = h.match(/^([sw])\/(.+)$/);
    if (m) start(decodeURIComponent(m[2]), m[1] === "w");
    else renderList();
  }

  app.addEventListener("click", function (e) {
    var el = e.target.closest("[data-act]");
    if (!el) return;
    var act = el.getAttribute("data-act");
    if (act === "mod") { store.mod = el.getAttribute("data-mod"); save(); renderList(); return; }
    if (act === "sel") {
      if (view.submitted) return;
      var q = view.list[view.i], type = q.type || "单选";
      var v = el.getAttribute("data-v");
      if (type === "多选") {
        var idx = view.sel.indexOf(v);
        if (idx >= 0) view.sel.splice(idx, 1); else view.sel.push(v);
      } else view.sel = [v];
      Array.prototype.forEach.call(document.querySelectorAll(".opt"), function (o) {
        o.classList.toggle("sel", view.sel.indexOf(o.getAttribute("data-v")) >= 0);
      });
      return;
    }
    if (act === "submit") { submit(); return; }
    if (act === "next") { next(); return; }
    if (act === "prev") { prev(); return; }
    if (act === "restart") { start(view.sec.id, false); return; }
    if (act === "wrong") {
      var ids = view.list.filter(function (q) { var r = store.rec[q.id]; return r && r.lastOk === false; }).map(function (q) { return q.id; });
      var sec = view.sec; var list = sec.questions.filter(function (q) { return ids.indexOf(q.id) >= 0; });
      view = { mode: "practice", sec: sec, list: list, i: 0, sel: [], submitted: false, okCount: 0, answered: 0, onlyWrong: true };
      renderQ();
    }
  });
  document.addEventListener("keydown", function (e) {
    if (view.mode !== "practice") return;
    if (e.key === "Enter") { e.preventDefault(); if (view.submitted) next(); else submit(); }
    if (e.key === "ArrowRight") next();
    if (e.key === "ArrowLeft") prev();
  });
  window.addEventListener("hashchange", route);
  route();
})();
