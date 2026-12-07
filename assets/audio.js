/* ============================================================
   章节带背音频 · assets/audio.js
   数据：audio/manifest.json + data/selftest.js（文稿）
   能力：播放/暂停、进度、倍速、两种模式、多声线、音量、背景音乐、定时关闭
   ============================================================ */
(function () {
  "use strict";
  var S = {
    ready: false,
    manifest: null,
    subject: "edu",
    deckId: null,
    mode: "explain",
    voice: "xiaoxiao",
    rate: 1,
    volume: 0.9,
    bgm: false,
    bgmGain: 0.16,
    sleepMin: 0,
    sleepAt: 0,
    playing: false,
    curTime: 0,
    dur: 0,
    loadedKey: ""
  };

  var LS = "jyx_audio_v1";
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(LS) || "{}") || {}; } catch (e) { }
  if (saved.voice) S.voice = saved.voice;
  if (typeof saved.rate === "number") S.rate = saved.rate;
  if (typeof saved.volume === "number") S.volume = saved.volume;
  if (typeof saved.bgm === "boolean") S.bgm = saved.bgm;
  if (typeof saved.bgmGain === "number") S.bgmGain = saved.bgmGain;
  if (saved.subject) S.subject = saved.subject;
  function persist() {
    try {
      localStorage.setItem(LS, JSON.stringify({
        voice: S.voice, rate: S.rate, volume: S.volume, bgm: S.bgm, bgmGain: S.bgmGain, subject: S.subject
      }));
    } catch (e) { }
  }

  var audio = null, ac = null, bgm = null, bgmGainNode = null, bgmTimer = null;
  var sleepTimer = null;

  function esc(s) { return window.JY.esc(s); }
  function toast(m) { window.JY.toast(m); }
  function fmt(t) {
    if (!isFinite(t) || t < 0) t = 0;
    var m = Math.floor(t / 60), s = Math.round(t % 60);
    if (s === 60) { s = 0; m++; }
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  /* ---------------- 数据 ---------------- */
  function loadManifest() {
    if (S.ready) return Promise.resolve(S.manifest);
    return fetch("audio/manifest.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("没有音频清单"); return r.json(); })
      .then(function (m) { S.manifest = m; S.ready = true; return m; })
      .catch(function () { S.manifest = { voices: [], decks: [] }; S.ready = true; return S.manifest; });
  }
  function decksOf(subject) {
    return ((S.manifest && S.manifest.decks) || []).filter(function (d) {
      return d.subject === subject && d.filesByVoice && Object.keys(d.filesByVoice).length;
    });
  }
  function deckById(id) {
    return ((S.manifest && S.manifest.decks) || []).filter(function (d) { return d.id === id; })[0];
  }
  function selftestDeck(id) {
    var D = window.JY_SELFTEST || { subjects: [] };
    for (var i = 0; i < D.subjects.length; i++) {
      var d = (D.subjects[i].decks || []).filter(function (x) { return x.id === id; })[0];
      if (d) return d;
    }
    return null;
  }
  function voices() {
    return (S.manifest && S.manifest.voices) || [];
  }
  function voiceMeta(id) {
    return voices().filter(function (v) { return v.id === id; })[0] || { id: id, name: id, tag: "" };
  }
  function filesFor(deck, voice) {
    if (!deck) return null;
    if (deck.filesByVoice && deck.filesByVoice[voice]) return deck.filesByVoice[voice];
    /* 兼容旧清单：只有一组扁平文件，默认属于晓晓 */
    if (voice === "xiaoxiao" && deck.files) return deck.files;
    return null;
  }
  function hasMode(deck, voice, mode) {
    var f = filesFor(deck, voice);
    return !!(f && f[mode]);
  }
  function firstVoiceFor(deck) {
    if (!deck) return S.voice;
    if (hasMode(deck, S.voice, S.mode)) return S.voice;
    var vs = Object.keys(deck.filesByVoice || {});
    for (var i = 0; i < vs.length; i++) if (hasMode(deck, vs[i], S.mode)) return vs[i];
    return vs[0] || "xiaoxiao";
  }
  function srcFor(deck, mode, voice) {
    var f = filesFor(deck, voice);
    return f && f[mode] ? "audio/" + f[mode] : "";
  }

  /* ---------------- 背景音乐（Web Audio 实时合成，无版权问题） ---------------- */
  var CHORDS = [
    [261.63, 329.63, 392.00, 493.88], /* Cmaj7 */
    [220.00, 261.63, 329.63, 392.00], /* Am7 */
    [174.61, 220.00, 261.63, 329.63], /* Fmaj7 */
    [196.00, 246.94, 293.66, 329.63]  /* G6 */
  ];
  var ARP = [0, 2, 1, 3, 2, 1, 0, 2];

  function makeReverb(ctx) {
    var len = Math.floor(ctx.sampleRate * 1.8);
    var buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    var conv = ctx.createConvolver();
    conv.buffer = buf;
    return conv;
  }

  function startBgm() {
    if (!window.AudioContext && !window.webkitAudioContext) return false;
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      bgmGainNode = ac.createGain();
      bgmGainNode.gain.value = S.bgmGain;
      var rev = makeReverb(ac);
      var wet = ac.createGain(); wet.gain.value = 0.35;
      bgmGainNode.connect(ac.destination);
      rev.connect(wet); wet.connect(bgmGainNode);
      bgm = { rev: rev };
    }
    if (ac.state === "suspended") ac.resume();
    if (bgmTimer) return true;

    var step = 0;
    function pluck(freq, at, gain) {
      var o = ac.createOscillator();
      var g = ac.createGain();
      var f = ac.createBiquadFilter();
      o.type = "triangle";
      o.frequency.value = freq;
      f.type = "lowpass"; f.frequency.value = 1800;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(gain, at + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 2.4);
      o.connect(f); f.connect(g);
      g.connect(bgmGainNode); g.connect(bgm.rev);
      o.start(at); o.stop(at + 2.6);
    }
    function tick() {
      if (!ac || !bgmTimer) return;
      var t = ac.currentTime + 0.08;
      var chord = CHORDS[Math.floor(step / 8) % CHORDS.length];
      var note = chord[ARP[step % ARP.length]];
      pluck(note, t, 0.055);
      if (step % 8 === 0) pluck(chord[0] / 2, t, 0.04);
      step++;
    }
    tick();
    bgmTimer = setInterval(tick, 620);
    return true;
  }
  function stopBgm() {
    if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
  }

  /* ---------------- 定时关闭 ---------------- */
  function startSleep(min) {
    stopSleep();
    S.sleepMin = min;
    if (!min) { paintBody(); return; }
    S.sleepAt = Date.now() + min * 60000;
    sleepTimer = setInterval(function () {
      if (Date.now() >= S.sleepAt) {
        stopSleep();
        if (audio && !audio.paused) { audio.pause(); S.playing = false; }
        S.sleepMin = 0; S.sleepAt = 0;
        toast("定时关闭：已暂停");
        paintBody();
      } else {
        var el = document.getElementById("auSleepLeft");
        if (el) el.textContent = "还剩 " + fmt((S.sleepAt - Date.now()) / 1000);
      }
    }, 1000);
    paintBody();
  }
  function stopSleep() {
    if (sleepTimer) { clearInterval(sleepTimer); sleepTimer = null; }
    S.sleepAt = 0;
  }

  /* ---------------- 播放器 ---------------- */
  function ensureAudio() {
    if (!audio) {
      audio = new Audio();
      audio.preload = "metadata";
      audio.addEventListener("timeupdate", function () { S.curTime = audio.currentTime; paintProgress(); });
      audio.addEventListener("loadedmetadata", function () { S.dur = audio.duration; paintProgress(); paintMedia(); });
      audio.addEventListener("play", function () { S.playing = true; paintPlay(); });
      audio.addEventListener("pause", function () { S.playing = false; stopBgm(); paintPlay(); });
      audio.addEventListener("ended", function () { S.playing = false; stopBgmIfIdle(); paintBody(); });
      audio.addEventListener("error", function () {
        S.playing = false;
        toast("这条音轨加载失败，换一条声线或模式试试");
        paintBody();
      });
    }
    return audio;
  }

  function paintPlay() {
    var b = document.querySelector(".au-play");
    if (b) b.textContent = S.playing ? "❚❚" : "▶";
  }
  function paintMedia() {
    if (!("mediaSession" in navigator) || !S.deckId) return;
    var d = deckById(S.deckId);
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: (d ? d.title : "带背音频") + " · " + (S.mode === "explain" ? "讲解版" : "问句版"),
        artist: d ? d.chapterTitle : "错题诊所",
        album: "章节带背"
      });
      navigator.mediaSession.setActionHandler("play", function () { toggle(); });
      navigator.mediaSession.setActionHandler("pause", function () { toggle(); });
    } catch (e) { }
  }
  function stopBgmIfIdle() {
    if (S.bgm && S.playing) return;
    stopBgm();
  }

  function load(autoplay) {
    var deck = deckById(S.deckId);
    var src = srcFor(deck, S.mode, S.voice);
    if (!src) {
      var vv = firstVoiceFor(deck);
      if (vv !== S.voice) { S.voice = vv; src = srcFor(deck, S.mode, S.voice); }
    }
    if (!src) return;
    var a = ensureAudio();
    if (S.loadedKey !== src) {
      a.src = src;
      S.loadedKey = src;
      S.curTime = 0; S.dur = 0;
    }
    a.playbackRate = S.rate;
    a.volume = S.volume;
    if (autoplay) {
      if (S.bgm) startBgm();
      var p = a.play();
      if (p && p.catch) p.catch(function () { S.playing = false; paintBody(); });
      S.playing = true;
    }
    paintMedia();
  }

  function toggle() {
    if (!S.deckId) { toast("先选一组带背音频"); return; }
    var a = ensureAudio();
    var src = srcFor(deckById(S.deckId), S.mode, S.voice);
    if (!src) { toast("这条音轨还没生成"); return; }
    if (!S.loadedKey || S.loadedKey !== src) load(false);
    if (a.paused) {
      if (S.bgm) startBgm();
      a.play().catch(function () { });
      S.playing = true;
    } else {
      a.pause();
      S.playing = false;
      stopBgm();
    }
    paintPlay();
  }

  function seek(t) {
    var a = ensureAudio();
    if (!a.duration) return;
    a.currentTime = Math.max(0, Math.min(a.duration - 0.2, t));
    S.curTime = a.currentTime;
    paintProgress();
  }

  function chooseDeck(id, autoplay) {
    S.deckId = id;
    var d = deckById(id);
    if (!d) return;
    if (!hasMode(d, S.voice, S.mode)) {
      S.mode = hasMode(d, S.voice, "explain") ? "explain" : (hasMode(d, S.voice, "qa") ? "qa" : S.mode);
    }
    S.voice = firstVoiceFor(d);
    S.loadedKey = ""; S.curTime = 0; S.dur = 0; S.playing = false;
    if (audio) audio.pause();
    load(autoplay);
    paintBody();
  }

  /* ---------------- 渲染 ---------------- */
  function render() {
    return '<div id="auRoot" class="au-wrap">' + body() + '</div>';
  }

  function body() {
    if (!S.ready) return '<div class="card"><p class="muted">正在加载音频清单…</p></div>';
    var decks = decksOf(S.subject);
    var subj = (window.JY_SELFTEST && window.JY_SELFTEST.subjects) || [];
    var cur = S.deckId ? deckById(S.deckId) : null;
    if (cur && cur.subject !== S.subject) { S.deckId = null; cur = null; }

    var head = '<div class="page-head"><div><h1>带背音频</h1><p>讲解版一遍听懂，问句版一遍自查。声线、音量、背景音乐、定时关闭都随你调。</p></div></div>' +
      '<div class="au-tabs">' + subj.map(function (s) {
        var n = decksOf(s.id).length;
        return '<button class="au-tab ' + (S.subject === s.id ? "on" : "") + '" data-act="subject" data-id="' + s.id + '">' +
          esc(s.name) + '<em>' + (n ? n + " 组" : "暂无") + '</em></button>';
      }).join("") + '</div>';

    if (!decks.length) {
      return head + '<div class="card au-empty"><b>这个科目的音频还在生成中</b><p class="muted">带背音频按组生成，做完一组就多一组。回来看时刷新即可。</p></div>';
    }

    function deckCard(d) {
      var vcount = Object.keys(d.filesByVoice || {}).length;
      var modes = [];
      Object.keys(d.filesByVoice || {}).forEach(function (v) {
        Object.keys(d.filesByVoice[v]).forEach(function (m) { if (modes.indexOf(m) < 0) modes.push(m); });
      });
      return '<button class="au-deck ' + (S.deckId === d.id ? "on" : "") + '" data-act="deck" data-id="' + d.id + '">' +
        '<b>' + esc(d.title) + '</b>' +
        '<span>' + esc(d.chapterTitle) + '</span>' +
        '<div class="au-deck-tags">' + (modes.indexOf("explain") >= 0 ? '<i>讲解</i>' : '') + (modes.indexOf("qa") >= 0 ? '<i>问答</i>' : '') +
        (vcount ? '<i class="au-vtag">' + vcount + ' 声线</i>' : '') +
        '<em>' + d.items + ' 条</em></div></button>';
    }
    var groups = [];
    decks.forEach(function (d) {
      var g = groups.filter(function (x) { return x.title === d.chapterTitle; })[0];
      if (!g) { g = { title: d.chapterTitle, decks: [] }; groups.push(g); }
      g.decks.push(d);
    });
    var list = groups.map(function (g) {
      return '<section class="au-chapter"><h3>' + esc(g.title) + '<em>' + g.decks.length + ' 组</em></h3>' +
        '<div class="au-decks">' + g.decks.map(deckCard).join("") + '</div></section>';
    }).join("");

    var player = cur ? playerHtml(cur) : '<div class="card au-empty"><b>选一组开始</b><p class="muted">上面每张卡片对应一章或一节的带背题库。选好后可以切换讲解版 / 问句版。</p></div>';

    return head + list + player + optionsHtml() + scriptHtml(cur);
  }

  function playerHtml(d) {
    var hasE = hasMode(d, S.voice, "explain"), hasQ = hasMode(d, S.voice, "qa");
    if (!hasE && hasQ) S.mode = "qa";
    if (!hasQ && hasE) S.mode = "explain";
    var v = voiceMeta(S.voice);
    return '<div class="card au-player">' +
      '<div class="au-p-head"><div><b>' + esc(d.title) + '</b><span class="muted small">' + esc(d.chapterTitle) + ' · ' + d.items + ' 条 · ' + esc(v.name) + '</span></div>' +
      '<div class="au-modes">' +
      '<button class="au-mode ' + (S.mode === "explain" ? "on" : "") + '" data-act="mode" data-id="explain"' + (hasE ? '' : ' disabled') + '>讲解版</button>' +
      '<button class="au-mode ' + (S.mode === "qa" ? "on" : "") + '" data-act="mode" data-id="qa"' + (hasQ ? '' : ' disabled') + '>问句版</button>' +
      '</div></div>' +
      '<div class="au-now">' + (S.mode === "explain" ? "一条一条讲，适合第一遍听。" : "先问后答，每问之后会停顿 4 秒，先自己回答，再听参考答案。") + '</div>' +
      '<div class="au-ctrl">' +
      '<button class="au-play" data-act="toggle" aria-label="播放/暂停">' + (S.playing ? "❚❚" : "▶") + '</button>' +
      '<div class="au-track"><div class="au-prog" id="auProg"><div class="au-bar" id="auBar" style="width:' + (S.dur ? (S.curTime / S.dur * 100) : 0) + '%"></div></div>' +
      '<div class="au-time"><span id="auCur">' + fmt(S.curTime) + '</span><span id="auDur">' + fmt(S.dur) + '</span></div></div>' +
      '</div>' +
      '<div class="au-extra">' +
      '<label class="au-rate">倍速 <select id="auRate">' + [0.75, 1, 1.25, 1.5, 1.75].map(function (r) {
        return '<option value="' + r + '"' + (Math.abs(S.rate - r) < 0.01 ? " selected" : "") + '>' + r + '×</option>';
      }).join("") + '</select></label>' +
      '<button class="au-mini" data-act="restart">从头</button>' +
      '<button class="au-mini" data-act="back10">−10 秒</button>' +
      '<button class="au-mini" data-act="fwd10">+10 秒</button>' +
      '<button class="au-mini" data-act="prev">上一组</button>' +
      '<button class="au-mini" data-act="next">下一组</button>' +
      '</div>' +
      '</div>';
  }

  function optionsHtml() {
    var vs = voices();
    if (!vs.length) vs = [{ id: "xiaoxiao", name: "晓晓", tag: "女声", decks: 0 }];
    var cur = S.deckId ? deckById(S.deckId) : null;
    var sleepLabel = S.sleepAt ? "还剩 " + fmt(Math.max(0, (S.sleepAt - Date.now()) / 1000)) : "未开启";
    return '<div class="card au-opts">' +
      '<h3>播放设置</h3>' +
      '<div class="au-opt"><label>声线</label><select id="auVoice">' + vs.map(function (v) {
        var ok = !cur || hasMode(cur, v.id, S.mode) || hasMode(cur, v.id, S.mode === "explain" ? "qa" : "explain");
        return '<option value="' + v.id + '"' + (S.voice === v.id ? " selected" : "") + (ok ? "" : " data-missing=\"1\"") + '>' +
          esc(v.name) + ' · ' + esc(v.tag || "") + (ok ? "" : "（本组未生成）") + '</option>';
      }).join("") + '</select><span class="muted small">每种声线独立音轨，切换后从当前组重新播放。</span></div>' +
      '<div class="au-opt"><label>音量</label><input id="auVol" type="range" min="0" max="1" step="0.05" value="' + S.volume + '"><span id="auVolTxt" class="small muted">' + Math.round(S.volume * 100) + '%</span><span class="muted tiny">iPhone 若滑块不生效，用手机侧边音量键</span></div>' +
      '<div class="au-opt"><label>背景音乐</label>' +
      '<button class="au-switch ' + (S.bgm ? "on" : "") + '" id="auBgm" data-act="bgm" aria-label="背景音乐开关"><i></i><span>' + (S.bgm ? "开" : "关") + '</span></button>' +
      '<input id="auBgmVol" type="range" min="0" max="0.5" step="0.01" value="' + S.bgmGain + '"' + (S.bgm ? "" : " disabled") + '>' +
      '<span class="muted small">轻钢琴氛围垫，实时合成，不依赖网络音频。</span></div>' +
      '<div class="au-opt"><label>定时关闭</label>' +
      '<select id="auSleep">' + [0, 15, 30, 45, 60].map(function (m) {
        return '<option value="' + m + '"' + (S.sleepMin === m ? " selected" : "") + '>' + (m ? m + " 分钟" : "不开启") + '</option>';
      }).join("") + '</select><span id="auSleepLeft" class="muted small">' + sleepLabel + '</span></div>' +
      '</div>';
  }

  function scriptHtml(d) {
    if (!d) return "";
    var sd = selftestDeck(d.id);
    if (!sd) return "";
    return '<details class="card au-script"><summary>看本组文稿（' + d.items + ' 条）</summary><ol>' +
      sd.items.map(function (it) {
        return '<li><b>' + it.n + '</b><span><em>' + esc(it.q) + '</em><i>' + esc(it.a) + '</i></span></li>';
      }).join("") + '</ol></details>';
  }

  function paintBody() {
    var root = document.getElementById("auRoot");
    if (!root) return;
    root.innerHTML = body();
    bind();
    paintProgress();
  }
  function paintProgress() {
    var bar = document.getElementById("auBar");
    var cur = document.getElementById("auCur");
    var dur = document.getElementById("auDur");
    if (!bar) return;
    var total = (audio && audio.duration) || S.dur || 0;
    var now = (audio && audio.currentTime) || S.curTime || 0;
    bar.style.width = (total ? Math.min(100, now / total * 100) : 0) + "%";
    if (cur) cur.textContent = fmt(now);
    if (dur) dur.textContent = fmt(total);
  }

  /* ---------------- 事件 ---------------- */
  function bind() {
    var root = document.getElementById("auRoot");
    if (!root || root.dataset.bound) return;
    root.dataset.bound = "1";

    root.addEventListener("click", function (e) {
      var el = e.target.closest("[data-act]");
      if (el) {
        var act = el.dataset.act;
        if (act === "subject") {
          S.subject = el.dataset.id; S.deckId = null; persist(); paintBody(); return;
        }
        if (act === "deck") { chooseDeck(el.dataset.id, true); return; }
        if (act === "mode") {
          S.mode = el.dataset.id; S.loadedKey = ""; S.curTime = 0; S.dur = 0;
          if (audio) audio.pause();
          S.playing = false;
          load(true); paintBody(); return;
        }
        if (act === "toggle") { toggle(); return; }
        if (act === "restart") { seek(0); if (!S.playing) toggle(); return; }
        if (act === "back10") { seek((audio ? audio.currentTime : 0) - 10); return; }
        if (act === "fwd10") { seek((audio ? audio.currentTime : 0) + 10); return; }
        if (act === "prev" || act === "next") {
          var list = decksOf(S.subject);
          var i = list.map(function (x) { return x.id; }).indexOf(S.deckId);
          var n = act === "next" ? i + 1 : i - 1;
          if (n < 0) n = list.length - 1;
          if (n >= list.length) n = 0;
          if (list[n]) chooseDeck(list[n].id, true);
          return;
        }
        if (act === "bgm") {
          S.bgm = !S.bgm; persist();
          if (S.bgm) { if (S.playing) startBgm(); } else stopBgm();
          paintBody(); return;
        }
      }
      var prog = e.target.closest("#auProg");
      if (prog && audio && audio.duration) {
        var r = prog.getBoundingClientRect();
        var p = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        seek(p * audio.duration);
      }
    });

    root.addEventListener("change", function (e) {
      var t = e.target;
      if (t.id === "auRate") { S.rate = parseFloat(t.value); if (audio) audio.playbackRate = S.rate; persist(); }
      if (t.id === "auVoice") {
        var old = S.voice;
        S.voice = t.value; persist();
        var d = deckById(S.deckId);
        if (d && !hasMode(d, S.voice, S.mode)) {
          if (hasMode(d, S.voice, S.mode === "explain" ? "qa" : "explain")) {
            S.mode = S.mode === "explain" ? "qa" : "explain";
          } else {
            toast("这一组还没有「" + voiceMeta(S.voice).name + "」的音轨，先换一组或换回原声线");
            S.voice = old;
            t.value = old;
            return;
          }
        }
        toast("声线已切换：" + voiceMeta(S.voice).name);
        S.loadedKey = ""; S.curTime = 0; S.dur = 0;
        if (audio) audio.pause();
        S.playing = false;
        load(true); paintBody();
      }
      if (t.id === "auVol") {
        S.volume = parseFloat(t.value); if (audio) audio.volume = S.volume; persist();
        var vt = document.getElementById("auVolTxt"); if (vt) vt.textContent = Math.round(S.volume * 100) + "%";
      }
      if (t.id === "auBgmVol") {
        S.bgmGain = parseFloat(t.value);
        if (bgmGainNode) bgmGainNode.gain.value = S.bgmGain;
        persist();
      }
      if (t.id === "auSleep") {
        var m = parseInt(t.value, 10) || 0;
        startSleep(m);
        toast(m ? "已设置 " + m + " 分钟后自动暂停" : "定时关闭已取消");
      }
    });
    root.addEventListener("input", function (e) {
      var t = e.target;
      if (t.id === "auVol") {
        S.volume = parseFloat(t.value); if (audio) audio.volume = S.volume;
        var vt = document.getElementById("auVolTxt"); if (vt) vt.textContent = Math.round(S.volume * 100) + "%";
        persist();
      }
      if (t.id === "auBgmVol") {
        S.bgmGain = parseFloat(t.value);
        if (bgmGainNode) bgmGainNode.gain.value = S.bgmGain;
        persist();
      }
    });
  }

  function mount() {
    loadManifest().then(function () {
      if (!S.deckId) {
        var m = /deck=([\w-]+)/.exec(location.hash);
        if (m) S.deckId = m[1];
      }
      paintBody();
    });
  }

  window.JYAudio = { render: render, mount: mount, state: S };

  // 首屏就是音频页时，app.js 可能先于本文件渲染
  try {
    if (location.hash.indexOf("#/audio") === 0 && window.JY) window.JY.reload();
  } catch (e) { }
})();
