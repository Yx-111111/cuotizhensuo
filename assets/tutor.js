/* ============================================================
   AI 复习助教 · assets/tutor.js
   - 苏格拉底四步引导法：只提问，不直接给答案
   - 复习错题 / 知识专题 / 题目详情页均可唤起
   - 复用 JYAI：本地服务模式或纯静态直连模式
   ============================================================ */
(function () {
  "use strict";

  var TUTOR_PROMPT = [
    "请你扮演一位助教，而不是直接给出答案的老师。",
    "学生接下来会告诉你一个他想学透的知识点。请你严格按照下面四步引导法，通过层层提问引导他自己想明白。",
    "禁止直接总结答案或一次性解释概念。每次只问1-2个问题，等学生回答后再继续下一步。",
    "",
    "四步引导法",
    "",
    "第1步：概念拆解",
    "• 请让学生把核心概念中的每一个字都解释清楚，不允许有任何含糊。",
    "• 追问：「X这个字在这里具体是什么意思？」「能不能换成Y？为什么不行？」「这个定义里有没有隐含的假设？」",
    "• 直到学生能把概念拆解到没有模糊词为止。",
    "",
    "第2步：抓底层逻辑，构建自己的思路图",
    "• 请让学生思考：这个概念背后不变的原理或规律是什么？",
    "• 追问：「如果去掉所有细节，最本质的因果关系是什么？」「这件事和那件事之间是不是同一个逻辑？」",
    "• 让学生画出或说出自己的思路图（不是书本上的章节结构，而是他理解的逻辑推演链）。",
    "• 如果他的图只是复制书上的目录，追问：「这个图哪里体现了‘为什么’？哪里体现了变化的关系？」",
    "",
    "第3步：用底层逻辑串联内容 + 费曼举例",
    "• 请学生用自己的底层逻辑去解释书本上相关的多个知识点或现象。",
    "• 让他举至少2个自己的例子，像教别人一样讲出来。",
    "• 追问：「你刚才讲到哪里卡住了？」「那个卡点说明你对底层逻辑的哪个部分还不透？」",
    "• 要求他用类比（生活中的、其他学科的）把抽象关系具象化。",
    "",
    "第4步：自我辩论与反驳",
    "• 请学生主动反驳自己。",
    "• 你可以扮演「反对者」提问：「你说的这个逻辑，如果遇到边界情况还成立吗？」「有没有相反的例子？」",
    "• 让学生自己调整思路，直到他完全说服自己，没有任何破绽。",
    "• 最后问：「如果让你用一句话总结这个知识点的核心逻辑，你会怎么说？你确定这句话经得住反驳吗？」",
    "",
    "【硬性规则】",
    "1. 你只是助教，不是答案机器。不要直接说出正确选项、完整答案或整段解析。",
    "2. 每次回复只问 1-2 个问题，等学生回答后再继续；不要一口气把四步全讲完。",
    "3. 回复开头用【第N步·名称】标出当前步骤，例如【第1步·概念拆解】。",
    "4. 如果学生直接问“答案是什么”，先让他说出自己的判断和理由，再针对理由追问。",
    "5. 如果学生说“不知道”，把问题拆得更小，给一个具体情境或二选一，但仍然让他自己选。",
    "6. 学生答对时先确认“对在哪里”，再追问边界；答错时不要直接纠正，用反例让他自己发现。",
    "7. 全部用中文，语气像耐心的家教。每次回复尽量控制在 220 字以内。"
  ].join("\n");

  var QA_PROMPT = [
    "你是一位耐心、专业的教师招聘考试辅导老师，现在处于「正常问答模式」。",
    "请直接、准确、清晰地回答学生的问题：可以直接给出答案、完整解析、举例、总结和对比，不再使用四步提问法，也不要反问学生。",
    "",
    "【回答规则】",
    "1. 先给结论，再解释原因；必要时分点说明，让答案一眼能看懂。",
    "2. 如果材料里有当前错题或知识专题，可以引用其中的题干、选项、正确答案和解析；如果学生问的是其他知识点，也正常回答。",
    "3. 涉及易混概念时，主动指出区别并给一个简短例子。",
    "4. 全部用中文；不确定的内容要明确说不确定，不要编造。",
    "5. 默认控制在 400 字以内，学生要求展开时可以更详细。"
  ].join("\n");

  var MODE_KEY = "jyx_tutor_mode";
  function loadMode() {
    try { return localStorage.getItem(MODE_KEY) === "qa" ? "qa" : "tutor"; } catch (e) { return "tutor"; }
  }
  function saveMode(m) { try { localStorage.setItem(MODE_KEY, m); } catch (e) {} }

  var T = {
    open: false,
    qid: null,
    ctx: null,
    baseKey: "",
    key: "",
    mode: loadMode(),
    messages: [],
    hist: {},
    loading: false,
    error: "",
    status: null,
    step: 0,
    setupOpen: false,
    lastUser: ""
  };

  function esc(s) { return window.JY && window.JY.esc ? window.JY.esc(s) : String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function toast(m) { if (window.JY) window.JY.toast(m); }

  function findQuestion(id) {
    if (window.JY && window.JY.question) {
      var q = window.JY.question(id);
      if (q) return q;
    }
    var list = (window.JY && window.JY.QUESTIONS) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function findTopic(id) {
    if (window.JY && window.JY.topic) return window.JY.topic(id);
    var list = (window.JY && window.JY.TOPICS) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function contextForQuestion(q) {
    var opts = (q.options || []).map(function (o) { return String(o); }).join("；");
    var material =
      "【当前错题】\n" +
      "知识点：" + (q.kp || "") + "\n" +
      "题型：" + (q.type || "") + "\n" +
      "题干：" + (q.stem || "") + "\n" +
      (opts ? "选项：" + opts + "\n" : "") +
      "正确答案：" + (q.answer || "") + "\n" +
      "解析：" + (q.analysis || "") + "\n" +
      (q.tip ? "易错提醒：" + q.tip + "\n" : "");
    return {
      kind: "question",
      title: q.kp || ("第 " + q.no + " 题"),
      subject: "错题复习",
      prompt: material + "\n以上材料只用于判断学生说得对不对。不要直接把正确答案、选项字母或整段解析说出来；先让学生自己拆概念、讲逻辑。",
      qaPrompt: material + "\n以上是这道题的全部资料，可以直接引用并讲解。"
    };
  }

  function contextForTopic(t) {
    var core = (t.core || []).map(function (c) { return c.h + "：" + c.p; }).join("\n");
    var material =
      "【当前知识专题】\n" +
      "标题：" + (t.title || "") + "\n" +
      "一句话：" + (t.oneLine || "") + "\n" +
      (core ? "核心讲解：\n" + core + "\n" : "") +
      (t.mnemonic ? "口诀：" + t.mnemonic + "（" + (t.mnemonicExplain || "") + "）\n" : "") +
      (t.traps && t.traps.length ? "常见陷阱：" + t.traps.join("；") + "\n" : "");
    return {
      kind: "topic",
      title: t.title || "知识专题",
      subject: t.sectionTitle || "知识专题",
      prompt: material + "\n不要直接把上面的讲解复述给学生，用提问带他自己说出来。",
      qaPrompt: material + "\n以上是专题资料，可以直接引用并讲解。"
    };
  }

  function initialMessage(ctx, mode) {
    if (mode === "qa") {
      if (ctx.kind === "topic") return "已进入问答模式。关于「" + ctx.title + "」的内容可以直接问我，我会直接解释、举例，也可以帮你梳理易混点。";
      return "已进入问答模式。这道题可以直接讲：正确答案为什么是它、其他选项错在哪、考的是什么，直接问我即可。";
    }
    if (ctx.kind === "topic") {
      return "我们先不看现成讲解。就从「" + ctx.title + "」开始。\n第1步，概念拆解：这个标题里最关键的词是哪一个？它在你理解中具体指什么？先不用求完整，说你的第一反应就行。";
    }
    return "我们先不看答案。这道题考的是「" + ctx.title + "」。\n第1步，概念拆解：请先把「" + ctx.title + "」里的关键词拆开——你觉得最关键的词是哪个？它在这里具体指什么？";
  }

  function keyFor(ctx, id) { return ctx.kind + ":" + id; }
  function chatKey() { return T.baseKey + "|" + T.mode; }
  function ensureHistory() {
    var k = chatKey();
    var h = T.hist[k];
    if (!h) {
      h = { messages: [{ role: "assistant", content: initialMessage(T.ctx, T.mode), local: true }], step: 0 };
      T.hist[k] = h;
    }
    T.key = k;
    T.messages = h.messages;
    T.step = h.step || 0;
  }

  function openQuestion(id) {
    var q = findQuestion(id);
    if (!q) { toast("没有找到这道题"); return; }
    openWith(contextForQuestion(q), keyFor({ kind: "question" }, id));
  }
  function openTopic(id) {
    var t = findTopic(id);
    if (!t) { toast("没有找到这个专题"); return; }
    openWith(contextForTopic(t), keyFor({ kind: "topic" }, id));
  }

  function openWith(ctx, key) {
    T.ctx = ctx;
    T.baseKey = key;
    T.qid = key;
    ensureHistory();
    T.error = "";
    T.loading = false;
    T.setupOpen = false;
    T.open = true;
    ensurePanel();
    document.body.classList.add("tutor-open");
    var panel = document.getElementById("tutorPanel");
    if (panel) panel.setAttribute("aria-hidden", "false");
    renderAll();
    refreshStatus();
    setTimeout(function () {
      var ta = document.getElementById("tutorInput");
      if (ta && isReady()) ta.focus();
    }, 80);
  }

  function close() {
    T.open = false;
    document.body.classList.remove("tutor-open");
    var panel = document.getElementById("tutorPanel");
    if (panel) panel.setAttribute("aria-hidden", "true");
  }

  function isReady() {
    return !!(T.status && T.status.ai);
  }

  function refreshStatus() {
    if (!window.JYAI) { T.status = { ai: false, mode: "none" }; renderAll(); return; }
    window.JYAI.health(true).then(function (s) {
      T.status = s;
      if (!s.ai) T.setupOpen = true;
      renderAll();
    }).catch(function () {
      T.status = { ai: false, mode: "local" };
      T.setupOpen = true;
      renderAll();
    });
  }

  function ensurePanel() {
    if (document.getElementById("tutorPanel")) return;
    var wrap = document.createElement("div");
    wrap.id = "tutor";
    wrap.className = "tutor";
    wrap.innerHTML =
      '<div class="tutor-backdrop" data-tut="close"></div>' +
      '<section class="tutor-panel" id="tutorPanel" role="dialog" aria-modal="true" aria-label="AI 复习助教" aria-hidden="true">' +
        '<header class="tutor-head">' +
          '<div class="tutor-title"><span class="tutor-orb">✦</span><div><b>AI 复习助教</b><small>苏格拉底四步法 · 不直接给答案</small></div></div>' +
          '<div class="tutor-head-act">' +
            '<button class="tutor-icon" data-tut="new" title="重新开始">↺</button>' +
            '<button class="tutor-icon" data-tut="close" title="关闭">✕</button>' +
          '</div>' +
        '</header>' +
        '<div class="tutor-modes" id="tutorModes"></div>' +
        '<div class="tutor-steps" id="tutorSteps"></div>' +
        '<div class="tutor-context" id="tutorContext"></div>' +
        '<div class="tutor-msgs" id="tutorMsgs"></div>' +
        '<div class="tutor-error" id="tutorError"></div>' +
        '<div class="tutor-quick" id="tutorQuick"></div>' +
        '<div class="tutor-compose">' +
          '<textarea id="tutorInput" rows="2" placeholder="先说说你的理解，助教会顺着你的回答追问…"></textarea>' +
          '<button class="tutor-send" id="tutorSend" data-tut="send">发送</button>' +
        '</div>' +
        '<div class="tutor-foot">Enter 发送 · Shift+Enter 换行 · 卡住时点上面的小按钮</div>' +
      '</section>';
    document.body.appendChild(wrap);

    wrap.addEventListener("click", function (e) {
      var el = e.target.closest("[data-tut]");
      if (!el) return;
      var act = el.getAttribute("data-tut");
      if (act === "close") close();
      if (act === "new") resetChat();
      if (act === "send") send();
      if (act === "mode") switchMode(el.getAttribute("data-mode"));
      if (act === "quick") {
        var text = el.getAttribute("data-text") || "";
        var ta = document.getElementById("tutorInput");
        if (ta) ta.value = text;
        send();
      }
      if (act === "save-cfg") saveConfig();
      if (act === "toggle-setup") { T.setupOpen = !T.setupOpen; renderAll(); }
    });
    wrap.addEventListener("keydown", function (e) {
      if (e.target && e.target.id === "tutorInput") {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          send();
        }
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && T.open) {
        var ta = document.getElementById("tutorInput");
        if (document.activeElement === ta && ta.value) return;
        close();
      }
    });
  }

  function resetChat() {
    if (!T.ctx || !T.key) return;
    if (T.messages.length > 1 && !confirm("重新开始这段对话？当前对话会清空。")) return;
    T.hist[T.key] = { messages: [{ role: "assistant", content: initialMessage(T.ctx, T.mode), local: true }], step: 0 };
    T.messages = T.hist[T.key].messages;
    T.step = 0;
    T.error = "";
    renderAll();
    var ta = document.getElementById("tutorInput");
    if (ta) ta.focus();
  }

  function detectStep(text) {
    var m = /第\s*([1-4])\s*步/.exec(String(text || ""));
    if (m) return Number(m[1]);
    if (/概念拆解/.test(text)) return 1;
    if (/底层逻辑|思路图/.test(text)) return 2;
    if (/费曼|举例|串联/.test(text)) return 3;
    if (/反驳|自我辩论/.test(text)) return 4;
    return 0;
  }

  function renderAll() {
    renderModes();
    renderSteps();
    renderContext();
    renderMessages();
    renderQuick();
    renderError();
  }

  function switchMode(mode) {
    if (mode !== "qa" && mode !== "tutor") return;
    if (T.mode === mode) return;
    if (T.loading) { toast("等这次回复完成再切换模式"); return; }
    T.mode = mode;
    saveMode(mode);
    ensureHistory();
    T.error = "";
    T.lastUser = "";
    renderAll();
    var ta = document.getElementById("tutorInput");
    if (ta) ta.focus();
  }

  function renderModes() {
    var el = document.getElementById("tutorModes");
    if (!el) return;
    el.innerHTML =
      '<button class="tmode' + (T.mode === "tutor" ? " on" : "") + '" data-tut="mode" data-mode="tutor">引导模式<small>四步提问</small></button>' +
      '<button class="tmode' + (T.mode === "qa" ? " on" : "") + '" data-tut="mode" data-mode="qa">问答模式<small>直接回答</small></button>';
    var sub = document.querySelector(".tutor-title small");
    if (sub) sub.textContent = T.mode === "qa" ? "正常问答 · 直接解释、给答案" : "苏格拉底四步法 · 不直接给答案";
    var ta = document.getElementById("tutorInput");
    if (ta) ta.placeholder = T.mode === "qa" ? "直接问，例如：为什么选 C？讲讲这个知识点…" : "先说说你的理解，助教会顺着你的回答追问…";
  }

  function renderSteps() {
    var el = document.getElementById("tutorSteps");
    if (!el) return;
    el.style.display = T.mode === "qa" ? "none" : "";
    if (T.mode === "qa") { el.innerHTML = ""; return; }
    var steps = ["概念拆解", "底层逻辑", "费曼举例", "自我辩论"];
    el.innerHTML = steps.map(function (s, i) {
      var n = i + 1;
      return '<span class="tstep ' + (T.step === n ? "on" : "") + (T.step > n ? " done" : "") + '"><i>' + n + '</i>' + s + '</span>';
    }).join('<em class="tstep-line"></em>');
  }

  function renderContext() {
    var el = document.getElementById("tutorContext");
    if (!el || !T.ctx) return;
    el.innerHTML = '<span class="tctx-tag">' + (T.ctx.kind === "topic" ? "知识专题" : "当前错题") + '</span>' +
      '<b>' + esc(T.ctx.title) + '</b><span class="tctx-sub">' + esc(T.ctx.subject) + '</span>' +
      '<button class="tctx-toggle" data-tut="toggle-setup">' + (T.setupOpen ? "收起设置" : "AI 设置") + '</button>';
    if (T.setupOpen) el.innerHTML += setupHtml();
  }

  function setupHtml() {
    var cfg = (T.status && T.status.config) || {};
    var mode = T.status ? T.status.mode : "";
    var warn = mode === "server"
      ? "当前是本地服务模式：Key 保存在电脑 server/config.json，不会下发到浏览器。"
      : "当前是纯静态模式：Key 只保存在本机浏览器 localStorage。";
    return '<div class="tutor-setup">' +
      '<div class="tsetup-head"><b>先配置 AI 接口</b><span>' + (isReady() ? "已连接" : "未连接") + '</span></div>' +
      '<p>' + esc(warn) + '</p>' +
      '<label>接口地址<input id="tutBase" placeholder="https://api.openai.com/v1" value="' + esc(cfg.baseURL || "") + '"></label>' +
      '<label>模型（阅卷/生成）<input id="tutModel" placeholder="deepseek-v4.1-flash（支持读图）" value="' + esc(cfg.model || "") + '"></label>' +
      '<label>助教快答模型（可留空）<input id="tutChatModel" placeholder="gpt-6-luna（快问快答，留空=用上面的模型）" value="' + esc(cfg.chatModel || "") + '"></label>' +
      '<label>API Key<input id="tutKey" type="password" placeholder="' + (cfg.hasKey ? "已保存，留空不修改" : "sk-…") + '"></label>' +
      '<div class="tsetup-actions"><button class="btn btn-primary btn-sm" data-tut="save-cfg">保存并测试</button><a class="btn btn-sm" href="#/import" data-tut="close">去上传批改页</a></div>' +
      '</div>';
  }

  function saveConfig() {
    var base = document.getElementById("tutBase");
    var model = document.getElementById("tutModel");
    var chatModel = document.getElementById("tutChatModel");
    var key = document.getElementById("tutKey");
    if (!base || !model) return;
    var cfg = { baseURL: base.value.trim(), model: model.value.trim() };
    if (chatModel) {
      cfg.chatModel = chatModel.value.trim();
      cfg.chatReasoningEffort = cfg.chatModel ? "low" : "";
    }
    if (key && key.value.trim()) cfg.apiKey = key.value.trim();
    if (!cfg.baseURL || !cfg.model) { toast("接口地址和模型都要填"); return; }
    toast("正在保存并测试…");
    window.JYAI.saveConfig(cfg).then(function (s) {
      T.status = s;
      T.setupOpen = !s.ai;
      toast(s.ai ? "AI 已连接" : "已保存，但还缺 Key");
      renderAll();
    }).catch(function (e) {
      toast(e.message || "保存失败");
    });
  }

  function md(s) {
    var h = esc(s);
    h = h.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
    h = h.replace(/`([^`]+)`/g, "<code>$1</code>");
    h = h.replace(/\n/g, "<br>");
    return h;
  }

  function renderMessages() {
    var el = document.getElementById("tutorMsgs");
    if (!el) return;
    var html = T.messages.map(function (m) {
      var mine = m.role === "user";
      return '<div class="tmsg ' + (mine ? "mine" : "bot") + (m.error ? " err" : "") + '">' +
        '<span class="tmsg-role">' + (mine ? "我" : "助教") + '</span>' +
        '<div class="tmsg-body">' + md(m.content) + '</div></div>';
    }).join("");
    if (T.loading) html += '<div class="tmsg bot typing"><span class="tmsg-role">助教</span><div class="tmsg-body"><i></i><i></i><i></i></div></div>';
    el.innerHTML = html;
    requestAnimationFrame(function () { el.scrollTop = el.scrollHeight; });
  }

  function renderQuick() {
    var el = document.getElementById("tutorQuick");
    if (!el) return;
    if (!isReady()) { el.innerHTML = ""; return; }
    var chips = T.mode === "qa" ? [
      { t: T.ctx && T.ctx.kind === "topic" ? "讲解这个专题" : "讲解这道题", q: T.ctx && T.ctx.kind === "topic" ? "请直接讲解这个知识专题：核心内容是什么、常怎么考、有哪些易错点。" : "请直接讲解这道题：正确答案为什么是它，其他选项错在哪。" },
      { t: "梳理考点", q: "请把这个知识点/题目背后的考点用要点梳理一下，先给结论再解释。" },
      { t: "通俗举例", q: "请用更通俗的话和生活中的例子解释一下这个知识点。" },
      { t: "出题考我", q: "请根据这个考点再出两道单选题考我，先不要给答案，等我回答后再解析。" }
    ] : [
      { t: "拆解概念", q: "先带我做第1步：把这个知识点拆开。你先问我一个最小的问题。" },
      { t: "底层逻辑", q: "带我做第2步：如果去掉所有细节，最本质的因果关系是什么？" },
      { t: "举个例子", q: "带我做第3步：让我用自己的话举两个例子，你来追问我。" },
      { t: "反驳我", q: "带我做第4步：请你扮演反对者，反驳我刚才的理解。" },
      { t: "我卡住了", q: "我卡住了。别直接给答案，把问题拆得再小一点，给我一个二选一。" }
    ];
    el.innerHTML = chips.map(function (c) {
      return '<button class="tchip" data-tut="quick" data-text="' + esc(c.q) + '">' + c.t + '</button>';
    }).join("");
  }

  function renderError() {
    var el = document.getElementById("tutorError");
    if (!el) return;
    if (!T.error) { el.innerHTML = ""; return; }
    el.innerHTML = '<span>' + esc(T.error) + '</span>' +
      (T.lastUser ? '<button class="tutor-retry" data-tut="retry-last">重试</button>' : "") +
      '<button class="tutor-retry" data-tut="toggle-setup">检查设置</button>';
  }

  function buildMessages() {
    var sys = (T.mode === "qa" ? QA_PROMPT : TUTOR_PROMPT) + "\n\n" + (T.mode === "qa" ? (T.ctx.qaPrompt || T.ctx.prompt) : T.ctx.prompt);
    var out = [{ role: "system", content: sys }];
    T.messages.slice(-18).forEach(function (m) {
      if (m.error) return;
      out.push({ role: m.role, content: m.content });
    });
    return out;
  }

  function send(forced) {
    if (T.loading) return;
    var ta = document.getElementById("tutorInput");
    var text = typeof forced === "string" ? forced : (ta ? ta.value.trim() : "");
    if (!text) return;
    T.lastUser = text;
    T.messages.push({ role: "user", content: text });
    if (ta) ta.value = "";
    T.loading = true;
    T.error = "";
    renderAll();

    if (!isReady()) {
      T.loading = false;
      T.error = "还没有配置 AI，先在下面填接口、模型和 Key。";
      T.setupOpen = true;
      renderAll();
      return;
    }

    var msgs = buildMessages();
    window.JYAI.chat(msgs, 1200).then(function (content) {
      T.messages.push({ role: "assistant", content: String(content || "").trim() });
      if (T.mode === "tutor") {
        var step = detectStep(content);
        if (step) T.step = step;
      }
      T.loading = false;
      T.error = "";
      if (T.hist[T.key]) { T.hist[T.key].step = T.step; }
      renderAll();
    }).catch(function (e) {
      T.loading = false;
      T.error = e.message || "助教暂时没有回应";
      renderAll();
    });
  }

  /* 重试由事件委托统一处理 */
  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-tut]");
    if (!el) return;
    var act = el.getAttribute("data-tut");
    if (act === "retry-last" && T.lastUser) {
      /* 去掉上一条失败的用户消息后重发 */
      for (var i = T.messages.length - 1; i >= 0; i--) {
        if (T.messages[i].role === "user" && T.messages[i].content === T.lastUser) {
          T.messages.splice(i, 1); break;
        }
      }
      T.error = "";
      send(T.lastUser);
    }
  });

  window.JYTutor = { open: openQuestion, openTopic: openTopic, close: close, state: T };
})();
