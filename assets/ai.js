/* ============================================================
   AI 适配层 · assets/ai.js
   两种模式：
   - server：本地服务在（/api/health 可达），Key 存电脑，请求走服务端
   - local ：纯静态（GitHub Pages / 手机上），直接调用模型接口，Key 存本机浏览器
   ============================================================ */
(function () {
  "use strict";

  var LS_KEY = "jyx_ai_v1";
  var state = { mode: "unknown", serverAI: false, serverKeyInvalid: false, checkedAt: 0, base: "" };
  var serverTimer = null;

  function readCfg() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; }
    catch (e) { return {}; }
  }
  function writeCfg(c) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(c)); return true; } catch (e) { return false; }
  }
  function keyLooksFake(k) {
    k = String(k || "").trim();
    return !k || /[\u4e00-\u9fa5]/.test(k) || /x{6,}/i.test(k) || /^(sk-)?(你的|填入|替换|粘贴)/.test(k);
  }

  function timeoutFetch(url, opts, ms) {
    var ac = new AbortController();
    var t = setTimeout(function () { ac.abort(); }, ms);
    var o = Object.assign({}, opts || {}, { signal: ac.signal });
    return fetch(url, o).finally(function () { clearTimeout(t); });
  }

  function apiBase() {
    var c = readCfg();
    return String(c.serverURL || "").replace(/\/+$/, "");
  }
  function apiURL(path) {
    return (state.mode === "server" && state.base ? state.base : "") + path;
  }
  function healthOnce(prefix) {
    return timeoutFetch(prefix + "/api/health", { method: "GET" }, 2200)
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (j) { return { prefix: prefix, data: j }; });
  }
  function health(force) {
    if (!force && state.mode !== "unknown" && Date.now() - state.checkedAt < 20000) {
      return Promise.resolve(snapshot());
    }
    var candidates = [];
    if (apiBase()) candidates.push(apiBase());
    candidates.push("");
    if (location.protocol === "file:" || location.protocol === "http:" || location.protocol === "https:") {
      if (candidates.indexOf("http://127.0.0.1:8787") < 0) candidates.push("http://127.0.0.1:8787");
      if (candidates.indexOf("http://localhost:8787") < 0) candidates.push("http://localhost:8787");
    }
    var chain = Promise.reject(new Error("no server"));
    candidates.forEach(function (prefix) {
      chain = chain.catch(function () { return healthOnce(prefix); });
    });
    return chain.then(function (hit) {
        var j = hit.data;
        var c = readCfg();
        var localReady = !!(c.baseURL && c.model && c.apiKey && !keyLooksFake(c.apiKey));
        // 本地服务没配 AI、但浏览器里已经配过：继续用浏览器直连，别让用户重填
        if (!j.ai && localReady) {
          state.mode = "local";
          state.base = "";
          state.serverAI = false;
          state.checkedAt = Date.now();
          return snapshot();
        }
        state.mode = "server";
        state.base = hit.prefix;
        state.serverAI = !!j.ai;
        state.serverKeyInvalid = !!j.keyInvalid;
        state.serverModel = j.model || "";
        state.serverChatModel = j.chatModel || j.model || "";
        state.checkedAt = Date.now();
        return snapshot();
      })
      .catch(function () {
        state.mode = "local";
        state.base = "";
        state.serverAI = false;
        state.checkedAt = Date.now();
        return snapshot();
      });
  }

  function snapshot() {
    var c = readCfg();
    var ai = state.mode === "server"
      ? { ready: state.serverAI, model: state.serverModel || "", chatModel: state.serverChatModel || state.serverModel || "", keyInvalid: state.serverKeyInvalid }
      : { ready: !!(c.baseURL && c.model && c.apiKey && !keyLooksFake(c.apiKey)), model: c.model || "", keyInvalid: !!(c.apiKey && keyLooksFake(c.apiKey)) };
    return {
      mode: state.mode,
      ai: ai.ready,
      model: ai.model,
      keyInvalid: !!ai.keyInvalid,
      config: state.mode === "server"
        ? { baseURL: state.base || "", model: state.serverModel || "", chatModel: state.serverChatModel || "", hasKey: !!state.serverAI, keyInvalid: !!state.serverKeyInvalid }
        : { baseURL: c.baseURL || "", model: c.model || "", chatModel: c.chatModel || "", hasKey: !!c.apiKey, keyInvalid: !!ai.keyInvalid }
    };
  }

  function saveConfig(cfg) {
    if (state.mode === "server") {
      return fetch(apiURL("/api/config"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ai: cfg })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.ok) throw new Error(j.error || "保存失败");
        state.serverAI = !!j.ai;
        state.checkedAt = 0;
        return snapshot();
      });
    }
    var c = readCfg();
    if (typeof cfg.baseURL === "string") c.baseURL = cfg.baseURL.trim();
    if (typeof cfg.model === "string") c.model = cfg.model.trim();
    if (typeof cfg.chatModel === "string") c.chatModel = cfg.chatModel.trim();
    if (typeof cfg.chatReasoningEffort === "string") c.chatReasoningEffort = cfg.chatReasoningEffort.trim();
    if (typeof cfg.apiKey === "string" && cfg.apiKey.trim()) {
      if (keyLooksFake(cfg.apiKey)) {
        return Promise.reject(new Error("这把 API Key 是占位符（sk-xxxxxxxx 或带中文说明），不是真的 Key。请到服务商控制台复制完整 Key 再保存。"));
      }
      c.apiKey = cfg.apiKey.trim();
    }
    if (cfg.clearKey) c.apiKey = "";
    writeCfg(c);
    state.checkedAt = 0;
    return Promise.resolve(snapshot());
  }

  /* ---------- 直连模型 ---------- */
  var GRADE_SYSTEM = '你是教师招聘考试（教育公共基础）的阅卷老师，任务是逐页阅读试卷照片，识别印刷题目与手写作答，并给出批改。\n\n只输出一个 JSON 对象，不要任何解释文字、不要 markdown 代码块。格式：\n{"items":[{"no":1,"type":"单选|多选|判断","stem":"题干","options":["A.…","B.…"],"mine":"学生的作答","answer":"正确答案","correct":true,"analysis":"为什么对/错，100字内","tip":"一句话口诀或抓手","kp":"知识点名称","confidence":"high|low"}]}\n\n规则：\n1. 判断题的 mine/answer 写“对”或“错”；多选答案字母升序拼接，如 ABD。\n2. 学生作答看不清就写 "?"，confidence 标 low；不要猜。\n3. 只识别卷面上真实存在的题目，不要补题、不要改题。\n4. answer 要按教材通行表述给出标准答案；若题目本身有争议，correct 按标准答案判，analysis 里注明“存疑”。\n5. 没有手写作答的题，mine 写 ""。\n6. 题目跨页时合并为一条。';

  var EXPAND_SYSTEM = '你是教师招聘考试辅导老师。针对给定知识点，输出用于错题复习站的知识卡片。\n\n只输出一个 JSON 对象，不要 markdown 代码块：\n{"title":"知识点标题","subtitle":"一句话副标题","oneLine":"一句话核心记忆","core":[{"h":"小标题","p":"2-3句讲解"}],"compare":{"title":"易混对比","headers":["","",""],"rows":[["","",""]]},"mnemonic":"口诀","mnemonicExplain":"口诀解释","traps":["陷阱1","陷阱2"],"exam":"考场上怎么用，2-3句"}\n\n要求：core 3-6 条；compare 可为 null；traps 3-5 条；全部中文；紧扣教师招聘教材表述，不要泛泛而谈。';

  function extractJSON(text) {
    var s = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    var i = s.indexOf("{"), j = s.lastIndexOf("}");
    if (i >= 0 && j > i) s = s.slice(i, j + 1);
    return JSON.parse(s);
  }

  function postChat(c, body, maxTokens) {
    var url = c.baseURL.replace(/\/+$/, "") + "/chat/completions";
    return timeoutFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + c.apiKey },
      body: JSON.stringify(body)
    }, 180000).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) {
          var msg = t.slice(0, 300);
          try { msg = JSON.parse(t).error.message || msg; } catch (e) { }
          if (r.status === 0 || /CORS|Failed to fetch/i.test(msg)) msg = "浏览器被跨域拦截，或接口地址不对";
          var err = new Error("模型接口报错 " + r.status + "：" + msg);
          err.status = r.status; err.body = t;
          throw err;
        }
        var j = JSON.parse(t);
        var content = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!content) throw new Error("模型没有返回内容");
        return content;
      });
    });
  }

  function callDirect(messages, maxTokens) {
    var c = readCfg();
    if (!(c.baseURL && c.model && c.apiKey)) {
      return Promise.reject(new Error("还没有配置 AI：点“AI 设置”填接口、模型和 Key"));
    }
    if (keyLooksFake(c.apiKey)) {
      return Promise.reject(new Error("API Key 是占位符（sk-xxxxxxxx…），请换成服务商控制台里的真 Key"));
    }
    var body = {
      model: c.model, messages: messages, temperature: 0.2,
      max_tokens: maxTokens || 8000,
      response_format: { type: "json_object" }
    };
    return postChat(c, body).catch(function (e) {
      var text = String((e && e.body) || e && e.message || "");
      if ((e.status === 400 || e.status === 422) && /response_format|json_object|max_tokens|max_completion_tokens/i.test(text)) {
        delete body.response_format;
        body.max_tokens = Math.min(body.max_tokens || 8000, 4000);
        return postChat(c, body);
      }
      throw e;
    });
  }

  /* 普通对话：不强制 JSON，用于复习时的 AI 助教 */
  function callDirectChat(messages, maxTokens) {
    var c = readCfg();
    if (!(c.baseURL && c.model && c.apiKey)) {
      return Promise.reject(new Error("还没有配置 AI：请在助教面板里填接口、模型和 Key"));
    }
    if (keyLooksFake(c.apiKey)) {
      return Promise.reject(new Error("API Key 是占位符（sk-xxxxxxxx…），请换成服务商控制台里的真 Key"));
    }
    var url = c.baseURL.replace(/\/+$/, "") + "/chat/completions";
    var model = c.chatModel || c.model;
    var chatBody = {
      model: model, messages: messages, temperature: 0.6,
      max_tokens: maxTokens || 1200
    };
    if (c.chatReasoningEffort) chatBody.reasoning_effort = c.chatReasoningEffort;
    return timeoutFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + c.apiKey },
      body: JSON.stringify(chatBody)
    }, 120000).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) {
          var msg = t.slice(0, 300);
          try { msg = JSON.parse(t).error.message || msg; } catch (e) { }
          if (r.status === 0 || /CORS|Failed to fetch/i.test(msg)) msg = "浏览器被跨域拦截，或接口地址不对";
          throw new Error("模型接口报错 " + r.status + "：" + msg);
        }
        var j = JSON.parse(t);
        var content = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!content) throw new Error("模型没有返回内容");
        return content;
      });
    });
  }

  function grade(images, extra) {
    if (state.mode === "server") {
      return fetch(apiURL("/api/ai/grade"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images: images, extra: extra || "" })
      }).then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || "批改失败"); return j; }); });
    }
    var content = [{ type: "text", text: "请批改下面 " + images.length + " 页试卷。" + (extra || "") + "\n只输出 JSON。" }];
    images.forEach(function (img, i) {
      content.push({ type: "text", text: "第 " + (i + 1) + " 页：" });
      content.push({ type: "image_url", image_url: { url: img } });
    });
    return callDirect([
      { role: "system", content: GRADE_SYSTEM },
      { role: "user", content: content }
    ], 12000).then(function (txt) { return { ok: true, data: extractJSON(txt) }; });
  }

  function expand(kp, context) {
    if (state.mode === "server") {
      return fetch(apiURL("/api/ai/expand"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kp: kp, context: context || "" })
      }).then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || "生成失败"); return j; }); });
    }
    return callDirect([
      { role: "system", content: EXPAND_SYSTEM },
      { role: "user", content: "知识点：" + kp + "\n" + (context ? "相关题目：" + context : "") + "\n输出 JSON。" }
    ], 2600).then(function (txt) { return { ok: true, data: extractJSON(txt) }; });
  }

  function enrich(items) {
    var clean = (items || []).slice(0, 80);
    if (state.mode === "server") {
      return fetch(apiURL("/api/ai/enrich"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: clean })
      }).then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || "补解析失败"); return j; }); });
    }
    var sys = "你是教师招聘考试教研员。给题目补知识点/解析/口诀，只输出 JSON：{\"items\":[{\"no\":1,\"kp\":\"教材知识点原词\",\"analysis\":\"80字内\",\"tip\":\"一句话\"}]}。kp 不要写章节名。";
    return callDirect([
      { role: "system", content: sys },
      { role: "user", content: "题目列表：\n" + JSON.stringify({ items: clean }) + "\n只输出 JSON。" }
    ], 12000).then(function (txt) { return { ok: true, data: extractJSON(txt) }; });
  }

  function chat(messages, maxTokens) {
    if (state.mode === "server") {
      return fetch(apiURL("/api/ai/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: messages, maxTokens: maxTokens || 1200 })
      }).then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok || !j.ok) throw new Error(j.error || "助教暂时没有回应");
          return j.content;
        });
      });
    }
    return callDirectChat(messages, maxTokens);
  }

  /* 连接测试：真的发一次最小请求，把服务商的原始报错带回来 */
  function test() {
    if (state.mode === "server") {
      return fetch(apiURL("/api/ai/test"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
          return { ok: true, mode: "server", model: state.serverModel || "", text: j.text || "OK" };
        });
      });
    }
    return callDirectChat([{ role: "user", content: "这是一次连接测试，请只回复：OK" }], 16)
      .then(function (t) { return { ok: true, mode: "local", text: String(t).slice(0, 40) }; });
  }

  window.JYAI = {
    health: health,
    snapshot: snapshot,
    saveConfig: saveConfig,
    grade: grade,
    expand: expand,
    enrich: enrich,
    chat: chat,
    test: test,
    base: apiBase,
    get mode() { return state.mode; }
  };
})();
