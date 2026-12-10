/* ============================================================
   上传批改 · assets/import.js
   依赖：window.JY（app.js 暴露）、本地服务 /api/*
   ============================================================ */
(function () {
  "use strict";

  var S = {
    step: 1,
    busy: "",
    error: "",
    fileName: "",
    pages: [],
    items: [],
    aiUsed: false,
    graded: false,
    moduleId: "psy",
    saveAs: "",
    ai: null,
    serverOK: false,
    reportTab: "overview",
    qFilter: "all",
    reportKey: "",
    doc: null,
    aiTest: "",
    lastErr: "",
    settingsOpen: false
  };
  var pdfWorkerLoading = null;

  function esc(s) { return window.JY.esc(s); }
  function toast(m) { window.JY.toast(m); }

  function friendlyErr(e) {
    var m = e && e.message ? e.message : String(e);
    if (/403|Access to model denied|eligible for using the model|Unpurchased/i.test(m)) {
      return "模型接口拒绝（403）：当前 Key 没有开通这个模型，或额度不足。推荐直接用本地 AI 版（http://127.0.0.1:8787/），它会走电脑上已接好的 deepseek-v4.1-flash；如果仍报错，先确认本地服务在运行。原始报错：" + m;
    }
    return m;
  }

  /* ---------------- 知识点 → 教材章节 归类 ----------------
     目标：导入的错题必须落进已有「章 → 节」里，不能每次新建一节。
     先按别名精确命中（如“终身教育”→第一章第一节 教育概述），
     再用节标题、关键词、已有专题标题做相似度匹配。 */
  var CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function cnorm(s) {
    return String(s || "").toLowerCase()
      .replace(/[\s\u3000]/g, "")
      .replace(/[，。、；：？！,.;:?!"'“”‘’（）()\[\]{}<>《》\-—_/\\|]/g, "");
  }
  function grams(s) {
    s = cnorm(s);
    var o = {};
    for (var i = 0; i < s.length - 1; i++) o[s.slice(i, i + 2)] = 1;
    return o;
  }
  function overlap(a, b) {
    var A = grams(a), B = grams(b), n = 0, t = 0;
    for (var k in A) { t++; if (B[k]) n++; }
    return t ? n / t : 0;
  }
  function scoreText(q, text) {
    q = cnorm(q); text = cnorm(text);
    if (!q || !text) return 0;
    if (text === q) return 1000;
    if (text.indexOf(q) >= 0) return 600 + Math.min(200, q.length * 3);
    if (q.indexOf(text) >= 0 && text.length >= 2) return 420 + Math.min(120, text.length * 3);
    return Math.round(overlap(q, text) * 260);
  }
  function chapterOf(secId) {
    var D = window.JY && window.JY.DATA;
    if (!D) return null;
    for (var i = 0; i < D.chapters.length; i++) {
      var ch = D.chapters[i];
      for (var j = 0; j < (ch.sections || []).length; j++) {
        if (ch.sections[j].id === secId) return { chapter: ch, section: ch.sections[j] };
      }
    }
    return null;
  }
  function topicsOf(secId) {
    var D = window.JY && window.JY.DATA;
    return D ? D.topics.filter(function (t) { return t.sec === secId; }) : [];
  }
  function findSection(moduleId, secId) {
    var D = window.JY && window.JY.DATA;
    if (!D) return null;
    for (var i = 0; i < D.chapters.length; i++) {
      var ch = D.chapters[i];
      if ((ch.module || "edu") !== moduleId) continue;
      for (var j = 0; j < (ch.sections || []).length; j++) {
        if (ch.sections[j].id === secId) return { chapter: ch, section: ch.sections[j] };
      }
    }
    return null;
  }
  function aliasPlace(moduleId, kp) {
    var C = window.JY_CURRICULUM;
    if (!C || !C.aliases) return null;
    var q = cnorm(kp);
    var best = null, bestLen = 0;
    for (var i = 0; i < C.aliases.length; i++) {
      var a = C.aliases[i];
      for (var j = 0; j < (a.keys || []).length; j++) {
        var k = cnorm(a.keys[j]);
        if (k && (q === k || q.indexOf(k) >= 0)) {
          // 同模块加分，跨模块只有在更长（更具体）匹配时才胜出
          var eff = k.length * 10 + (a.module === moduleId ? 30 : 0);
          if (eff > bestLen) { best = a; bestLen = eff; }
        }
      }
    }
    if (best) {
      var hit = findSection(best.module, best.sec);
      if (hit) return { sec: hit.section.id, chapter: hit.chapter, module: best.module, score: 999, topicTitle: best.topic || kp };
    }
    return null;
  }
  function classify(moduleId, kp, stem) {
    var D = window.JY && window.JY.DATA;
    if (!D) return null;
    var alias = aliasPlace(moduleId, kp);
    if (alias) return alias;

    var q = (kp || "").trim() || String(stem || "").slice(0, 24);
    if (!q) return null;
    var bestIn = null, bestAny = null;
    D.chapters.forEach(function (ch) {
      var sameModule = (ch.module || "edu") === moduleId;
      (ch.sections || []).forEach(function (sec) {
        var topics = topicsOf(sec.id);
        var parts = [ch.title, sec.title, sec.short || "", (sec.keywords || []).join(" ")];
        topics.forEach(function (t) {
          parts.push(t.title || "");
          parts.push((t.tags || []).join(" "));
          parts.push(t.oneLine || "");
        });
        var sc = scoreText(q, parts.join(" "));
        topics.forEach(function (t) {
          var n = cnorm(t.title);
          if (n && n === cnorm(q)) sc = Math.max(sc, 1400);
          else if (n && (n.indexOf(cnorm(q)) >= 0 || cnorm(q).indexOf(n) >= 0)) sc = Math.max(sc, 800);
        });
        sc += scoreText(q, ch.title) * 0.25;
        var cand = { sec: sec.id, chapter: ch, module: ch.module || "edu", score: sc };
        if (!bestAny || sc > bestAny.score) bestAny = cand;
        if (sameModule && (!bestIn || sc > bestIn.score)) bestIn = cand;
      });
    });
    if (bestIn && bestIn.score >= 12) return bestIn;
    // 跨模块：只有明显更强（得分远高于本模块、且绝对分够高）才改科，避免误伤
    if (bestAny && bestAny.score >= 40 && (!bestIn || bestAny.score >= bestIn.score * 2)) return bestAny;

    // 兜底：不新建节，放到该模块第一章第一节（或第一节“概述”）
    var first = null;
    D.chapters.forEach(function (ch) {
      if (first || (ch.module || "edu") !== moduleId) return;
      if ((ch.sections || []).length) first = { sec: ch.sections[0].id, chapter: ch, module: ch.module || "edu", score: 0 };
    });
    return first;
  }
  function findTopic(secId, kp) {
    var q = cnorm(kp);
    var list = topicsOf(secId);
    for (var i = 0; i < list.length; i++) if (cnorm(list[i].title) === q) return list[i];
    for (var j = 0; j < list.length; j++) {
      var n = cnorm(list[j].title);
      if (n && q && (n.indexOf(q) >= 0 || q.indexOf(n) >= 0) && Math.min(n.length, q.length) >= 3) return list[j];
    }
    return null;
  }

  /* ---------------- helpers ---------------- */
  function api(path, opts) {
    var f = (typeof fetch === "function") ? fetch : null;
    if (!f) return Promise.reject(new Error("当前浏览器不支持联网请求"));
    return f(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
        return j;
      });
    });
  }

  function splitQuestions(text) {
    text = normalizeInline(text);
    var lines = String(text || "").split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
    var items = [], cur = null;
    var re = /^(\d{1,2})\s*[.．、]\s*(.*)$/;
    lines.forEach(function (l) {
      // 跳过页眉/页脚/章节标题
      if (/^第[一二三四五六七八九十\d]+[章节部分]/.test(l) && !re.test(l)) return;
      if (/^[（(][一二三四五六七八九十][)）]\s*/.test(l) && l.length < 40) return;
      if (/^\d{1,3}$/.test(l)) return;
      var m = re.exec(l);
      if (m) {
        var no = parseInt(m[1], 10);
        if (no > 200) { m = null; }
      }
      if (m) {
        cur = { no: parseInt(m[1], 10), raw: m[2] };
        items.push(cur);
      } else if (cur) {
        cur.raw += l;
      }
    });
    return items.map(function (it, idx) {
      it.printed = it.no;
      var raw = it.raw.replace(/\s+/g, " ").trim();
      var type = "单选";
      if (/【判断】/.test(raw) || /^判断/.test(raw)) type = "判断";
      else if (/【多选】/.test(raw)) type = "多选";
      raw = raw.replace(/^【[^】]{1,12}】/, "");
      var opts = [];
      var idx = raw.search(/A\s*[.．]/);
      var stem = raw;
      if (idx > 0) {
        stem = raw.slice(0, idx).trim();
        var rest = raw.slice(idx);
        var re2 = /([A-E])\s*[.．]\s*/g, marks = [], mm;
        while ((mm = re2.exec(rest))) marks.push({ k: mm[1], i: mm.index, end: re2.lastIndex });
        marks.forEach(function (mk, i) {
          var e = i + 1 < marks.length ? marks[i + 1].i : rest.length;
          opts.push({ k: mk.k, v: rest.slice(mk.end, e).trim() });
        });
      }
      if (!opts.length) type = "判断";
      else if (type === "判断") type = "单选";
      if (/多选/.test(raw.slice(0, 20))) type = "多选";
      stem = stem.replace(/[（(]\s*[)）]\s*$/, "").trim();
      return { no: idx + 1, printed: it.printed, type: type, stem: stem, options: opts, mine: "", answer: "", analysis: "", tip: "", kp: "", ok: null };
    }).filter(function (it) {
      return it.stem && it.stem.length > 4 && !/^(参考答案|答案与解析|答案解析|答案|解析)\s*[:：]?/.test(it.stem);
    })
      .map(function (it, i) { it.no = i + 1; return it; });
  }

  /* PDF 文字层经常把整页题压成一行：1.xxxA.xxB.xxC.xxD.xx2.xxx…
     这里先按“题号 / 选项字母”断行，再交给上面的逐行解析。 */
  function normalizeInline(text) {
    text = String(text || "").replace(/\r/g, "");
    if (!text) return "";

    // 卷末的参考答案/答案解析不是题目，先切掉
    var cut = text.search(/(?:^|[\s。；;])(参考答案|答案解析|答案与解析|答案速查)/);
    if (cut > 0) {
      var tail = text.slice(cut);
      if (/(\d{1,2})\s*[.．、]\s*(答案|[A-E]|对|错)/.test(tail)) text = text.slice(0, cut);
    }

    // 题号前断行：前面不是数字，后面是中文/括号/【】
    text = text.replace(/(^|[^\d])(\d{1,2})\s*[.．、]\s*(?=[\u4e00-\u9fa5【（(])(?!答案|解析)/g, function (_, pre, no) {
      return pre + "\n" + no + ". ";
    });
    // 选项字母前断行
    text = text.replace(/([A-D])\s*[.．]\s*/g, "\n$1. ");
    return text;
  }

  function parseKeyText(text) {
    var out = {};
    // 形态零：1.答案：C  2.答案：A（很多答案解析 PDF 是这种）
    var reA = /(\d{1,2})\s*[.．、]\s*答案\s*[：:]?\s*([A-E]|对|错|正确|错误|√|×)/g, ma;
    while ((ma = reA.exec(String(text || "")))) {
      out[ma[1]] = ma[2].replace("正确", "对").replace("错误", "错").replace("√", "对").replace("×", "错");
    }
    String(text || "").split(/\n+/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      // 形态一：1.A 2.B 3.ABD
      var re = /(\d{1,2})\s*[.．、:：]\s*([A-E]{1,5}|对|错|√|×|正确|错误)/g, m;
      var hit = false;
      while ((m = re.exec(line))) {
        out[m[1]] = m[2].replace("正确", "对").replace("错误", "错").replace("√", "对").replace("×", "错");
        hit = true;
      }
      if (hit) return;
      // 形态二：1 A / 1-5 ABCDD
      var m2 = /^(\d{1,2})\s*[-—~]\s*(\d{1,2})\s+([A-E对错√×]{2,})/.exec(line);
      if (m2) {
        var a = +m2[1], b = +m2[2], seq = m2[3].split("");
        seq.forEach(function (v, i) { if (a + i <= b) out[a + i] = v.replace("√", "对").replace("×", "错"); });
      }
    });
    return out;
  }

  /* 答案 PDF 往往是“多天合并”：1-10、1-10… 重复编号。
     这里按出现顺序返回列表，再用“编号重新从 1 开始”分块，和题本逐块对齐。 */
  function parseKeyList(pages) {
    var list = [];
    pages.forEach(function (p, idx) {
      var t = String(p.text || "");
      // 去掉页首页码：第 2 页开头的“2 5.答案” → “5.答案”
      var pn = idx + 1;
      t = t.replace(new RegExp("^" + pn + "(?=\\d{1,2}\\s*[.．]\\s*答案)"), "");
      var re = /(\d{1,2})\s*[.．、]\s*答案\s*[：:]?\s*([A-E]|对|错|正确|错误|√|×)/g, m;
      while ((m = re.exec(t))) {
        list.push({ no: parseInt(m[1], 10), ans: m[2].replace("正确", "对").replace("错误", "错").replace("√", "对").replace("×", "错") });
      }
    });
    return list;
  }
  function restartBlocks(list, key) {
    var blocks = [], cur = [], last = 0;
    list.forEach(function (x) {
      var no = key ? x[key] : x.no;
      if (cur.length && no <= last) { blocks.push(cur); cur = []; }
      cur.push(x); last = no;
    });
    if (cur.length) blocks.push(cur);
    return blocks;
  }
  function applyKeyList(items, list) {
    if (!list || !list.length) return;
    var qb = restartBlocks(items.map(function (q) { return { no: q.printed || q.no, q: q }; }), "no");
    var ab = restartBlocks(list, "no");
    qb.forEach(function (block, bi) {
      var answers = ab[bi] || [];
      var byNo = {};
      answers.forEach(function (a) { byNo[a.no] = a.ans; });
      block.forEach(function (x, i) {
        var ans = byNo[x.no] || (answers[i] && answers[i].ans);
        if (ans && !x.q.answer) x.q.answer = ans;
      });
    });
  }

  function detectKey(pages) {
    var all = pages.map(function (p) { return p.text || ""; }).join("\n");
    var i = all.search(/(参考答案|答案解析|答案与解析|答案速查|参考答案与解析)/);
    var tail = i >= 0 ? all.slice(i) : all.slice(-1500);
    var key = parseKeyText(tail);
    // 答案 PDF 常见开头“2 5.答案：B”（页码 2 + 第 5 题），补一次去掉页首数字的解析
    if (!Object.keys(key).length) key = parseKeyText(all);
    return key;
  }

  function norm(v, type) {
    v = String(v == null ? "" : v).trim().toUpperCase();
    if (type === "判断") {
      if (v === "对" || v === "√" || v === "A" || v === "正确" || v === "T") return "对";
      if (v === "错" || v === "×" || v === "B" || v === "错误" || v === "F") return "错";
      return v;
    }
    return v.replace(/[^A-E]/g, "").split("").sort().join("");
  }

  function gradeList() {
    S.items.forEach(function (it) {
      if (!it.answer) { it.ok = null; return; }
      if (!it.mine) { it.ok = false; it.blank = true; return; }
      it.blank = false;
      it.ok = norm(it.mine, it.type) === norm(it.answer, it.type);
    });
  }

  function stats() {
    var t = { total: S.items.length, correct: 0, wrong: 0, blank: 0, noKey: 0 };
    var byType = {};
    S.items.forEach(function (it) {
      byType[it.type] = byType[it.type] || { name: it.type, total: 0, correct: 0, wrong: 0 };
      byType[it.type].total++;
      if (it.ok === null) { t.noKey++; return; }
      if (it.ok) { t.correct++; byType[it.type].correct++; }
      else if (it.blank) { t.blank++; t.wrong++; byType[it.type].wrong++; }
      else { t.wrong++; byType[it.type].wrong++; }
    });
    t.rate = t.total - t.noKey > 0 ? Math.round(t.correct / (t.total - t.noKey) * 1000) / 10 : 0;
    t.byType = Object.keys(byType).map(function (k) { return byType[k]; });
    return t;
  }

  /* ---------------- server / AI ---------------- */
  function checkServer() {
    if (!window.JYAI) { S.serverOK = false; S.ai = null; return Promise.resolve(null); }
    return window.JYAI.health(true).then(function (snap) {
      S.mode = snap.mode;
      S.serverOK = snap.mode === "server";
      S.ai = { ai: snap.ai, model: snap.model, mode: snap.mode, keyInvalid: !!snap.keyInvalid };
      return snap;
    }).catch(function () { S.serverOK = false; S.ai = null; return null; });
  }

  function fileToBase64(file) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).split(",")[1]); };
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  }

  function isPDF(name, type) { return /\.pdf$/i.test(name) || type === "application/pdf"; }
  function isImg(name, type) { return /^image\//.test(type) || /\.(jpe?g|png|webp|heic)$/i.test(name); }

  function parsePDF(file) {
    S.busy = "正在解析 PDF（" + file.name + "）…";
    paint();
    if (S.mode === "local") return localParse(file, !!S.autoAI);
    return fileToBase64(file).then(function (b64) {
      return api("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name, dataB64: b64 })
      });
    }).then(function (out) {
      S.pages = out.pages || [];
      S.items = splitQuestions((out.pages || []).map(function (p) { return p.text; }).join("\n"));
      applyKeyList(S.items, parseKeyList(S.pages));
      if (!S.items.some(function (it) { return it.answer; })) {
        var key = detectKey(S.pages);
        S.items.forEach(function (it) { if (key[it.no]) it.answer = key[it.no]; });
      }
      S.busy = ""; S.step = 2; S.graded = false;
      if (!S.items.length) S.error = "没有从 PDF 里识别出题目。扫描版（图片型）PDF 请用“AI 识别手写/整卷”模式。";
      paint();
    }).catch(function (e) {
      S.busy = ""; S.error = "解析失败：" + e.message; paint();
    });
  }

  /* ---------- 纯前端解析（无服务端，GitHub Pages / 手机直接用） ---------- */
  function localParse(file, needImages) {
    return file.arrayBuffer().then(function (buf) { return localParseBuffer(buf, !!needImages); });
  }

  function parsePDFWithAnswer(qFile, aFile) {
    S.busy = "正在解析题本和答案解析两个 PDF…";
    paint();
    return readPDFPages(qFile).then(function (qPages) {
      S.pages = qPages || [];
      S.items = splitQuestions(S.pages.map(function (p) { return p.text; }).join("\n"));
      return readPDFPages(aFile).then(function (aPages) {
        var list = parseKeyList(aPages || []);
        applyKeyList(S.items, list);
        if (!S.items.some(function (it) { return it.answer; })) {
          var key = detectKey(aPages || []);
          S.items.forEach(function (it) { if (key[it.no]) it.answer = key[it.no]; });
        }
        S.busy = ""; S.step = 2; S.graded = false;
        if (!S.items.length) S.error = "题本 PDF 里没有识别出题目；扫描版请用“AI 识别”。";
        paint();
        if (S.autoAI && S.ai && S.ai.ai && S.items.length) return aiEnrichItems();
        return null;
      });
    }).catch(function (e) {
      S.busy = ""; S.error = "解析失败：" + e.message; paint();
    });
  }

  /* 只读 PDF 页面，不覆盖当前试卷（用于“题本 + 答案解析”两个文件） */
  function readPDFPages(file) {
    if (S.mode === "local") {
      return file.arrayBuffer().then(function (buf) { return localParseBuffer(buf, false); })
        .then(function (out) { return out.pages || []; });
    }
    return fileToBase64(file).then(function (b64) {
      return api("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name, dataB64: b64 })
      });
    }).then(function (out) { return out.pages || []; });
  }

  function pdfAssets() {
    var v = "?v=3.11.174";
    var pdfUrl = new URL("assets/vendor/pdf/pdf.min.js" + v, location.href).href;
    return {
      pdfUrl: pdfUrl,
      workerUrl: new URL("assets/vendor/pdf/pdf.worker.min.js" + v, location.href).href,
      cMapUrl: new URL("assets/vendor/pdf/cmaps/", location.href).href,
      fontUrl: new URL("assets/vendor/pdf/standard_fonts/", location.href).href
    };
  }

  function loadPdfLib() {
    // pdf.js 3.x 的 UMD 版本：file:// 双击打开也能用；旧版 ESM 在 file:// 下会被浏览器拦截
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    var a = pdfAssets();
    return import(a.pdfUrl);
  }

  function ensurePdfWorker() {
    // 把 worker 脚本作为普通 script 载入主线程：file:// 下浏览器禁止 new Worker，
    // pdf.js 检测到 window.pdfjsWorker 后会直接在主线程运行，不再创建 Worker。
    if (window.pdfjsWorker) return Promise.resolve();
    if (pdfWorkerLoading) return pdfWorkerLoading;
    var a = pdfAssets();
    pdfWorkerLoading = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = a.workerUrl;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("PDF worker 脚本加载失败")); };
      (document.head || document.documentElement).appendChild(s);
    });
    return pdfWorkerLoading;
  }

  function renderPdfPageImages(doc, pages) {
    var chain = Promise.resolve();
    pages.forEach(function (p, idx) {
      chain = chain.then(function () {
        if (p.img) return null;
        S.busy = "正在生成页面图 " + (idx + 1) + "/" + pages.length + "…";
        paint();
        return doc.getPage(p.n).then(function (page) {
          var base = page.getViewport({ scale: 1 });
          var scale = Math.min(2.4, 2200 / base.width);
          var vp = page.getViewport({ scale: scale });
          var canvas = document.createElement("canvas");
          canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
          var ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("浏览器不支持 Canvas");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
          return page.render({ canvasContext: ctx, viewport: vp, canvas: canvas }).promise.then(function () {
            p.w = canvas.width; p.h = canvas.height;
            p.img = canvas.toDataURL("image/jpeg", 0.82);
          });
        }).catch(function (e) {
          p.img = "";
          S.lastErr = e && e.message ? e.message : String(e);
        });
      });
    });
    return chain;
  }

  function localParseBuffer(buf, needImages) {
    var a = pdfAssets();

    S.busy = "正在解析 PDF…"; paint();
    return loadPdfLib().then(function (pdfjs) {
      return ensurePdfWorker().then(function () { return pdfjs; });
    }).then(function (pdfjs) {
      if (!pdfjs || !pdfjs.getDocument) throw new Error("PDF 解析组件没有加载成功");
      try { pdfjs.GlobalWorkerOptions.workerSrc = a.workerUrl; } catch (e) { }
      return pdfjs.getDocument({
        data: new Uint8Array(buf),
        cMapUrl: a.cMapUrl, cMapPacked: true,
        standardFontDataUrl: a.fontUrl,
        isEvalSupported: false,
        useWorkerFetch: false
      }).promise;
    }).then(function (doc) {
      S.doc = doc;
      var total = doc.numPages, limit = Math.min(total, 40);
      var pages = [];
      var chain = Promise.resolve();
      for (var n = 1; n <= limit; n++) {
        (function (n) {
          chain = chain.then(function () {
            S.busy = "正在解析第 " + n + "/" + limit + " 页…";
            paint();
            return doc.getPage(n).then(function (page) {
              return page.getTextContent().then(function (tc) {
                var lines = [], line = "", lastY = null;
                tc.items.forEach(function (it) {
                  if (!("str" in it)) return;
                  var y = Math.round(it.transform[5]);
                  if (lastY !== null && Math.abs(y - lastY) > 3) { if (line.trim()) lines.push(line.trim()); line = ""; }
                  line += it.str; lastY = y;
                });
                if (line.trim()) lines.push(line.trim());
                pages.push({ n: n, text: lines.join("\n"), w: 0, h: 0, img: "" });
                return null;
              });
            });
          });
        })(n);
      }
      return chain.then(function () {
        S.pages = pages;
        S.items = splitQuestions(pages.map(function (p) { return p.text; }).join("\n"));
        var key = detectKey(pages);
        S.items.forEach(function (it) { if (key[it.no]) it.answer = key[it.no]; });
        var needImg = needImages || !S.items.length;
        return Promise.resolve(needImg ? renderPdfPageImages(doc, pages) : null).then(function () {
          S.busy = ""; S.step = 2; S.graded = false; S.error = "";
          if (!S.items.length) {
            S.error = S.ai && S.ai.ai
              ? "这份 PDF 没有文字层（扫描版），已生成页面图，点“AI 识别手写/整卷”让模型读卷。"
              : "没有识别出文字（扫描版 PDF）。请先在“AI 设置”配置支持图片的模型，再点“AI 识别手写/整卷”。";
          }
          paint();
          return true;
        });
      });
    }).catch(function (e) {
      S.busy = "";
      var msg = e && e.message ? e.message : String(e);
      S.error = "浏览器解析失败：" + msg + "；可以改用“粘贴题目文字”。";
      paint();
      return false;
    });
  }

  function readImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (/\.heic$/i.test(file.name) || /heic/i.test(file.type || "")) {
        reject(new Error("iPhone 的 HEIC 格式浏览器解不开，请在相册里导出为 JPG，或直接截图后再上传"));
        return;
      }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var max = 2200;
          var scale = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
          var w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
          var h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
          var canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("浏览器不支持 Canvas");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          var out = canvas.toDataURL("image/jpeg", 0.82);
          URL.revokeObjectURL(url);
          resolve({ text: "", img: out, w: w, h: h });
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(e);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("这张图片浏览器读不了（" + file.name + "），请转成 JPG/PNG 再试"));
      };
      img.src = url;
    });
  }

  function parseImages(files) {
    S.busy = "正在读取 " + files.length + " 张图片…";
    paint();
    var out = [];
    var chain = Promise.resolve();
    files.forEach(function (f, i) {
      chain = chain.then(function () {
        S.busy = "正在读取第 " + (i + 1) + "/" + files.length + " 张图片…";
        paint();
        return readImageFile(f).then(function (p) {
          p.n = i + 1; p.name = f.name;
          out.push(p);
        });
      });
    });
    return chain.then(function () {
      S.pages = out;
      S.items = [];
      S.busy = ""; S.step = 2; S.error = "";
      if (!S.ai || !S.ai.ai) {
        S.error = "图片卷需要 AI：请先在“AI 设置”里配置支持图片的模型（推荐 qwen3-vl-plus）。";
        paint();
        return false;
      }
      paint();
      return aiGradePages();
    }).catch(function (e) {
      S.busy = ""; S.error = "图片读取失败：" + (e && e.message ? e.message : e);
      paint();
      return false;
    });
  }

  function aiGradePages() {
    if (!S.ai || !S.ai.ai) {
      S.error = "还没有配置 AI。推荐打开本地 AI 版（http://127.0.0.1:8787/），它会自动使用电脑上已接好的 deepseek-v4.1-flash；也可以在这里点“AI 设置”填外部接口。";
      paint();
      return Promise.resolve(false);
    }
    if (!S.pages.length) { toast("先上传试卷"); return Promise.resolve(false); }
    if (!window.JYAI) { S.error = "AI 组件没有加载，请刷新页面"; paint(); return Promise.resolve(false); }

    var prep = Promise.resolve();
    if (S.pages.some(function (p) { return !p.img; })) {
      if (!S.doc) {
        S.error = "这份文件没有页面图，AI 无法读卷。请重新上传图片，或上传带文字层的 PDF。";
        paint();
        return Promise.resolve(false);
      }
      prep = renderPdfPageImages(S.doc, S.pages);
    }

    return prep.then(function () {
      var pages = S.pages.filter(function (p) { return p.img; });
      if (!pages.length) {
        S.busy = ""; S.error = "页面图生成失败，没法交给 AI。可以改用“粘贴题目文字”。";
        paint(); return false;
      }
      var groups = [], size = 1; // 每页单独送，避免模型漏题
      for (var i = 0; i < pages.length; i += size) groups.push(pages.slice(i, i + size));
      var done = 0, firstErr = "";
      S.busy = "AI 正在识别并批改：0/" + groups.length + " 组（每组 " + size + " 页）";
      paint();

      var chain = Promise.resolve();
      groups.forEach(function (g, gi) {
        chain = chain.then(function () {
          if (firstErr) return null;
          var start = gi * size + 1;
          var extra = "这是同一份试卷第 " + start + "-" + (start + g.length - 1) + " 页。只输出这一段的题目，题号用卷面原题号。";
          S.busy = "AI 正在识别第 " + (gi + 1) + "/" + groups.length + " 组（" + start + "-" + (start + g.length - 1) + " 页）…";
          paint();
          var imgs = g.map(function (p) { return p.img; });
          function once(list) {
            return window.JYAI.grade(list, extra).then(function (out) {
              var items = (out.data && out.data.items) || [];
              if (!items.length) throw new Error("模型没有返回题目，可能图片太糊或模型不支持图片输入");
              mergeAI(items);
              done++;
            });
          }
          return once(imgs).catch(function (e) {
            // 两页一起失败时，拆成单页再试一次，避免整卷报废
            if (imgs.length > 1) {
              var seq = Promise.resolve();
              imgs.forEach(function (im) { seq = seq.then(function () { return once([im]); }); });
              return seq.catch(function () { throw e; });
            }
            throw e;
          }).catch(function (e) {
            firstErr = e && e.message ? e.message : String(e);
          });
        });
      });

      return chain.then(function () {
        S.busy = "";
        if (S.items.length) {
          S.aiUsed = true;
          gradeList();
          S.step = 3; S.reportTab = "overview"; S.qFilter = "all";
          S.error = firstErr
            ? ("部分页面没批改成功：" + friendlyErr(new Error(firstErr)) + "。已识别 " + S.items.length + " 题，可以补拍漏掉的页或手动校对。")
            : "";
          toast("AI 识别完成：" + S.items.length + " 题，已生成学情报告");
        } else {
          S.error = "AI 批改失败：" + friendlyErr(new Error(firstErr || "没有返回可用题目")) + "。请检查模型是否支持图片输入、Key 是否有额度。";
        }
        paint();
        return S.items.length > 0;
      });
    }).catch(function (e) {
      S.busy = ""; S.error = "AI 批改失败：" + friendlyErr(e); paint();
      return false;
    });
  }

  function mergeAI(list) {
    if (!list.length) return;
    list = list.filter(function (q) {
      var s = String(q.stem || "").trim();
      if (!s && !(q.options && q.options.length)) return false;
      if (/^(参考答案|答案与解析|答案解析|答案|解析)\s*[:：]?/.test(s)) return false;
      return true;
    }).map(function (q) {
      q.stem = String(q.stem || "").replace(/^(参考答案|答案与解析|答案解析|答案|解析)\s*[:：]?\s*/, "").trim();
      return q;
    });
    if (!list.length) return;
    var byNo = {};
    S.items.forEach(function (it) { byNo[it.no] = it; });
    var maxNo = S.items.reduce(function (a, b) { return Math.max(a, b.no || 0); }, 0);
    list.forEach(function (q, i) {
      var no = Number(q.no);
      if (!no || isNaN(no)) { maxNo += 1; no = maxNo; }
      var target = byNo[no];
      var item = {
        no: no,
        type: q.type || (q.options && q.options.length ? "单选" : "判断"),
        stem: q.stem || (target ? target.stem : ""),
        options: (q.options || []).map(function (o) {
          var m = /^([A-E])[.．]?\s*(.*)$/.exec(String(o).trim());
          return m ? { k: m[1], v: m[2] } : { k: String.fromCharCode(65 + i), v: String(o) };
        }),
        mine: q.mine || "",
        answer: q.answer || "",
        analysis: q.analysis || "",
        tip: q.tip || "",
        kp: q.kp || "",
        ok: null,
        confidence: q.confidence || ""
      };
      if (!item.options.length && target) item.options = target.options;
      if (target) { Object.assign(target, item); }
      else { S.items.push(item); byNo[no] = item; }
    });
    S.items.sort(function (a, b) { return a.no - b.no; });
    gradeList();
  }

  function aiEnrichItems() {
    if (!S.ai || !S.ai.ai) {
      toast("AI 还没配置；先打开本地 AI 版或填 AI 设置");
      return Promise.resolve(false);
    }
    if (!S.items.length) return Promise.resolve(false);
    S.busy = "AI 正在补知识点、解析和抓手（" + S.items.length + " 题）…";
    S.error = ""; paint();
    var payload = S.items.map(function (it) {
      return {
        no: it.no, type: it.type, stem: it.stem,
        options: (it.options || []).map(function (o) { return o.k + "." + o.v; }),
        mine: it.mine || "", answer: it.answer || ""
      };
    });
    return window.JYAI.enrich(payload).then(function (out) {
      var list = (out.data && out.data.items) || [];
      var map = {};
      list.forEach(function (x) { if (x && x.no) map[Number(x.no)] = x; });
      var n = 0;
      S.items.forEach(function (it) {
        var x = map[it.no];
        if (!x) return;
        if (x.kp) { it.kp = String(x.kp).trim(); n++; }
        if (x.analysis) it.analysis = String(x.analysis).trim();
        if (x.tip) it.tip = String(x.tip).trim();
      });
      S.aiUsed = true; S.busy = "";
      paint();
      toast("AI 已补 " + n + " 题的知识点和解析");
      return true;
    }).catch(function (e) {
      S.busy = ""; S.error = "AI 补解析失败：" + friendlyErr(e); paint();
      return false;
    });
  }

  /* ---------------- 入库 ---------------- */
  function buildRecords() {
    var bad = S.items.filter(function (it) { return it.ok === false; });
    var good = S.items.filter(function (it) { return it.ok === true; });
    var st = stats();
    var ts = Date.now();
    var groups = {}, order = [], topicSeq = 0;
    function groupFor(secId, mod) {
      if (!groups[secId]) {
        var hit = chapterOf(secId) || {};
        groups[secId] = {
          secId: secId,
          module: mod || S.moduleId,
          sectionTitle: (hit.section && hit.section.title) || S.saveAs || S.fileName,
          chapterTitle: (hit.chapter && hit.chapter.title) || "",
          questions: [], topics: [], topicMap: {}
        };
        order.push(secId);
      }
      return groups[secId];
    }

    bad.forEach(function (it) {
      var kp = (it.kp || "").trim() || ("第 " + it.no + " 题考点");
      var place = classify(S.moduleId, kp, it.stem) || { sec: null };
      var secId = place.sec;
      if (!secId) return;
      var g = groupFor(secId, place.module);
      var qid = "q-imp-" + ts + "-" + it.no;
      var q = {
        id: qid, sec: secId, no: it.no, type: it.type,
        status: it.blank ? "format" : "wrong",
        kp: kp,
        stem: it.stem,
        options: it.options.map(function (o) { return o.k + "." + o.v; }),
        mine: it.blank ? "（未作答）" : it.mine,
        answer: it.type === "判断" ? (it.answer === "对" ? "√（正确）" : "×（错误）") : it.answer,
        analysis: it.analysis || "（本题为导入试卷，解析待补充。）",
        tip: it.tip || "",
        special: it.blank ? "本题未作答，按 0 分计。" : "",
        errorType: it.blank ? "未作答" : "知识错误",
        importance: 3,
        topicIds: [],
        source: S.fileName + " · Q" + it.no
      };

      var topic = findTopic(secId, kp);
      if (topic) {
        topic.qids = topic.qids || [];
        if (topic.qids.indexOf(qid) < 0) topic.qids.push(qid);
      } else {
        var key = cnorm(kp);
        topic = g.topicMap[key];
        if (!topic) {
          topic = {
            id: "t-imp-" + ts + "-" + (++topicSeq), sec: secId,
            title: kp, subtitle: "来自导入试卷",
            tags: ["导入"],
            oneLine: "（待补充）这个知识点来自你导入的试卷，点“AI 拓展”可自动生成讲解。",
            core: [],
            compare: null,
            mnemonic: "",
            mnemonicExplain: "",
            traps: [],
            exam: "",
            qids: [],
            sectionTitle: g.sectionTitle
          };
          g.topicMap[key] = topic;
          g.topics.push(topic);
        }
        topic.qids.push(qid);
      }
      q.topicIds = [topic.id];
      q.classifyScore = place.score || 0;
      g.questions.push(q);
    });

    var sections = order.map(function (secId) {
      var g = groups[secId];
      var kpMap = {};
      g.questions.forEach(function (q) {
        kpMap[q.kp] = kpMap[q.kp] || [];
        kpMap[q.kp].push(q.id);
      });
      return {
        secId: secId,
        module: g.module,
        sectionTitle: g.sectionTitle,
        chapterTitle: g.chapterTitle,
        stats: { answered: g.questions.length, correct: 0, wrong: g.questions.length, format: g.questions.filter(function (q) { return q.status === "format"; }).length, rate: 0 },
        diagnosis: {
          summary: "本次导入的 " + g.questions.length + " 道错题，已归入「" + g.sectionTitle + "」。",
          types: [],
          clusters: Object.keys(kpMap).map(function (kp) {
            return { title: kp, qids: kpMap[kp], note: "同一知识点错 " + kpMap[kp].length + " 题。" };
          }),
          strategy: ["先重做本页错题，确认每题的错因能说出口。", "回到对应小节，把知识点讲解重新过一遍。", "三天后再做一次变式。"]
        },
        questions: g.questions,
        topics: g.topics
      };
    });
    var questions = [], topics = [];
    sections.forEach(function (p) { questions = questions.concat(p.questions); topics = topics.concat(p.topics); });
    return {
      moduleId: S.moduleId,
      sections: sections,
      secId: sections[0] ? sections[0].secId : null,
      sectionTitle: S.saveAs || (S.fileName.replace(/\.pdf$/i, "") || "导入试卷"),
      source: S.fileName + (S.aiUsed ? " · AI 批改" : " · 本地批改"),
      stats: { answered: S.items.length, correct: st.correct, wrong: bad.length, format: bad.filter(function (b) { return b.blank; }).length, rate: st.rate },
      diagnosis: null,
      questions: questions,
      topics: topics,
      _good: good.length
    };
  }

  /* ---------------- paint ---------------- */
  function chip(text, cls) { return '<span class="imp-chip ' + (cls || "") + '">' + esc(text) + '</span>'; }

  function render() {
    return '<div class="imp-wrap" id="impRoot">' + body() + '</div>';
  }

  function body() {
    var steps = ["选择试卷", "校对题目", "学情报告", "入库"];
    var head = '<div class="page-head"><div><h1>上传批改</h1><p>PDF 直接解析文字；拍照卷交给 AI 识别。批完可以一键入库，错题和知识点会自动接进复习站。</p></div>' +
      '<div class="head-actions"><button class="btn" data-act="settings">AI 设置</button></div></div>' +
      '<div class="imp-steps">' + steps.map(function (s, i) {
        var n = i + 1;
        return '<div class="imp-step ' + (S.step === n ? "on" : S.step > n ? "done" : "") + '"><i>' + (S.step > n ? "✓" : n) + '</i><span>' + s + '</span></div>';
      }).join("") + '</div>';

    var ready = !!(S.ai && S.ai.ai);
    var fileHint = "";
    if (location.protocol === "file:") {
      fileHint = '<div class="imp-error" style="background:#fff8e6;border:1px solid #f0d9a8;color:#6b4e00">' +
        '你现在是<b>双击打开网页文件</b>（file://），浏览器安全策略禁止网页访问本机 AI 服务，所以这里的 AI 识别/批改会连不上。' +
        '请改用本地 AI 版打开：<a class="link-btn" href="http://127.0.0.1:8787/" target="_blank">http://127.0.0.1:8787/</a>' +
        '（桌面上的「错题诊所（AI版）」快捷方式就是它；打不开就先双击“错题站-启动.cmd”）。' +
        '</div>';
    }
    var status = '<div class="imp-svc ' + (ready ? "ok" : "warn") + '">' +
      '<span class="dot"></span>' +
      (S.serverOK
        ? ("本地服务已连接 · AI " + (ready ? ("已配置（" + esc(S.ai.model) + "）") : "未配置（只能文字批改）"))
        : ("纯前端模式 · PDF 在手机/浏览器里解析 · AI " + (ready ? ("已配置（" + esc(S.ai.model) + "）") : (S.ai && S.ai.keyInvalid ? "Key 无效（当前存的是占位符）" : "未配置（点“AI 设置”填一次）")))) +
      '</div>';

    var err = S.error ? '<div class="imp-error">' + esc(S.error) + '<button class="link-btn" data-act="close-err">知道了</button></div>' : "";
    var busy = S.busy ? '<div class="imp-busy"><span class="spinner"></span>' + esc(S.busy) + '</div>' : "";

    var stage = "";
    if (S.step === 1) stage = step1();
    else if (S.step === 2) stage = step2();
    else if (S.step === 3) stage = step3();
    else stage = step4();

    return head + fileHint + status + err + busy + stage + settingsPanel();
  }

  function step1() {
    var mods = window.JY.DATA.modules.filter(function (m) { return m.enabled; });
    return '<div class="card imp-drop" id="impDrop">' +
      '<input type="file" id="impFile" accept=".pdf,image/*" multiple hidden>' +
      '<div class="imp-drop-icon">⇪</div>' +
      '<b>把试卷拖进来，或点击选择</b>' +
      '<p class="muted small">支持 PDF（文字版/扫描版）与 JPG/PNG 拍照卷，可一次选多张；单份建议 ≤ 40 页。</p>' +
      '<button class="btn btn-primary" data-act="pick">选择文件</button>' +
      '<div class="imp-note">' +
      '<label><input type="checkbox" id="impAI"' + (S.ai && S.ai.ai ? " checked" : "") + '> 用 AI 识别手写并批改（需要先配置 AI）</label>' +
      '</div>' +
      '<div class="imp-note" style="margin-top:10px"><button class="link-btn" data-act="pasteText">解析不了？直接粘贴题目文字 →</button></div>' +
      '<div class="imp-modrow"><span>归入模块</span>' +
      '<select id="impModule">' + mods.map(function (m) {
        return '<option value="' + m.id + '"' + (m.id === S.moduleId ? " selected" : "") + '>' + esc(m.name) + '</option>';
      }).join("") + '</select></div>' +
      '</div>' +
      '<div class="paste-box" id="textBox" hidden><textarea id="textArea" rows="10" placeholder="把试卷文字粘贴进来，例如：&#10;1.【单选】被称为心理学之父的是（ ）&#10;A.华生 B.杜威 C.冯特 D.皮亚杰&#10;2.【判断】冯特在英国建立第一个心理学实验室。（ ）"></textarea>' +
      '<div class="imp-actions"><button class="btn btn-primary btn-sm" data-act="applyText">解析文字</button><button class="btn btn-sm" data-act="closeText">取消</button></div></div>' +
      '<div class="imp-tips card">' +
      '<h3>三种卷子，三种走法</h3>' +
      '<div class="guide-grid">' +
      '<div><b>① 电子版试卷（有答案）</b><p class="muted small">直接解析 → 自动找卷末答案 → 对比批改。最快。</p></div>' +
      '<div><b>② 电子版试卷（无答案）</b><p class="muted small">解析后把答案粘贴进“批量答案”，或让 AI 判卷。</p></div>' +
      '<div><b>③ 拍照/扫描的手写卷</b><p class="muted small">勾选 AI 识别，模型读手写答案并给解析。</p></div>' +
      '</div></div>';
  }

  function step2() {
    var st = stats();
    var rows = S.items.map(function (it, i) {
      return '<tr data-i="' + i + '" class="' + (it.ok === false ? "bad" : it.ok === true ? "good" : "") + '">' +
        '<td class="c">' + it.no + '</td>' +
        '<td class="c"><span class="badge">' + esc(it.type) + '</span></td>' +
        '<td class="stemcell">' + esc(it.stem).slice(0, 120) + (it.stem.length > 120 ? "…" : "") +
        (it.options.length ? '<div class="optmini">' + it.options.map(function (o) { return esc(o.k + "." + o.v); }).join("　") + '</div>' : '') + '</td>' +
        '<td class="c"><input class="imp-in" data-f="mine" data-i="' + i + '" value="' + esc(it.mine) + '" placeholder="—"></td>' +
        '<td class="c"><input class="imp-in" data-f="answer" data-i="' + i + '" value="' + esc(it.answer) + '" placeholder="—"></td>' +
        '<td class="c">' + (it.ok === null ? "—" : it.ok ? '<span class="okmark">✓</span>' : '<span class="badmark">✗</span>') + '</td>' +
        '</tr>';
    }).join("");
    return '<div class="card">' +
      '<div class="imp-toolbar">' +
      '<div class="imp-tool-l"><b>' + S.items.length + '</b> 题已识别' + (S.pages.length ? ' · ' + S.pages.length + ' 页' : '') + '</div>' +
      '<div class="imp-tool-r">' +
      (S.ai && S.ai.ai ? '<button class="btn btn-primary btn-sm" data-act="aigrade">AI 识别手写/整卷</button>' : '') +
      (S.ai && S.ai.ai ? '<button class="btn btn-sm" data-act="aienrich">AI 补知识点/解析</button>' : '') +
      '<button class="btn btn-sm" data-act="autoKey">自动找卷末答案</button>' +
      '<button class="btn btn-sm" data-act="pasteKey">批量粘贴答案</button>' +
      '</div></div>' +
      '<div class="paste-box" id="pasteBox" hidden><textarea id="pasteArea" rows="4" placeholder="例：1.A 2.C 3.ABD 4.对 5.错&#10;也支持 1-5 ABCDD"></textarea>' +
      '<div class="imp-actions"><button class="btn btn-primary btn-sm" data-act="applyKey">应用</button><button class="btn btn-sm" data-act="closeKey">取消</button></div></div>' +
      '<div class="imp-tablewrap"><table class="imp-table"><thead><tr><th class="c">#</th><th class="c">题型</th><th>题干 / 选项</th><th class="c">我的作答</th><th class="c">正确答案</th><th class="c">判定</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="imp-actions">' +
      '<button class="btn btn-primary" data-act="grade">开始批改</button>' +
      '<button class="btn" data-act="back">重新上传</button>' +
      '<span class="muted small">已填答案 ' + S.items.filter(function (i) { return i.answer; }).length + '/' + S.items.length + '，已填作答 ' + S.items.filter(function (i) { return i.mine; }).length + '/' + S.items.length + '</span>' +
      '</div></div>';
  }

  function currentReportCtx() {
    var mod = null;
    window.JY.DATA.modules.forEach(function (m) { if (m.id === S.moduleId) mod = m; });
    return {
      title: (S.saveAs || S.fileName || "导入试卷").replace(/\.pdf$/i, "").replace(/ 等 \d+ 张$/, ""),
      moduleName: mod ? mod.name : "",
      source: S.fileName + (S.aiUsed ? " · AI 批改" : " · 本地批改"),
      date: new Date().toISOString().slice(0, 10),
      items: S.items,
      key: S.reportKey || (S.fileName + "@batch")
    };
  }

  function step3() {
    var ctx = currentReportCtx();
    var report = window.JYReport
      ? window.JYReport.render(ctx, { tab: S.reportTab, filter: S.qFilter })
      : '<div class="imp-error">报告组件没有加载，请刷新页面。</div>';
    return '<div class="imp-report" style="padding-bottom:64px">' + report + '</div>' +
      '<div class="imp-actions" style="margin-top:16px;position:sticky;bottom:12px;background:rgba(255,254,251,.96);padding:10px 0;border-top:1px solid var(--line)">' +
      '<button class="btn btn-primary" data-act="toSave">确认无误，入库</button>' +
      '<button class="btn" data-act="backEdit">返回校对/改答案</button>' +
      '<span class="muted small">入库只写错题；答对的题不会重复收进错题本。</span>' +
      '</div>';
  }

  function step4() {
    var st = stats();
    var bad = S.items.filter(function (it) { return it.ok === false; });
    var kps = {};
    bad.forEach(function (it) { kps[it.kp || "未标注知识点"] = true; });
    return '<div class="card">' +
      '<h2>入库前确认</h2>' +
      '<table class="imp-table"><tbody>' +
      '<tr><th style="width:120px">试卷名称</th><td><input class="imp-in wide" id="impSaveAs" value="' + esc(S.saveAs || S.fileName.replace(/\.pdf$/i, "") || "导入试卷") + '"></td></tr>' +
      '<tr><th>归入模块</th><td><select id="impSaveModule">' + window.JY.DATA.modules.filter(function (m) { return m.enabled; }).map(function (m) {
        return '<option value="' + m.id + '"' + (m.id === S.moduleId ? " selected" : "") + '>' + esc(m.name) + '</option>';
      }).join("") + '</select></td></tr>' +
      '<tr><th>错题</th><td>' + bad.length + ' 题</td></tr>' +
      '<tr><th>知识点</th><td>' + Object.keys(kps).length + ' 个' + (Object.keys(kps).length ? '：' + esc(Object.keys(kps).slice(0, 6).join("、")) : '') + '</td></tr>' +
      '<tr><th>正确率</th><td>' + st.rate + '%</td></tr>' +
      '</tbody></table>' +
      '<div class="imp-actions"><button class="btn btn-primary" data-act="save">写入复习站</button><button class="btn" data-act="backResult">返回结果</button></div>' +
      '<p class="muted small">写入时按知识点自动归入对应教材章节（例如“终身教育”进第一章第一节·教育概述），不再新建“导入的试卷”；错题进入间隔重复，新知识点会生成专题卡片（可用 AI 拓展）。</p>' +
      '</div>';
  }

  function settingsPanel() {
    var snap = (window.JYAI && window.JYAI.snapshot) ? window.JYAI.snapshot() : null;
    var ai = (snap && snap.config) ? snap.config : (S.ai || {});
    var modeNote = (snap && snap.mode === "server")
      ? "当前：本地服务模式，Key 存在电脑 server/config.json。"
      : "当前：纯前端模式，Key 只存在这台设备的浏览器里，换设备要重新填。";
    return '<div class="imp-settings" id="impSettings"' + (S.settingsOpen ? "" : " hidden") + '>' +
      '<div class="card">' +
      '<div class="imp-toolbar"><h3 style="margin:0">AI 设置</h3><button class="link-btn" data-act="closeSettings">关闭</button></div>' +
      '<p class="muted small">兼容 OpenAI 接口的服务都行：DeepSeek、通义千问（DashScope 兼容模式）、智谱 GLM-4V、Kimi、OpenAI。要识别手写，模型必须支持图片。</p>' +
      '<p class="muted small"><b>' + modeNote + '</b> 手机浏览器直接连模型时，若提示跨域失败，换服务商或改回电脑本地服务模式。</p>' +
      (ai.keyInvalid ? '<div class="imp-error">当前保存的 API Key 是占位符（sk-xxxxxxxx…），不是真的 Key，所以图片一直解析不了。请到百炼/服务商控制台重新复制一把完整 Key，粘贴到下面并保存。</div>' : '') +
      '<table class="imp-table"><tbody>' +
      '<tr><th style="width:110px">接口地址</th><td><input class="imp-in wide" id="aiBase" placeholder="https://api.deepseek.com/v1" value="' + esc(ai.baseURL || "") + '"></td></tr>' +
      '<tr><th>模型</th><td><input class="imp-in wide" id="aiModel" placeholder="qwen3-vl-plus（读图） / deepseek-chat（只判文字）" value="' + esc(ai.model || "") + '"></td></tr>' +
      '<tr><th>模型开通</th><td><p class="muted small" style="margin:0">模型需要在服务商控制台先开通。阿里云百炼：模型广场 → 搜索 qwen3-vl-plus → 开通/立即使用。<a href="https://bailian.console.aliyun.com/cn-beijing/model/market" target="_blank" rel="noopener">打开模型广场 ↗</a></p></td></tr>' +
      '<tr><th>API Key</th><td><input class="imp-in wide" id="aiKey" type="password" placeholder="' + (ai.hasKey ? "已保存，留空则不修改" : "sk-…") + '"></td></tr>' +
      '<tr><th>本地服务</th><td><input class="imp-in wide" id="aiServer" placeholder="http://127.0.0.1:8787（可选，双击打开页面时填）" value="' + esc((window.JYAI && window.JYAI.base) ? window.JYAI.base() : "") + '"><div class="muted small">双击 index.html 打开时，浏览器对图片/AI 有限制；填上本地服务地址（先双击“错题站-启动.cmd”）最稳。留空则自动尝试 127.0.0.1:8787。</div></td></tr>' +
      '</tbody></table>' +
      (S.aiTest ? '<div class="imp-' + (S.aiTest.ok ? "svc ok" : "error") + '">' + esc(S.aiTest.text) + '</div>' : "") +
      (S.aiTest && S.aiTest.model403 ? '<div class="imp-actions"><a class="btn btn-sm" href="https://bailian.console.aliyun.com/cn-beijing/model/market" target="_blank" rel="noopener">打开百炼模型广场，开通 qwen3-vl-plus</a></div>' : "") +
      '<div class="imp-actions"><button class="btn btn-primary" data-act="saveAI">保存</button><button class="btn" data-act="testAI">测试 AI 连接</button><button class="btn" data-act="selftest">自检本地解析</button><span class="muted small">' + (modeNote.indexOf("服务") >= 0 ? "Key 存在电脑 server/config.json。" : "Key 只存在这台设备，不会上传。") + '</span></div>' +
      '</div></div>';
  }

  /* ---------------- actions ---------------- */
  function paint() {
    var root = document.getElementById("impRoot");
    if (!root) return;
    root.innerHTML = body();
    bind();
  }

  function bind() {
    var root = document.getElementById("impRoot");
    if (!root) return;
    var drop = document.getElementById("impDrop");
    var input = document.getElementById("impFile");
    if (drop && input) {
      drop.addEventListener("dragover", function (e) { e.preventDefault(); drop.classList.add("over"); });
      drop.addEventListener("dragleave", function () { drop.classList.remove("over"); });
      drop.addEventListener("drop", function (e) {
        e.preventDefault(); drop.classList.remove("over");
        if (e.dataTransfer.files && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
      });
      input.addEventListener("change", function () {
        if (input.files && input.files.length) handleFiles(input.files);
      });
    }
    var mod = document.getElementById("impModule");
    if (mod) mod.addEventListener("change", function () { S.moduleId = mod.value; });
    var aiChk = document.getElementById("impAI");
    if (aiChk) aiChk.addEventListener("change", function () { S.autoAI = aiChk.checked; });
    root.querySelectorAll("input.imp-in[data-f]").forEach(function (el) {
      el.addEventListener("input", function () {
        var it = S.items[+el.dataset.i];
        if (!it) return;
        it[el.dataset.f] = el.value.trim().toUpperCase();
        if (el.dataset.f === "answer") { it.ok = null; }
      });
    });
    root.querySelectorAll("select[data-rate]").forEach(function (el) {
      el.addEventListener("change", function () {
        if (window.JYReport) window.JYReport.setRate(S.reportKey || "", el.dataset.kp, el.value);
      });
    });
  }

  function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var answerFiles = files.filter(function (f) { return /答案|解析/.test(f.name) && isPDF(f.name, f.type); });
    var questionFiles = files.filter(function (f) { return answerFiles.indexOf(f) < 0; });
    if (answerFiles.length && !questionFiles.length) {
      S.error = "你只选了答案解析。请把题本和答案解析一起选上（可多选两个 PDF）。";
      paint();
      return;
    }
    if (answerFiles.length && questionFiles.length && questionFiles.every(function (f) { return isPDF(f.name, f.type); })) {
      S.error = ""; S.lastErr = "";
      S.fileName = questionFiles[0].name + " + " + answerFiles[0].name;
      S.pages = []; S.items = []; S.graded = false; S.aiUsed = false; S.doc = null;
      S.reportTab = "overview"; S.qFilter = "all";
      S.reportKey = (S.fileName || "试卷") + "@" + Date.now();
      var m0 = document.getElementById("impModule");
      if (m0) S.moduleId = m0.value;
      var c0 = document.getElementById("impAI");
      S.autoAI = c0 ? c0.checked : false;
      parsePDFWithAnswer(questionFiles[0], answerFiles[0]);
      return;
    }
    var file = files[0];
    S.error = ""; S.lastErr = "";
    S.fileName = files.length > 1 ? (file.name + " 等 " + files.length + " 张") : file.name;
    S.pages = []; S.items = []; S.graded = false; S.aiUsed = false; S.doc = null;
    S.reportTab = "overview"; S.qFilter = "all";
    S.reportKey = (S.fileName || "试卷") + "@" + Date.now();
    var mod = document.getElementById("impModule");
    if (mod) S.moduleId = mod.value;
    var aiChk = document.getElementById("impAI");
    S.autoAI = aiChk ? aiChk.checked : false;
    if (isPDF(file.name, file.type)) {
      parsePDF(file).then(function () {
        if (S.autoAI && S.ai && S.ai.ai && S.pages.length) {
          var textPages = S.pages.filter(function (p) { return (p.text || "").length > 40; }).length;
          if (textPages >= Math.max(1, Math.floor(S.pages.length / 2))) return aiEnrichItems();
          return aiGradePages();
        }
        return null;
      });
    } else if (files.every(function (f) { return isImg(f.name, f.type); })) {
      parseImages(files);
    } else {
      S.error = "只支持 PDF 或图片（JPG/PNG）；一次上传请选同一种类型。"; paint();
    }
  }

  function saveAI() {
    var base = document.getElementById("aiBase").value.trim();
    var model = document.getElementById("aiModel").value.trim();
    var key = document.getElementById("aiKey").value.trim();
    var serverEl = document.getElementById("aiServer");
    var serverURL = serverEl ? serverEl.value.trim() : "";
    if (!base || !model) { toast("接口地址和模型都要填"); return; }
    window.JYAI.saveConfig({ baseURL: base, model: model, apiKey: key, serverURL: serverURL }).then(function (r) {
      toast(r.ai ? "已保存，AI 可用" : "已保存（Key 未填则不变）");
      return checkServer();
    }).then(function () { paint(); }).catch(function (e) { toast("保存失败：" + e.message); });
  }

  function testAI() {
    S.aiTest = { ok: false, text: "正在测试 AI 连接…" };
    paint();
    window.JYAI.test().then(function (r) {
      S.aiTest = { ok: true, text: "AI 连接正常（" + (r.mode === "server" ? "本地服务" : "浏览器直连") + (r.model ? " · " + r.model : "") + "）：" + (r.text || "OK") };
    }).catch(function (e) {
      S.aiTest = { ok: false, text: "AI 连接失败：" + friendlyErr(e), model403: /403|Access to model denied|eligible for using the model|Unpurchased/i.test(String(e && e.message || e)) };
    }).then(function () { paint(); });
  }

  function doGrade() {
    if (!S.items.some(function (it) { return it.answer; })) {
      toast("还没有答案：请粘贴答案、自动找卷末答案，或先用 AI 识别批改");
      return;
    }
    gradeList();
    S.step = 3; S.reportTab = "overview"; S.qFilter = "all"; S.error = ""; paint();
  }

  function doSave() {
    var as = document.getElementById("impSaveAs");
    var md = document.getElementById("impSaveModule");
    if (as) S.saveAs = as.value.trim();
    if (md) S.moduleId = md.value;
    gradeList();
    var payload = buildRecords();
    if (!payload.questions.length) { toast("没有错题，不需要入库"); return; }
    var secId = window.JY.addImport(payload);
    toast("已写入复习站：" + payload.questions.length + " 道错题，归入 " + payload.sections.length + " 个教材小节");
    window.JY.go("#/section/" + secId);
  }

  function applyKeyFromBox() {
    var ta = document.getElementById("pasteArea");
    var map = parseKeyText(ta ? ta.value : "");
    var n = 0;
    S.items.forEach(function (it) { if (map[it.no]) { it.answer = map[it.no]; n++; it.ok = null; } });
    toast("已填入 " + n + " 题答案");
    paint();
  }

  function applyPastedText() {
    var ta = document.getElementById("textArea");
    var text = ta ? ta.value : "";
    if (!text.trim()) { toast("先粘贴题目文字"); return; }
    S.pages = [{ n: 1, text: text, img: "" }];
    S.items = splitQuestions(text);
    if (!S.items.length) { toast("没识别出题号，检查一下格式（1. 2. …）"); return; }
    S.step = 2; S.error = "";
    S.fileName = S.fileName || "粘贴的试卷";
    S.reportKey = S.fileName + "@paste-" + Date.now();
    paint();
  }

  /* 自检：用一张内置的示例 PDF 走一遍本地解析，确认这台设备能解析 */
  function runSelfTest() {
    var B64 = "JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9iago8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCA1OTUgODQyXS9SZXNvdXJjZXM8PC9Gb250PDwvRjEgNSAwIFI+Pj4+L0NvbnRlbnRzIDQgMCBSPj4KZW5kb2JqCjQgMCBvYmoKPDwvTGVuZ3RoIDQ0Pj4Kc3RyZWFtCkJUIC9GMSAyNCBUZiA3MiA3MDAgVGQgKEhlbGxvIFBERikgVGogRVQKZW5kc3RyZWFtCmVuZG9iago1IDAgb2JqCjw8L1R5cGUvRm9udC9TdWJ0eXBlL1R5cGUxL0Jhc2VGb250L0hlbHZldGljYT4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1MiAwMDAwMCBuIAowMDAwMDAwMTAxIDAwMDAwIG4gCjAwMDAwMDIxOCAwMDAwMCBuIAowMDAwMDAwMzEwIDAwMDAwIG4gCnRyYWlsZXIKPDwvU2l6ZSA2L1Jvb3QgMSAwIFI+PgpzdGFydHhyZWYKMzg5CiUlRU9GCg==";
    try {
      var bin = atob(B64), u8 = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      toast("自检中…");
      var a = pdfAssets();
      loadPdfLib().then(function (pdfjs) {
        return ensurePdfWorker().then(function () { return pdfjs; });
      }).then(function (pdfjs) {
        try { pdfjs.GlobalWorkerOptions.workerSrc = a.workerUrl; } catch (e) { }
        return pdfjs.getDocument({ data: u8, isEvalSupported: false }).promise;
      }).then(function (doc) {
        return doc.getPage(1).then(function (page) { return page.getTextContent(); }).then(function (tc) {
          var text = tc.items.map(function (x) { return x.str || ""; }).join(" ");
          toast(/Hello/.test(text) ? "自检通过：这台设备可以解析 PDF" : "自检通过（组件可用），但这台设备取字异常");
        });
      }).catch(function (e) {
        toast("自检失败：" + (e && e.message ? e.message : e) + "；可改用“粘贴题目文字”");
      });
    } catch (e) { toast("自检失败：" + e.message); }
  }

  /* ---------------- events ---------------- */
  function mount() {
    if (S._mounted) { } S._mounted = true;
    var root = document.getElementById("impRoot");
    if (!root) return;
    if (!S._inited) {
      S._inited = true;
      checkServer().then(function () { paint(); });
    } else {
      bind();
    }
    root.addEventListener("click", function (e) {
      var el = e.target.closest("[data-act]");
      if (!el) return;
      var act = el.dataset.act;
      if (act === "recheck") checkServer().then(function () { S.error = ""; paint(); });
      else if (act === "pick") { var f = document.getElementById("impFile"); if (f) f.click(); }
      else if (act === "settings") { S.settingsOpen = true; paint(); }
      else if (act === "closeSettings") { S.settingsOpen = false; S.aiTest = null; paint(); }
      else if (act === "saveAI") saveAI();
      else if (act === "testAI") testAI();
      else if (act === "grade") doGrade();
      else if (act === "back") { S.step = 1; S.items = []; S.pages = []; paint(); }
      else if (act === "backEdit") { S.step = 2; paint(); }
      else if (act === "toSave") { S.step = 4; paint(); }
      else if (act === "backResult") { S.step = 3; paint(); }
      else if (act === "save") doSave();
      else if (act === "aigrade") aiGradePages();
      else if (act === "aienrich") aiEnrichItems();
      else if (act === "autoKey") {
        var key = detectKey(S.pages);
        var n = 0; S.items.forEach(function (it) { if (key[it.no]) { it.answer = key[it.no]; n++; } });
        toast(n ? "找到 " + n + " 题答案" : "卷末没有找到答案，试试批量粘贴");
        paint();
      }
      else if (act === "pasteKey") { var b = document.getElementById("pasteBox"); if (b) b.hidden = false; }
      else if (act === "closeKey") { var b2 = document.getElementById("pasteBox"); if (b2) b2.hidden = true; }
      else if (act === "applyKey") applyKeyFromBox();
      else if (act === "close-err") { S.error = ""; paint(); }
      else if (act === "pasteText") { var tb = document.getElementById("textBox"); if (tb) { tb.hidden = false; } }
      else if (act === "closeText") { var tb2 = document.getElementById("textBox"); if (tb2) tb2.hidden = true; }
      else if (act === "applyText") applyPastedText();
      else if (act === "selftest") runSelfTest();
      else if (act === "rtab") { S.reportTab = el.dataset.tab || "overview"; paint(); }
      else if (act === "qfilter") { S.qFilter = el.dataset.f || "all"; paint(); }
      else if (act === "rt-download") { window.JYReport.download(currentReportCtx()); toast("已下载完整报告 HTML，可打开后打印成 PDF"); }
      else if (act === "rt-print") { if (!window.JYReport.print(currentReportCtx())) toast("浏览器拦截了弹窗，请允许弹窗后重试"); }
      else if (act === "rt-paper") { if (!window.JYReport.printPaper(currentReportCtx())) toast("浏览器拦截了弹窗，请允许弹窗后重试"); }
      else if (act === "rt-csv") { window.JYReport.csv(currentReportCtx()); toast("已导出自测表 CSV"); }
      else if (act === "help-online") window.JY.go("#/help");
    });
  }

  window.JYImport = { render: render, mount: mount, state: S, _paint: paint, debugParseBuffer: localParseBuffer, classify: classify, _buildRecords: buildRecords, _splitQuestions: splitQuestions, _parseKeyText: parseKeyText, _debug: { norm: norm, findSection: findSection, aliasPlace: aliasPlace, scoreText: scoreText } };

  /* 把旧版“导入的试卷/新增节”里的题，迁回教材章节；并把历史遗留的
     “终身教育”从第四章第三节并回第一章第一节“教育概述”。 */
  function repairLegacyImports() {
    var JY = window.JY;
    if (!JY || !JY.DATA) return false;
    var D = JY.DATA, changed = false;

    function moveTopics(q, fromSec, toSec) {
      (q.topicIds || []).forEach(function (tid) {
        var t = D.topics.filter(function (x) { return x.id === tid; })[0];
        if (t && t.sec === fromSec) { t.sec = toSec; changed = true; }
      });
    }
    function ensureTopic(secId, title) {
      var q = cnorm(title);
      var hit = D.topics.filter(function (t) { return t.sec === secId && cnorm(t.title) === q; })[0];
      if (hit) return hit;
      var t = {
        id: "t-repair-" + Date.now() + "-" + Math.floor(Math.random() * 1000), sec: secId,
        title: title, subtitle: "来自导入试卷", tags: ["导入"],
        oneLine: "（待补充）这个知识点来自你导入的试卷，点“AI 拓展”可自动生成讲解。",
        core: [], compare: null, mnemonic: "", mnemonicExplain: "", traps: [], exam: "", qids: []
      };
      D.topics.push(t);
      try { JY.extras().topics.push(t); } catch (e) { }
      return t;
    }

    // 1) 旧导入章：按知识点重新落位
    D.chapters.filter(function (c) { return /^impch-/.test(c.id); }).forEach(function (ch) {
      (ch.sections || []).forEach(function (sec) {
        D.questions.filter(function (q) { return q.sec === sec.id; }).forEach(function (q) {
          var p = classify(ch.module || "edu", q.kp, q.stem);
          if (p && p.sec && p.sec !== q.sec && !/^imp-/.test(p.sec)) {
            moveTopics(q, sec.id, p.sec);
            q.sec = p.sec;
            changed = true;
          }
        });
      });
    });

    // 2) 第四章第三节“终身教育”并回第一章第一节“教育概述”
    var ch4 = D.chapters.filter(function (c) { return c.id === "ch4"; })[0];
    var s43 = ch4 && (ch4.sections || []).filter(function (s) { return s.id === "4-3" || /终身教育/.test(s.title); })[0];
    if (s43) {
      var moved = 0;
      D.questions.filter(function (q) { return q.sec === s43.id; }).forEach(function (q) {
        if (!/终身/.test((q.kp || "") + (q.stem || ""))) return;
        moveTopics(q, s43.id, "1-1");
        q.sec = "1-1";
        if (/终身/.test(q.kp || "") || /终身/.test(q.stem || "")) q.kp = "终身教育";
        var t = ensureTopic("1-1", q.kp && /终身/.test(q.kp) ? q.kp : "终身教育");
        t.qids = t.qids || [];
        if (t.qids.indexOf(q.id) < 0) t.qids.push(q.id);
        q.topicIds = [t.id];
        moved++; changed = true;
      });
      if (moved && !D.questions.some(function (q) { return q.sec === s43.id; })) {
        ch4.sections = ch4.sections.filter(function (s) { return s.id !== s43.id; });
        changed = true;
      }
    }

    // 3) 合并同一节里重复的“导入”专题（同一份卷传两次时会生成两个“终身教育”）
    try {
      var exStore = JY.extras();
      var exTopics = exStore.topics;
      var keepers = {};
      D.topics.slice().forEach(function (t) {
        if (!/^t-(imp|repair)-/.test(t.id)) return;
        var key = t.sec + "|" + cnorm(t.title);
        var keep = keepers[key];
        if (!keep) {
          var curated = D.topics.filter(function (x) {
            return x.sec === t.sec && !/^t-(imp|repair)-/.test(x.id) && cnorm(x.title) === cnorm(t.title);
          })[0];
          keepers[key] = curated || t;
          return;
        }
        if (keep === t) return;
        keep.qids = keep.qids || [];
        (t.qids || []).forEach(function (qid) { if (keep.qids.indexOf(qid) < 0) keep.qids.push(qid); });
        D.questions.forEach(function (q) {
          if (!q.topicIds) return;
          q.topicIds = q.topicIds.map(function (id) { return id === t.id ? keep.id : id; });
        });
        D.topics = D.topics.filter(function (x) { return x.id !== t.id; });
        exTopics = exTopics.filter(function (x) { return x.id !== t.id; });
        changed = true;
      });
      exStore.topics = exTopics;
    } catch (e) { }

    // 4) 清掉已经空掉的旧导入章
    D.chapters = D.chapters.filter(function (c) {
      if (!/^impch-/.test(c.id)) return true;
      var has = (c.sections || []).some(function (s) {
        return D.questions.some(function (q) { return q.sec === s.id; });
      });
      if (!has) changed = true;
      return has;
    });
    if (changed) {
      try {
        var ex = JY.extras();
        ex.chapters = ex.chapters.filter(function (c) { return D.chapters.indexOf(c) >= 0; });
        JY.saveExtras();
      } catch (e) { }
    }
    return changed;
  }

  try {
    if (repairLegacyImports()) {
      try { window.JY.reload(); } catch (e) { }
    }
  } catch (e) { }

  // 首屏就是 #/import 时，app.js 可能先于本文件渲染，这里补一次
  try {
    if (location.hash.indexOf("#/import") === 0 && window.JY) window.JY.reload();
  } catch (e) { }
})();
