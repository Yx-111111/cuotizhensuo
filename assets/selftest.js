/* ============================================================
   自测背诵 · assets/selftest.js
   数据：window.JY_SELFTEST（data/selftest.js）
   交互：遮挡答案 → 显示 → 会 / 不会 → 下一题；进度存 localStorage
   ============================================================ */
(function () {
  "use strict";
  var D = window.JY_SELFTEST || { subjects: [] };
  var KEY = "jyx_st_v1";
  var S = { subject: null, deck: null, idx: 0, order: [], revealed: false, onlyUnknown: false, mode: "card", shuffled: false };

  function esc(s) { return window.JY.esc(s); }
  function toast(m) { window.JY.toast(m); }
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } }
  function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { } }
  function mark(deckId, n) { var all = load(); (all[deckId] = all[deckId] || {})[n] = 1; all[deckId][n + "_"] = (all[deckId][n + "_"] || 0) + 1; save(all); }
  function unmark(deckId, n) { var all = load(); (all[deckId] = all[deckId] || {})[n] = 0; save(all); }
  function known(deckId, n) { var all = load(); return !!(all[deckId] && all[deckId][n]); }
  function resetDeck(deckId) { var all = load(); delete all[deckId]; save(all); }

  function allDecks() {
    var out = [];
    D.subjects.forEach(function (s) {
      s.decks.forEach(function (d) { out.push({ subject: s, deck: d }); });
    });
    return out;
  }
  function deckById(id) {
    var hit = null;
    allDecks().forEach(function (x) { if (x.deck.id === id) hit = x; });
    return hit;
  }

  /* ---------------- 首页 ---------------- */
  function render() {
    var hash = location.hash.replace(/^#\/?/, "");
    var parts = hash.split("/");
    if (parts[0] === "selftest" && parts[1] === "deck" && parts[2]) return deckPage(parts[2]);
    return indexPage();
  }

  function indexPage() {
    var totals = allDecks().reduce(function (a, x) {
      a.total += x.deck.items.length;
      a.done += x.deck.items.filter(function (it) { return known(x.deck.id, it.n); }).length;
      return a;
    }, { total: 0, done: 0 });
    var pct = totals.total ? Math.round(totals.done / totals.total * 100) : 0;

    var tabs = D.subjects.map(function (s) {
      var n = s.decks.reduce(function (a, d) { return a + d.items.length; }, 0);
      var on = (S.subject || "edu") === s.id;
      return '<button class="st-tab ' + (on ? "on" : "") + '" data-act="subject" data-id="' + s.id + '">' +
        esc(s.name) + '<em>' + n + '</em></button>';
    }).join("");

    var subj = D.subjects.filter(function (s) { return s.id === (S.subject || "edu"); })[0] || D.subjects[0];
    var body;
    if (!subj) body = '<p class="muted">没有数据。</p>';
    else if (subj.pending && !subj.decks.length) {
      body = '<div class="card st-pending"><b>' + esc(subj.name) + ' · 待上线</b><p class="muted">' + esc(subj.pending) + '</p></div>';
    } else {
      var byCh = {};
      subj.decks.forEach(function (d) { (byCh[d.chapterTitle] = byCh[d.chapterTitle] || []).push(d); });
      body = Object.keys(byCh).map(function (ch) {
        var decks = byCh[ch];
        var cards = decks.map(function (d) {
          var done = d.items.filter(function (it) { return known(d.id, it.n); }).length;
          var p = d.items.length ? Math.round(done / d.items.length * 100) : 0;
          return '<a class="st-deck" href="#/selftest/deck/' + d.id + '">' +
            '<div class="st-deck-top"><b>' + esc(d.title) + '</b><span>' + d.items.length + ' 题</span></div>' +
            '<div class="progress-track"><span style="width:' + p + '%"></span></div>' +
            '<div class="st-deck-meta"><span>已记住 ' + done + '/' + d.items.length + '</span><span>' + p + '%</span></div>' +
            '</a>';
        }).join("");
        return '<section class="st-chapter"><h3>' + esc(ch) + '</h3><div class="st-decks">' + cards + '</div></section>';
      }).join("");
    }

    return '<div class="page-head"><div><h1>自测背诵</h1><p>先遮住答案，说出来再对。答不上的标记“不会”，下一轮只练这些。</p></div></div>' +
      '<div class="card st-hero">' +
      '<div class="st-hero-num">' + totals.done + '<small>/' + totals.total + '</small></div>' +
      '<div class="st-hero-body"><b>已记住的题</b><div class="progress-track"><span style="width:' + pct + '%"></span></div>' +
      '<span class="muted small">数据来源：教育学各章各节 PDF 末尾自测表、心理学各章 PDF 末尾自测表、法学各章逻辑图自测表。</span></div>' +
      '</div>' +
      '<div class="st-tabs">' + tabs + '</div>' +
      body;
  }

  /* ---------------- 背诵页 ---------------- */
  function deckPage(id) {
    var hit = deckById(id);
    if (!hit) return '<div class="empty"><h3>没有这个自测</h3><p><a class="btn btn-primary" href="#/selftest">回到自测表</a></p></div>';
    var d = hit.deck;
    if (!S.order.length || S.deck !== id) startDeck(d);
    S.deck = id;

    if (S.mode === "list") return listView(d, hit.subject);

    var cur = S.order[S.idx];
    var total = S.order.length;
    var doneCount = d.items.filter(function (it) { return known(d.id, it.n); }).length;
    var p = total ? Math.round((S.idx) / total * 100) : 0;

    var card;
    if (!cur) {
      var allKnown = d.items.filter(function (it) { return known(d.id, it.n); }).length;
      card = '<div class="card st-done"><div class="st-done-num">' + allKnown + '/' + d.items.length + '</div>' +
        '<b>这一组走完了</b><p class="muted">记住的题会一直标绿；不确定的再刷一轮。</p>' +
        '<div class="st-actions"><button class="btn btn-primary" data-act="restart">再来一轮</button>' +
        '<button class="btn" data-act="onlyUnknown">只练不会的</button>' +
        '<a class="btn" href="#/selftest">回自测表</a></div></div>';
    } else {
      card = '<div class="st-card">' +
        '<div class="st-card-top"><span>第 ' + (S.idx + 1) + ' / ' + total + ' 题</span>' +
        '<span class="st-known">已记住 ' + doneCount + '/' + d.items.length + '</span></div>' +
        '<div class="st-q">' + esc(cur.q) + '</div>' +
        '<div class="st-a ' + (S.revealed ? "show" : "") + '" data-act="reveal">' +
        '<div class="st-a-label">答案</div>' +
        '<div class="st-a-text">' + esc(cur.a) + '</div>' +
        '<div class="st-a-mask">' + (S.revealed ? "" : '<span>想好了再点，显示答案</span>') + '</div>' +
        '</div>' +
        '<div class="st-actions">' +
        (S.revealed
          ? '<button class="btn btn-primary" data-act="know">记住了（→）</button><button class="btn" data-act="nope">没记住</button>'
          : '<button class="btn btn-primary" data-act="reveal">显示答案（空格）</button>') +
        '<button class="btn" data-act="skip">跳过</button>' +
        '</div>' +
        '<div class="st-hint muted small">快捷键：空格显示答案 · 1 记住了 · 2 没记住</div>' +
        '</div>';
    }

    return '<div class="st-top"><a class="btn btn-sm" href="#/selftest">← 自测表</a>' +
      '<div class="st-title"><b>' + esc(d.title) + '</b><span class="muted small">' + esc(hit.subject.name) + ' · ' + esc(d.chapterTitle) + '</span></div>' +
      '<div class="st-tools">' +
      '<button class="btn btn-sm ' + (S.shuffled ? "on" : "") + '" data-act="shuffle">打乱</button>' +
      '<button class="btn btn-sm ' + (S.onlyUnknown ? "on" : "") + '" data-act="onlyUnknown">只看不会</button>' +
      '<button class="btn btn-sm" data-act="list">列表</button>' +
      '</div></div>' +
      '<div class="progress-track st-bar"><span style="width:' + p + '%"></span></div>' +
      card;
  }

  function listView(d, subject) {
    var items = d.items.map(function (it) {
      var k = known(d.id, it.n);
      return '<details class="st-li ' + (k ? "ok" : "") + '"' + (k ? "" : "") + '>' +
        '<summary><span class="st-li-n">' + it.n + '</span><span class="st-li-q">' + esc(it.q) + '</span>' +
        (k ? '<span class="st-li-ok">✓</span>' : '') + '</summary>' +
        '<div class="st-li-a">' + esc(it.a) + '</div></details>';
    }).join("");
    return '<div class="st-top"><a class="btn btn-sm" href="#/selftest">← 自测表</a>' +
      '<div class="st-title"><b>' + esc(d.title) + '</b><span class="muted small">' + esc(subject.name) + '</span></div>' +
      '<div class="st-tools"><button class="btn btn-sm" data-act="card">卡片模式</button>' +
      '<button class="btn btn-sm" data-act="reset">清空进度</button></div></div>' +
      '<div class="st-list">' + items + '</div>';
  }

  function startDeck(d, onlyUnknown) {
    var list = d.items.slice();
    if (onlyUnknown) list = list.filter(function (it) { return !known(d.id, it.n); });
    if (S.shuffled) {
      for (var i = list.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var t = list[i]; list[i] = list[j]; list[j] = t;
      }
    }
    S.order = list; S.idx = 0; S.revealed = false;
  }

  function currentDeck() {
    var hit = deckById(S.deck);
    return hit ? hit.deck : null;
  }

  /* ---------------- 事件 ---------------- */
  function mount() {
    var root = document.getElementById("stRoot");
    if (!root) return;
    if (!handlerBound) { document.addEventListener("keydown", handler); handlerBound = true; }
    if (root.dataset.bound) { paint(); return; }
    root.dataset.bound = "1";
    root.addEventListener("click", function (e) {
      var el = e.target.closest("[data-act]");
      if (!el) return;
      var act = el.dataset.act;
      var d = currentDeck();
      if (act === "subject") { S.subject = el.dataset.id; S.deck = null; S.order = []; window.JY.reload(); return; }
      if (!d) return;
      if (act === "reveal") { S.revealed = true; paint(); }
      else if (act === "know") { var cur = S.order[S.idx]; if (cur) mark(d.id, cur.n); S.idx++; S.revealed = false; paint(); }
      else if (act === "nope") { var c2 = S.order[S.idx]; if (c2) unmark(d.id, c2.n); S.idx++; S.revealed = false; paint(); }
      else if (act === "skip") { S.idx++; S.revealed = false; paint(); }
      else if (act === "restart") { startDeck(d, S.onlyUnknown); paint(); }
      else if (act === "onlyUnknown") { S.onlyUnknown = !S.onlyUnknown; startDeck(d, S.onlyUnknown); paint(); }
      else if (act === "shuffle") { S.shuffled = !S.shuffled; startDeck(d, S.onlyUnknown); paint(); }
      else if (act === "list") { S.mode = "list"; window.JY.reload(); }
      else if (act === "card") { S.mode = "card"; startDeck(d, S.onlyUnknown); window.JY.reload(); }
      else if (act === "reset") { if (!confirm("清空这一组的记忆进度？")) return; resetDeck(d.id); window.JY.reload(); }
    });
  }

  function handler(e) {
    if (!S.deck || S.mode !== "card") return;
    if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if (e.code === "Space") { e.preventDefault(); if (!S.revealed) { S.revealed = true; paint(); } }
    else if (e.key === "1" && S.revealed) {
      var d = currentDeck(); var cur = S.order[S.idx];
      if (d && cur) mark(d.id, cur.n);
      S.idx++; S.revealed = false; paint();
    } else if (e.key === "2" && S.revealed) {
      var d2 = currentDeck(); var c2 = S.order[S.idx];
      if (d2 && c2) unmark(d2.id, c2.n);
      S.idx++; S.revealed = false; paint();
    }
  }

  function paint() {
    var root = document.getElementById("stRoot");
    if (!root) return;
    root.innerHTML = render();
  }

  // 路由切换时重置键盘监听，避免重复绑定
  var handlerBound = false;
  window.JYSelftest = {
    render: function () { return '<div id="stRoot">' + render() + '</div>'; },
    mount: mount
  };

  try {
    if (location.hash.indexOf("#/selftest") === 0 && window.JY) window.JY.reload();
  } catch (e) { }
})();
