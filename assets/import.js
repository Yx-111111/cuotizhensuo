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
    serverOK: false
  };

  function esc(s) { return window.JY.esc(s); }
  function toast(m) { window.JY.toast(m); }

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
    }).filter(function (it) { return it.stem && it.stem.length > 4; })
      .map(function (it, i) { it.no = i + 1; return it; });
  }

  function parseKeyText(text) {
    var out = {};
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

  function detectKey(pages) {
    var all = pages.map(function (p) { return p.text || ""; }).join("\n");
    var i = all.search(/(参考答案|答案与解析|答案速查|参考答案与解析)/);
    var tail = i >= 0 ? all.slice(i) : all.slice(-1500);
    return parseKeyText(tail);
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
      S.ai = { ai: snap.ai, model: snap.model, mode: snap.mode };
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
    if (S.mode === "local") return localParse(file, false);
    return fileToBase64(file).then(function (b64) {
      return api("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name, dataB64: b64 })
      });
    }).then(function (out) {
      S.pages = out.pages || [];
      S.items = splitQuestions((out.pages || []).map(function (p) { return p.text; }).join("\n"));
      var key = detectKey(S.pages);
      S.items.forEach(function (it) { if (key[it.no]) it.answer = key[it.no]; });
      S.busy = ""; S.step = 2; S.graded = false;
      if (!S.items.length) S.error = "没有从 PDF 里识别出题目。扫描版（图片型）PDF 请用“AI 识别手写/整卷”模式。";
      paint();
    }).catch(function (e) {
      S.busy = ""; S.error = "解析失败：" + e.message; paint();
    });
  }

  /* ---------- 纯前端解析（无服务端，GitHub Pages / 手机直接用） ---------- */
  function localParse(file, imagesOnly) {
    var needImg = imagesOnly || !!(S.ai && S.ai.ai);
    return file.arrayBuffer().then(function (buf) { return localParseBuffer(buf, needImg); });
  }

  function localParseBuffer(buf, needImages) {
    var pdfUrl = new URL("assets/vendor/pdf/pdf.min.js", location.href).href;
    var workerUrl = new URL("assets/vendor/pdf/pdf.worker.min.js", location.href).href;
    var cMapUrl = new URL("assets/vendor/pdf/cmaps/", location.href).href;
    var fontUrl = new URL("assets/vendor/pdf/standard_fonts/", location.href).href;

    S.busy = "正在解析 PDF…"; paint();
    return import(pdfUrl).then(function (pdfjs) {
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      return pdfjs.getDocument({
        data: new Uint8Array(buf),
        cMapUrl: cMapUrl, cMapPacked: true,
        standardFontDataUrl: fontUrl,
        isEvalSupported: false
      }).promise;
    }).then(function (doc) {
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
                var base = page.getViewport({ scale: 1 });
                var scale = Math.min(1.95, 1500 / base.width);
                var vp = page.getViewport({ scale: scale });
                var entry = { n: n, text: lines.join("\n"), w: 0, h: 0, img: "" };
                if (!needImages) { pages.push(entry); return null; }
                try {
                  var canvas = document.createElement("canvas");
                  canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
                  var ctx = canvas.getContext("2d");
                  if (!ctx) throw new Error("no 2d");
                  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
                  return page.render({ canvasContext: ctx, viewport: vp, canvas: canvas }).promise.then(function () {
                    entry.w = canvas.width; entry.h = canvas.height;
                    entry.img = canvas.toDataURL("image/jpeg", 0.8);
                    pages.push(entry);
                  }).catch(function () { pages.push(entry); });
                } catch (e2) { pages.push(entry); return null; }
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
        S.busy = ""; S.step = 2; S.graded = false; S.error = "";
        if (!S.items.length) S.error = "没有识别出文字（可能是扫描版 PDF）。可以点“AI 识别手写/整卷”，或改用“粘贴题目文字”。";
        paint();
        return true;
      });
    }).catch(function (e) {
      S.busy = ""; S.error = "浏览器解析失败：" + (e && e.message ? e.message : e) + "；可以改用“粘贴题目文字”。";
      paint();
      return false;
    });
  }

  function parseImage(file) {
    S.busy = "正在读取图片…";
    paint();
    return fileToBase64(file).then(function (b64) {
      S.pages = [{ n: 1, text: "", img: "data:" + (file.type || "image/jpeg") + ";base64," + b64 }];
      S.items = [];
      S.busy = ""; S.step = 2; S.error = "图片卷需要点“AI 识别手写/整卷”，由 AI 读题并批改。";
      paint();
    });
  }

  function aiGradePages() {
    if (!S.ai || !S.pages.length) { toast("先上传试卷"); return; }
    var pages = S.pages.map(function (p) { return p.img; }).filter(Boolean);
    if (!pages.length) { toast("这份 PDF 没有页面图"); return; }
    var groups = [], size = 3;
    for (var i = 0; i < pages.length; i += size) groups.push(pages.slice(i, i + size));
    var done = 0, acc = [];
    S.busy = "AI 正在批改：0/" + groups.length + " 组";
    paint();
    var chain = Promise.resolve();
    groups.forEach(function (g, gi) {
      chain = chain.then(function () {
        S.busy = "AI 正在批改第 " + (gi + 1) + "/" + groups.length + " 组…";
        paint();
        return window.JYAI.grade(g, "这是同一份试卷的第 " + (gi * size + 1) + "-" + (gi * size + g.length) + " 页。").then(function (out) {
          var items = (out.data && out.data.items) || [];
          acc = acc.concat(items);
          done++;
        });
      });
    });
    chain.then(function () {
      mergeAI(acc);
      S.busy = ""; S.aiUsed = true; S.step = 2; S.error = "";
      if (!S.items.length) S.error = "AI 没有返回可用的题目，请检查模型是否支持图片输入。";
      paint();
    }).catch(function (e) {
      S.busy = ""; S.error = "AI 批改失败：" + e.message; paint();
    });
  }

  function mergeAI(list) {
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

  /* ---------------- 入库 ---------------- */
  function buildRecords() {
    var bad = S.items.filter(function (it) { return it.ok === false; });
    var good = S.items.filter(function (it) { return it.ok === true; });
    var st = stats();
    var ts = Date.now();
    var secId = "imp-" + ts;
    var kpMap = {};
    var questions = bad.map(function (it) {
      var kp = it.kp || ("第 " + it.no + " 题考点");
      kpMap[kp] = kpMap[kp] || [];
      var qid = "q-" + secId + "-" + it.no;
      kpMap[kp].push(qid);
      return {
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
    });
    var topics = Object.keys(kpMap).map(function (kp, i) {
      return {
        id: "t-" + secId + "-" + i, sec: secId,
        title: kp, subtitle: "来自导入试卷",
        tags: ["导入"],
        oneLine: "（待补充）这个知识点来自你导入的试卷，点“AI 拓展”可自动生成讲解。",
        core: [],
        compare: null,
        mnemonic: "",
        mnemonicExplain: "",
        traps: [],
        exam: "",
        qids: kpMap[kp],
        sectionTitle: S.saveAs || S.fileName
      };
    });
    questions.forEach(function (q) {
      topics.forEach(function (t) { if (t.title === q.kp) q.topicIds = [t.id]; });
    });
    var diagnosis = {
      summary: "本次导入 " + S.items.length + " 题，答对 " + st.correct + "，答错 " + st.wrong + "，正确率 " + st.rate + "%。",
      types: st.byType.map(function (t) {
        return { name: t.name, total: t.total, correct: t.correct, wrong: t.wrong, rate: t.total ? Math.round(t.correct / t.total * 1000) / 10 : 0 };
      }),
      clusters: Object.keys(kpMap).map(function (kp) {
        return { title: kp, qids: kpMap[kp], note: "同一知识点错 " + kpMap[kp].length + " 题。" };
      }),
      strategy: [
        "先重做本页错题，确认每题的错因能说出口。",
        "把本页知识点加入专题，三天后再做一次变式。",
        "同类题连续两次全对，才算掌握。"
      ]
    };
    return {
      moduleId: S.moduleId,
      secId: secId,
      sectionTitle: S.saveAs || (S.fileName.replace(/\.pdf$/i, "") || "导入试卷"),
      source: S.fileName + (S.aiUsed ? " · AI 批改" : " · 本地批改"),
      stats: { answered: S.items.length, correct: st.correct, wrong: bad.length, format: bad.filter(function (b) { return b.blank; }).length, rate: st.rate },
      diagnosis: diagnosis,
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
    var steps = ["选择试卷", "校对题目", "批改结果", "入库"];
    var head = '<div class="page-head"><div><h1>上传批改</h1><p>PDF 直接解析文字；拍照卷交给 AI 识别。批完可以一键入库，错题和知识点会自动接进复习站。</p></div>' +
      '<div class="head-actions"><button class="btn" data-act="settings">AI 设置</button></div></div>' +
      '<div class="imp-steps">' + steps.map(function (s, i) {
        var n = i + 1;
        return '<div class="imp-step ' + (S.step === n ? "on" : S.step > n ? "done" : "") + '"><i>' + (S.step > n ? "✓" : n) + '</i><span>' + s + '</span></div>';
      }).join("") + '</div>';

    var ready = !!(S.ai && S.ai.ai);
    var status = '<div class="imp-svc ' + (ready ? "ok" : "warn") + '">' +
      '<span class="dot"></span>' +
      (S.serverOK
        ? ("本地服务已连接 · AI " + (ready ? ("已配置（" + esc(S.ai.model) + "）") : "未配置（只能文字批改）"))
        : ("纯前端模式 · PDF 在手机/浏览器里解析 · AI " + (ready ? ("已配置（" + esc(S.ai.model) + "）") : "未配置（点“AI 设置”填一次）"))) +
      '</div>';

    var err = S.error ? '<div class="imp-error">' + esc(S.error) + '<button class="link-btn" data-act="close-err">知道了</button></div>' : "";
    var busy = S.busy ? '<div class="imp-busy"><span class="spinner"></span>' + esc(S.busy) + '</div>' : "";

    var stage = "";
    if (S.step === 1) stage = step1();
    else if (S.step === 2) stage = step2();
    else if (S.step === 3) stage = step3();
    else stage = step4();

    return head + status + err + busy + stage + settingsPanel();
  }

  function step1() {
    var mods = window.JY.DATA.modules.filter(function (m) { return m.enabled; });
    return '<div class="card imp-drop" id="impDrop">' +
      '<input type="file" id="impFile" accept=".pdf,image/*" hidden>' +
      '<div class="imp-drop-icon">⇪</div>' +
      '<b>把试卷拖进来，或点击选择</b>' +
      '<p class="muted small">支持 PDF（有文字层）与 JPG/PNG 拍照卷；单份建议 ≤ 40 页。</p>' +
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

  function step3() {
    var st = stats();
    var bad = S.items.filter(function (it) { return it.ok === false; });
    var kpCount = {};
    bad.forEach(function (it) { var k = it.kp || "未标注知识点"; kpCount[k] = (kpCount[k] || 0) + 1; });
    var weak = Object.keys(kpCount).sort(function (a, b) { return kpCount[b] - kpCount[a]; }).slice(0, 6);
    var typeRows = st.byType.map(function (t) {
      return '<tr><td>' + esc(t.name) + '</td><td class="c">' + t.total + '</td><td class="c">' + t.correct + '</td><td class="c">' + t.wrong + '</td><td class="c">' + (t.total ? Math.round(t.correct / t.total * 1000) / 10 : 0) + '%</td></tr>';
    }).join("");
    var cards = bad.map(function (it) {
      return '<div class="imp-q">' +
        '<div class="qtag"><span>Q' + it.no + '</span><span class="badge">' + esc(it.type) + '</span>' +
        (it.kp ? '<span class="badge">' + esc(it.kp) + '</span>' : '') +
        (it.blank ? '<span class="badge mid">未作答</span>' : '<span class="badge no">错误</span>') + '</div>' +
        '<div class="stem">' + esc(it.stem) + '</div>' +
        (it.options.length ? '<div class="opts">' + it.options.map(function (o) { return '<span>' + esc(o.k + ". " + o.v) + '</span>'; }).join("") + '</div>' : '') +
        '<div class="ansline">答案：<b>' + esc(it.answer || "—") + '</b>　你的作答：<i>' + esc(it.blank ? "未作答" : (it.mine || "—")) + '</i></div>' +
        (it.analysis ? '<div class="ana">' + esc(it.analysis) + '</div>' : '') +
        (it.tip ? '<div class="tip">' + esc(it.tip) + '</div>' : '') +
        '</div>';
    }).join("");
    return '<div class="imp-result">' +
      '<div class="card imp-score">' +
      '<div class="ring" style="--p:' + Math.round(st.rate) + '"><span>' + st.rate + '%</span></div>' +
      '<div><h2>' + st.correct + ' / ' + (st.total - st.noKey) + ' 题正确</h2>' +
      '<p class="muted">共 ' + st.total + ' 题，答错 ' + st.wrong + ' 题' + (st.blank ? '（含未作答 ' + st.blank + '）' : '') + (st.noKey ? '，' + st.noKey + ' 题没有答案未计入' : '') + '。</p>' +
      '<div class="imp-actions"><button class="btn btn-primary" data-act="toSave">下一步：入库</button><button class="btn" data-act="backEdit">返回改答案</button></div></div>' +
      '</div>' +
      '<div class="imp-cols">' +
      '<div class="card"><h3>题型分布</h3><table class="imp-table small"><thead><tr><th>题型</th><th class="c">题量</th><th class="c">对</th><th class="c">错</th><th class="c">正确率</th></tr></thead><tbody>' + typeRows + '</tbody></table></div>' +
      '<div class="card"><h3>薄弱知识点</h3>' + (weak.length ? '<div class="weak-list">' + weak.map(function (k, i) {
        return '<div class="weak-item"><span class="weak-rank">' + (i + 1) + '</span><span class="weak-body"><b>' + esc(k) + '</b><span>' + kpCount[k] + ' 题错</span></span></div>';
      }).join("") + '</div>' : '<p class="muted small">没有错题，或者还没填答案。</p>') + '</div>' +
      '</div>' +
      '<h2 class="imp-h2">错题与解析（' + bad.length + '）</h2>' + (cards || '<p class="muted">全对，没什么可入库的。</p>') +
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
      '<p class="muted small">写入后可在“分章错题 → 导入的试卷”里看到；错题进入间隔重复，知识点会生成专题卡片（可用 AI 拓展）。</p>' +
      '</div>';
  }

  function settingsPanel() {
    var snap = (window.JYAI && window.JYAI.snapshot) ? window.JYAI.snapshot() : null;
    var ai = (snap && snap.config) ? snap.config : (S.ai || {});
    var modeNote = (snap && snap.mode === "server")
      ? "当前：本地服务模式，Key 存在电脑 server/config.json。"
      : "当前：纯前端模式，Key 只存在这台设备的浏览器里，换设备要重新填。";
    return '<div class="imp-settings" id="impSettings" hidden>' +
      '<div class="card">' +
      '<div class="imp-toolbar"><h3 style="margin:0">AI 设置</h3><button class="link-btn" data-act="closeSettings">关闭</button></div>' +
      '<p class="muted small">兼容 OpenAI 接口的服务都行：DeepSeek、通义千问（DashScope 兼容模式）、智谱 GLM-4V、Kimi、OpenAI。要识别手写，模型必须支持图片。</p>' +
      '<p class="muted small"><b>' + modeNote + '</b> 手机浏览器直接连模型时，若提示跨域失败，换服务商或改回电脑本地服务模式。</p>' +
      '<table class="imp-table"><tbody>' +
      '<tr><th style="width:110px">接口地址</th><td><input class="imp-in wide" id="aiBase" placeholder="https://api.deepseek.com/v1" value="' + esc(ai.baseURL || "") + '"></td></tr>' +
      '<tr><th>模型</th><td><input class="imp-in wide" id="aiModel" placeholder="deepseek-chat / qwen-vl-max" value="' + esc(ai.model || "") + '"></td></tr>' +
      '<tr><th>API Key</th><td><input class="imp-in wide" id="aiKey" type="password" placeholder="' + (ai.hasKey ? "已保存，留空则不修改" : "sk-…") + '"></td></tr>' +
      '</tbody></table>' +
      '<div class="imp-actions"><button class="btn btn-primary" data-act="saveAI">保存</button><button class="btn" data-act="selftest">自检本地解析</button><span class="muted small">' + (modeNote.indexOf("服务") >= 0 ? "Key 存在电脑 server/config.json。" : "Key 只存在这台设备，不会上传。") + '</span></div>' +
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
        if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
      });
      input.addEventListener("change", function () {
        if (input.files && input.files[0]) handleFile(input.files[0]);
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
  }

  function handleFile(file) {
    S.error = ""; S.fileName = file.name; S.pages = []; S.items = []; S.graded = false; S.aiUsed = false;
    var mod = document.getElementById("impModule");
    if (mod) S.moduleId = mod.value;
    var aiChk = document.getElementById("impAI");
    S.autoAI = aiChk ? aiChk.checked : false;
    if (isPDF(file.name, file.type)) {
      parsePDF(file).then(function () {
        if (S.autoAI && S.ai && S.ai.ai && S.pages.length) aiGradePages();
      });
    } else if (isImg(file.name, file.type)) {
      parseImage(file).then(function () {
        if (S.ai && S.ai.ai) aiGradePages();
        else { S.error = "图片卷需要 AI：请先在“AI 设置”里配置支持图片的模型。"; paint(); }
      });
    } else {
      S.error = "只支持 PDF 或图片（JPG/PNG）。"; paint();
    }
  }

  function saveAI() {
    var base = document.getElementById("aiBase").value.trim();
    var model = document.getElementById("aiModel").value.trim();
    var key = document.getElementById("aiKey").value.trim();
    if (!base || !model) { toast("接口地址和模型都要填"); return; }
    window.JYAI.saveConfig({ baseURL: base, model: model, apiKey: key }).then(function (r) {
      toast(r.ai ? "已保存，AI 可用" : "已保存（Key 未填则不变）");
      return checkServer();
    }).then(function () { paint(); }).catch(function (e) { toast("保存失败：" + e.message); });
  }

  function doGrade() {
    gradeList();
    S.step = 3; S.error = ""; paint();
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
    toast("已写入复习站：" + payload.questions.length + " 道错题");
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
    paint();
  }

  /* 自检：用一张内置的示例 PDF 走一遍本地解析，确认这台设备能解析 */
  function runSelfTest() {
    var B64 = "JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9iago8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCA1OTUgODQyXS9SZXNvdXJjZXM8PC9Gb250PDwvRjEgNSAwIFI+Pj4+L0NvbnRlbnRzIDQgMCBSPj4KZW5kb2JqCjQgMCBvYmoKPDwvTGVuZ3RoIDQ0Pj4Kc3RyZWFtCkJUIC9GMSAyNCBUZiA3MiA3MDAgVGQgKEhlbGxvIFBERikgVGogRVQKZW5kc3RyZWFtCmVuZG9iago1IDAgb2JqCjw8L1R5cGUvRm9udC9TdWJ0eXBlL1R5cGUxL0Jhc2VGb250L0hlbHZldGljYT4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1MiAwMDAwMCBuIAowMDAwMDAwMTAxIDAwMDAwIG4gCjAwMDAwMDIxOCAwMDAwMCBuIAowMDAwMDAwMzEwIDAwMDAwIG4gCnRyYWlsZXIKPDwvU2l6ZSA2L1Jvb3QgMSAwIFI+PgpzdGFydHhyZWYKMzg5CiUlRU9GCg==";
    try {
      var bin = atob(B64), u8 = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      toast("自检中…");
      localParseBuffer(u8.buffer, false).then(function (ok) {
        toast(ok ? "自检通过：这台设备可以解析 PDF" : "自检失败：请改用“粘贴题目文字”");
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
      else if (act === "settings") { var p = document.getElementById("impSettings"); if (p) p.hidden = false; }
      else if (act === "closeSettings") { var p2 = document.getElementById("impSettings"); if (p2) p2.hidden = true; }
      else if (act === "saveAI") saveAI();
      else if (act === "grade") doGrade();
      else if (act === "back") { S.step = 1; S.items = []; S.pages = []; paint(); }
      else if (act === "backEdit") { S.step = 2; paint(); }
      else if (act === "toSave") { S.step = 4; paint(); }
      else if (act === "backResult") { S.step = 3; paint(); }
      else if (act === "save") doSave();
      else if (act === "aigrade") aiGradePages();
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
      else if (act === "help-online") window.JY.go("#/help");
    });
  }

  window.JYImport = { render: render, mount: mount, state: S, _paint: paint, debugParseBuffer: localParseBuffer };

  // 首屏就是 #/import 时，app.js 可能先于本文件渲染，这里补一次
  try {
    if (location.hash.indexOf("#/import") === 0 && window.JY) window.JY.reload();
  } catch (e) { }
})();
