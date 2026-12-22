// 叙事工坊 · 配置控制台 — Codex++ 风格
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const PROVIDER_META = {
  openai:      { brand: "#10a37f", initials: "OA", note: "GPT / o1 / DALL-E / TTS" },
  anthropic:   { brand: "#d97757", initials: "AN", note: "Claude 3.5 / Sonnet / Opus" },
  deepseek:    { brand: "#4d6bfe", initials: "DS", note: "DeepSeek-V3 / R1" },
  qwen:        { brand: "#ff6a00", initials: "QW", note: "阿里云百炼 Qwen" },
  glm:         { brand: "#3563e9", initials: "GL", note: "智谱 GLM-4" },
  kimi:        { brand: "#1a1a1a", initials: "KM", note: "月之暗面 Moonshot" },
  doubao:      { brand: "#1c64f2", initials: "DB", note: "字节豆包 / 火山方舟" },
  siliconflow: { brand: "#7c3aed", initials: "SF", note: "硅基流动 · 多模型聚合" },
  minimax:     { brand: "#e11d48", initials: "AB", note: "MiniMax · MiniMax / abab 系列" },
  custom:      { brand: "#5e686e", initials: "??", note: "自定义 endpoint" }
};
const STATE = {
  step: 1,
  cfg: null,
  providers: [],
  selectedProvider: null,
  params: { temperature: 0.8, maxTokens: 4096, topP: 1, frequencyPenalty: 0, presencePenalty: 0, timeoutMs: 120 },
  health: { ok: false, model: null }
};


// 多模态能力矩阵: 从 provider + model 推断当前选中的模型支持哪些生成能力
// v=视觉理解, i=图像生成, t=文本, a=音频, r=推理, f=快速
function inferModalityCaps(providerId, modelName) {
  const caps = new Set(['t']); // 默认支持文本
  const n = (modelName || '').toLowerCase();
  const p = (providerId || '').toLowerCase();
  // 视觉理解
  if (/vl|4v|qvq|vision|sonnet|opus|gpt-4o|gpt-4-turbo|gemini|grok-v|qwen.*vl|llava|minimax-vl|abab6\.5v/.test(n)) caps.add('v');
  // 图像生成
  if (/dall-e|sora|midjourney|imagen|qwen-image|wan|image|flux|sdxl|kolors|hidream|minimax-image/.test(n) || /siliconflow|openai/.test(p)) caps.add('i');
  // 音频生成
  if (/tts|speech|cosyvoice|sambert|minimax-speech|abab6/.test(n)) caps.add('a');
  // 视频生成
  if (/sora|veo|hunyuan|wanx|kling|minimax-video/.test(n)) caps.add('vid');
  // 推理
  if (/o1|o3|reasoning|r1|qvq|max|opus|pro/.test(n)) caps.add('r');
  // 快速
  if (/mini|nano|tiny|fast|flash|turbo|lite|haiku|abab5\.5|air/.test(n)) caps.add('f');
  return caps;
}

// 检测当前 provider 的多模态协议支持 (用于显示哪些 media 端点有效)
function inferProviderModalities(providerId) {
  const map = {
    openai: { v: true, i: true, t: true, a: true, vid: false, image: true, video: false, audio: true },
    anthropic: { v: true, i: false, t: true, a: false, vid: false, image: false, video: false, audio: false },
    deepseek: { v: false, i: false, t: true, a: false, vid: false, image: false, video: false, audio: false },
    qwen: { v: true, i: true, t: true, a: true, vid: true, image: true, video: true, audio: true },
    glm: { v: true, i: true, t: true, a: false, vid: false, image: true, video: false, audio: false },
    kimi: { v: true, i: false, t: true, a: false, vid: false, image: false, video: false, audio: false },
    doubao: { v: true, i: true, t: true, a: false, vid: true, image: true, video: true, audio: false },
    siliconflow: { v: true, i: true, t: true, a: false, vid: true, image: true, video: true, audio: false },
    minimax: { v: true, i: true, t: true, a: true, vid: false, image: true, video: false, audio: true },
    custom: { v: false, i: false, t: true, a: false, vid: false, image: false, video: false, audio: false }
  };
  return map[providerId] || map.custom;
}

function inferCaps(name) {
  const caps = new Set();
  const n = (name || "").toLowerCase();
  if (/vl|vision|4v|qvq|gpt-4o|gpt-4-turbo|sonnet|opus|haiku|gemini|grok-v|qwen.*vl|llava|minimax-vl|abab6\.5v/.test(n)) caps.add("v");
  if (/mini|nano|tiny|fast|flash|turbo|lite|haiku|abab5\.5|air/.test(n)) caps.add("f");
  if (/o1|o3|reasoning|r1|qvq|max|opus|pro/.test(n)) caps.add("r");
  if (/(gpt-4|claude|sonnet|opus|haiku|qwen-max|qwen-plus|glm-4|deepseek|mistral|llama|gemini|abab6\.5)/.test(n)) caps.add("t");
  if (/(gpt|gpt-4|claude|qwen|glm|deepseek|abab6\.5|mistral|llama|gemini)/.test(n)) caps.add("fn");
  return caps;
}
function capLabel(c) { return { v: "视觉", t: "对话", f: "快速", r: "推理", fn: "工具" }[c] || c; }
function toast(msg, type = "info", title = "", timeout = 3800) {
  const stack = $("#toastStack");
  const el = document.createElement("div");
  el.className = "toast " + type;
  const ico = { ok: "✓", warn: "!", err: "✗", info: "i" }[type] || "i";
  el.innerHTML = "<div class=\"toast-ico\">" + ico + "</div><div class=\"toast-body\">" + (title ? "<b>" + escapeHtml(title) + "</b>" : "") + "<small>" + escapeHtml(msg) + "</small></div>";
  stack.appendChild(el);
  setTimeout(function () { el.style.opacity = "0"; el.style.transform = "translateX(20px)"; el.style.transition = "all .25s"; setTimeout(function () { el.remove(); }, 260); }, timeout);
}
function escapeHtml(s) {
  const APOS = String.fromCharCode(39);
  return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }).replace(new RegExp(APOS, "g"), "&#" + "39;");
}
function maskKey(k) { if (!k) return "<未填写>"; return "已保存 ·· " + k.slice(-4); }
async function checkHealth() {
  const pill = $("#healthPill");
  const txt = $("#healthText");
  try {
    const r = await fetch("/api/health");
    const j = await r.json();
    STATE.health = j;
    pill.classList.remove("ok", "warn", "err");
    if (j.configured) {
      pill.classList.add("ok");
      txt.textContent = "已连接 · " + (j.provider || "") + " " + (j.model || "");
    } else {
      pill.classList.add("warn");
      txt.textContent = "演示模式 · 未配置 Key";
    }
  } catch (e) {
    pill.classList.remove("ok", "warn");
    pill.classList.add("err");
    txt.textContent = "服务离线";
  }
}
async function loadConfig() {
  const r = await fetch("/api/config");
  STATE.cfg = await r.json();
  STATE.providers = STATE.cfg._providers || [];
  loadParamsIntoUI(STATE.cfg);
  const saved = STATE.cfg.provider || STATE.cfg._effectiveProvider;
  if (saved && STATE.providers.find(function (p) { return p.id === saved; })) STATE.selectedProvider = saved;
  else if (STATE.providers.length) STATE.selectedProvider = STATE.providers[0].id;
}
function renderProviders() {
  const grid = $("#providerGrid");
  grid.innerHTML = STATE.providers.map(function (p) {
    const meta = PROVIDER_META[p.id] || { brand: "#5e686e", initials: p.id.slice(0,2).toUpperCase(), note: "" };
    const isSel = p.id === STATE.selectedProvider;
    const isSaved = STATE.cfg.provider === p.id && STATE.cfg._hasKey;
    const statusCls = isSaved ? "ok" : (isSel ? "warn" : "");
    const statusTxt = isSaved ? "✓ 已配置" : (isSel ? "当前" : "");
    return "<div class=\"provider-card" + (isSel ? " selected" : "") + (p.id === "custom" ? " custom" : "") + "\" data-id=\"" + escapeHtml(p.id) + "\" style=\"--brand:" + meta.brand + "\">" +
      "<div class=\"pc-head\"><div class=\"pc-name\"><span class=\"pc-mark\">" + meta.initials + "</span>" + escapeHtml(p.label) + "</div>" +
      "<div class=\"pc-status " + statusCls + "\">" + statusTxt + "</div></div>" +
      "<div class=\"pc-model\">" + escapeHtml(p.model) + "</div>" +
      "<div class=\"pc-key\">" + escapeHtml(p.baseUrl) + "</div>" +
      "<div class=\"pc-key\" style=\"margin-top:4px\">" + (meta.note ? "<b>" + escapeHtml(meta.note) + "</b>" : "") + "</div>" +
      "</div>";
  }).join("");
  grid.querySelectorAll(".provider-card").forEach(function (c) {
    c.addEventListener("click", function () {
      STATE.selectedProvider = c.dataset.id;
      renderProviders();
      const p = STATE.providers.find(function (x) { return x.id === STATE.selectedProvider; });
      if (p) {
        $("#cfg-baseUrl").value = p.baseUrl;
        $("#cfg-model").value = p.model;
        $("#keyHint").innerHTML = "<b>" + escapeHtml(p.hint || "") + "</b>";
      }
      gotoStep(2);
    });
  });



}

function renderConfigCard() {
  if (!STATE.cfg || !STATE.cfg._hasKey) return;
  const cfg = STATE.cfg;
  const prov = STATE.providers.find(function (p) { return p.id === cfg.provider; });
  const provName = prov ? prov.label : (cfg._provider || "自定义");
  const caps = inferModalityCaps(cfg.provider, cfg.openaiModel);
  const provMods = inferProviderModalities(cfg.provider);
  const grid = $("#ccGrid");
  if (grid) {
    grid.innerHTML = [
      '<div class="cc-row"><div class="cc-label">供应商</div><div class="cc-val">' + escapeHtml(provName) + '</div></div>',
      '<div class="cc-row"><div class="cc-label">BASE_URL</div><div class="cc-val">' + escapeHtml((cfg.openaiBaseUrl || "").replace(/^https?:\/+/, "")) + '</div></div>',
      '<div class="cc-row"><div class="cc-label">模型</div><div class="cc-val">' + escapeHtml(cfg.openaiModel || "—") + '</div></div>',
      '<div class="cc-row cc-key"><div class="cc-label">API Key</div><div class="cc-val">已保存 ·· ' + (cfg._apiKeyTail || "????") + '</div></div>',
      '<div class="cc-row"><div class="cc-label">温度 / maxTokens</div><div class="cc-val">' + (cfg.temperature || 0.8) + ' / ' + (cfg.maxTokens || 4096) + '</div></div>',
      '<div class="cc-row"><div class="cc-label">写入文件</div><div class="cc-val">.runtime-config.json</div></div>',
      cfg.imageApiUrl ? '<div class="cc-row"><div class="cc-label">🖼 图像端点</div><div class="cc-val">' + escapeHtml(cfg.imageApiUrl.replace(/^https?:\/+/, "")) + (cfg.imageModel ? ' · ' + escapeHtml(cfg.imageModel) : '') + '</div></div>' : '',
      cfg.audioApiUrl || provMods.audio ? '<div class="cc-row"><div class="cc-label">🎙 音频端点</div><div class="cc-val">' + escapeHtml((cfg.audioApiUrl || cfg.openaiBaseUrl || "").replace(/^https?:\/+/, "")) + (cfg.audioModel ? ' · ' + escapeHtml(cfg.audioModel) : '') + '</div></div>' : '',
      cfg.videoApiUrl ? '<div class="cc-row"><div class="cc-label">🎬 视频端点</div><div class="cc-val">' + escapeHtml(cfg.videoApiUrl.replace(/^https?:\/+/, "")) + '</div></div>' : ''
    ].join('');
  }
  const capsHost = $("#ccCaps");
  if (capsHost) {
    const capLabels = {
      t: { label: '文本对话', cls: 't0', avail: true },
      v: { label: '视觉理解', cls: 'v0', avail: caps.has('v') },
      i: { label: '图像生成', cls: 'i0', avail: caps.has('i') || provMods.image },
      a0: { label: '音频/配音', cls: 'a0', avail: caps.has('a') || provMods.audio },
      r: { label: '推理增强', cls: 'r0', avail: caps.has('r') },
      f: { label: '快速响应', cls: '', avail: caps.has('f') },
      vid: { label: '视频生成', cls: 'i0', avail: caps.has('vid') || provMods.video }
    };
    const order = ['t', 'v', 'i', 'a0', 'vid', 'r', 'f'];
    capsHost.innerHTML = order.map(function (k) {
      const c = capLabels[k];
      return '<span class="cc-cap ' + c.cls + '" style="' + (c.avail ? '' : 'opacity:.4') + '">' + (c.avail ? '✓ ' : '○ ') + c.label + '</span>';
    }).join('');
  }
  const sub = $("#ccSub");
  if (sub) sub.textContent = "已连接 " + provName + " · " + (cfg.openaiModel || "") + " · " + (cfg._apiKeyTail ? "Key 已保存 (尾号 " + cfg._apiKeyTail + ")" : "");
}

function enterConfigCardMode() {
  renderConfigCard();
  document.body.classList.add("config-card-mode");
  const btn = $("#nsEnterBtn");
  if (btn) btn.style.display = "flex";
  if (typeof refreshNavSummary === "function") refreshNavSummary();
  const card = $("#configCard");
  if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
}

function exitConfigCardMode() {
  document.body.classList.remove("config-card-mode");
  const btn = $("#nsEnterBtn");
  if (btn) btn.style.display = "none";
}
function syncFields() {
  const p = STATE.providers.find(function (x) { return x.id === STATE.selectedProvider; });
  if (!p) return;
  if (!$("#cfg-baseUrl").value) $("#cfg-baseUrl").value = p.baseUrl;
  if (!$("#cfg-model").value) $("#cfg-model").value = p.model;
  $("#keyHint").innerHTML = "<b>" + escapeHtml(p.hint || "") + "</b>";
  const saved = STATE.cfg || {};
  if (saved.provider === p.id && saved._hasKey) {
    $("#cfg-apiKey").placeholder = maskKey(saved._apiKeyTail || saved.apiKeyTail || "");
  } else {
    $("#cfg-apiKey").placeholder = "sk-...";
  }
  if (saved.imageApiUrl) $("#cfg-imageApiUrl").value = saved.imageApiUrl;
  if (saved.imageModel) $("#cfg-imageModel").value = saved.imageModel;
  if (saved.videoApiUrl) $("#cfg-videoApiUrl").value = saved.videoApiUrl;
  if (saved.audioApiUrl) $("#cfg-audioApiUrl").value = saved.audioApiUrl;
  if (saved.audioModel) $("#cfg-audioModel").value = saved.audioModel;
  loadParamsIntoUI(saved);
}
function loadParamsIntoUI(saved) {
  const def = { temperature: 0.8, maxTokens: 4096, topP: 1.0, frequencyPenalty: 0, presencePenalty: 0, timeoutMs: 120 };
  const p = {
    temperature: Number(saved.temperature) || def.temperature,
    maxTokens: Number(saved.maxTokens) || def.maxTokens,
    topP: Number(saved.topP) || def.topP,
    frequencyPenalty: Number(saved.frequencyPenalty) || def.frequencyPenalty,
    presencePenalty: Number(saved.presencePenalty) || def.presencePenalty,
    timeoutMs: Number(saved.timeoutMs) || def.timeoutMs
  };
  STATE.params = p;
  function bind(id, key) {
    const el = document.getElementById(id);
    const valEl = document.getElementById("val-" + id.replace("cfg-", ""));
    if (!el) return;
    el.value = p[key];
    if (valEl) valEl.textContent = String(el.value);
    el.addEventListener("input", function () { STATE.params[key] = Number(el.value); if (valEl) valEl.textContent = String(el.value); });
  }
  bind("cfg-temperature", "temperature");
  bind("cfg-maxTokens", "maxTokens");
  bind("cfg-topP", "topP");
  bind("cfg-frequencyPenalty", "frequencyPenalty");
  bind("cfg-presencePenalty", "presencePenalty");
  bind("cfg-timeoutMs", "timeoutMs");
  const reset = document.getElementById("resetParams");
  if (reset) reset.addEventListener("click", function () {
    ["temperature","maxTokens","topP","frequencyPenalty","presencePenalty","timeoutMs"].forEach(function (k) {
      const el = document.getElementById("cfg-" + k);
      const valEl = document.getElementById("val-" + k);
      if (el) el.value = def[k];
      if (valEl) valEl.textContent = String(def[k]);
      STATE.params[k] = def[k];
    });
    toast("参数已恢复默认", "info");
  });
}
function gotoStep(n) {
  STATE.step = n;
  const ids = ["sec-provider","sec-config","sec-model","sec-media","sec-save"];
  const sec = document.getElementById(ids[n - 1] || "sec-provider");
  if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
  if (n === 2) syncFields();
  if (n === 3) renderModelList();
  if (n === 4) updateDoctorPanel();
}
function refreshNavSummary() {
  const cfg = STATE.cfg || {};
  const provId = cfg.provider || cfg._provider || STATE.selectedProvider;
  const meta = provId ? STATE.providers.find(function (x) { return x.id === provId; }) : null;
  const nsP = $("#nsProvider");
  const nsM = $("#nsModel");
  if (nsP) {
    if (meta) {
      nsP.textContent = meta.label;
      nsP.style.color = "var(--ok)";
    } else if (cfg._hasKey) {
      nsP.textContent = (cfg._provider || "已配置") + " · 自定义";
      nsP.style.color = "var(--ok)";
    } else {
      nsP.textContent = "未配置 Key（演示模式）";
      nsP.style.color = "var(--text-3)";
    }
  }
  if (nsM) {
    const m = cfg.openaiModel || (meta && meta.model) || "—";
    nsM.textContent = cfg._hasKey ? m : "—";
    nsM.style.color = cfg._hasKey ? "var(--text-2)" : "var(--text-4)";
  }
  const pill = $("#healthPill");
  const txt = $("#healthText");
  if (pill && txt) {
    pill.classList.remove("ok", "warn", "err");
    if (cfg._hasKey) {
      pill.classList.add("ok");
      const meta2 = cfg.provider ? STATE.providers.find(function (x) { return x.id === cfg.provider; }) : null;
      txt.textContent = "已连接 · " + ((meta2 && meta2.label) || cfg._provider || "") + " " + (cfg.openaiModel || "");
    } else {
      pill.classList.add("warn");
      txt.textContent = "演示模式 · 未配置 Key";
    }
  }
}
function updateDoctorPanel() {
  const p = STATE.providers.find(function (x) { return x.id === STATE.selectedProvider; });
  if (!p) return;
  $("#docProvName").textContent = p.label;
  $("#docProvMeta").textContent = p.baseUrl + " · " + p.model;
  $("#nsProvider").textContent = p.label;
  $("#nsModel").textContent = p.model;
}
const themeToggle = document.getElementById("themeToggle");
themeToggle.addEventListener("click", function () {
  const cur = document.documentElement.getAttribute("data-theme");
  const next = cur === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try { localStorage.setItem("ns-theme", next); } catch (e) {}
});
try { const t = localStorage.getItem("ns-theme"); if (t) document.documentElement.setAttribute("data-theme", t); } catch (e) {}
$$(".nav-item").forEach(function (it) {
    it.addEventListener("click", function (e) {
      e.preventDefault();
      const id = it.dataset.anchor || (it.getAttribute("href") || "").replace("#", "");
      const sec = document.getElementById(id);
      if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
      $$(".nav-item").forEach(function (n) { n.classList.remove("active"); });
      it.classList.add("active");
    });
  });
  try {
    const obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          const id = e.target.id;
          $$(".nav-item").forEach(function (n) { n.classList.toggle("active", n.dataset.anchor === id); });
        }
      });
    }, { rootMargin: "-30% 0px -60% 0px" });
    ["sec-provider","sec-config","sec-model","sec-media","sec-save"].forEach(function (id) {
      const s = document.getElementById(id);
      if (s) obs.observe(s);
    });
  } catch (e) {}
safeOn("togglePwd", "click", function () {
  const i = $("#cfg-apiKey");
  const btn = $("#togglePwd");
  if (!i || !btn) return;
  if (i.type === "password") { i.type = "text"; btn.textContent = "隐藏"; }
  else { i.type = "password"; btn.textContent = "显示"; }
});
function safeOn(id, evt, fn) { const el = document.getElementById(id); if (el) el.addEventListener(evt, fn); }
safeOn("resetBaseUrl", "click", function () {
  const p = STATE.providers.find(function (x) { return x.id === STATE.selectedProvider; });
  if (p) $("#cfg-baseUrl").value = p.baseUrl;
});
safeOn("gotoProvider", "click", function () { gotoStep(1); });
safeOn("gotoProvider2", "click", function () { gotoStep(1); });
safeOn("gotoModels", "click", function () { gotoStep(3); });
safeOn("gotoKey", "click", function () { gotoStep(2); });
safeOn("backToMain", "click", function () { gotoStep(1); });
async function saveConfig(extra) {
  extra = extra || {};
  const body = {
    provider: STATE.selectedProvider,
    openaiBaseUrl: $("#cfg-baseUrl").value.trim(),
    openaiApiKey: $("#cfg-apiKey").value.trim(),
    openaiModel: $("#cfg-model").value.trim(),
    imageApiUrl: $("#cfg-imageApiUrl").value.trim(),
    imageModel: $("#cfg-imageModel").value.trim(),
    videoApiUrl: $("#cfg-videoApiUrl").value.trim(),
    audioApiUrl: $("#cfg-audioApiUrl").value.trim(),
    audioModel: $("#cfg-audioModel").value.trim(),
    temperature: Number(STATE.params.temperature) || 0.8,
    maxTokens: Number(STATE.params.maxTokens) || 4096,
    topP: Number(STATE.params.topP) || 1.0,
    frequencyPenalty: Number(STATE.params.frequencyPenalty) || 0,
    presencePenalty: Number(STATE.params.presencePenalty) || 0,
    timeoutMs: Number(STATE.params.timeoutMs) || 120
  };
  for (const k in extra) body[k] = extra[k];
  if (!body.openaiApiKey) delete body.openaiApiKey;
  const statusEl = document.getElementById("saveStatus");
  const setStatus = function (cls, html) { if (statusEl) { statusEl.className = "save-status " + cls; statusEl.innerHTML = html; } };
  try {
    const r = await fetch("/api/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error || ("HTTP " + r.status));
    await loadConfig(); renderProviders(); checkHealth(); refreshNavSummary(); enterConfigCardMode();
    STATE.health = await (await fetch("/api/health")).json();
    const provLabel = STATE.cfg._providers.find(function (p) { return p.id === STATE.cfg.provider; });
    const provName = provLabel ? provLabel.label : STATE.cfg.provider;
    var baseShort = STATE.cfg.openaiBaseUrl ? STATE.cfg.openaiBaseUrl.replace(/^https?:\/+/g, "") + (STATE.cfg._apiKeyTail ? " .. " + STATE.cfg._apiKeyTail : "") : "(unset)";
    const modelReadyMsg = STATE.cfg.openaiModel || "(未填)";
const keyTail = STATE.cfg._apiKeyTail ? (" · ·· " + STATE.cfg._apiKeyTail) : "";
setStatus("ok",
  '<b>✅ 配置已生效 · 现在可以开始创作</b>' +
  '<div style="margin:8px 0;padding:10px 12px;background:var(--bg-2);border-radius:7px;border:1px solid var(--line);font-family:ui-monospace,Consolas,monospace;font-size:12px">' +
    '<div><span style="color:var(--text-3)">供应商：</span><strong>' + provName + '</strong></div>' +
    '<div><span style="color:var(--text-3)">BASE_URL：</span>' + baseShort + '</div>' +
    '<div><span style="color:var(--text-3)">模型：</span>' + modelReadyMsg + '</div>' +
    '<div><span style="color:var(--text-3)">API Key：</span>已保存' + keyTail + '</div>' +
  '</div>' +
  '<a class="next-link" href="/workspace.html">⌂ 进入创作工坊</a>' +
  '<a class="next-link secondary" href="/workspace.html">📁 项目与资产</a>' +
  '<a class="next-link secondary" href="/workspace.html">⌛ 进度时间线</a>' +
  '<div style="margin-top:10px;font-size:11.5px;color:var(--text-3)">已写入 <code>.runtime-config.json</code>，下次启动自动生效</div>'
);
    toast("配置已写入 .runtime-config.json，可以开始创作", "ok", "保存成功");
    // 滚动到 saveStatus 位置
    if (statusEl) statusEl.scrollIntoView({ behavior: "smooth", block: "center" });
    return j;
  } catch (e) {
    setStatus("err", '<b>❌ 保存失败</b><br>' + e.message + '<br>请检查 BASE_URL 与 Key 是否填写正确，或者看控制台错误。');
    toast(e.message || "保存失败", "err", "保存失败", 5000);
    console.error(e);
    throw e;
  }
}
safeOn("saveConfigBtn", "click", function () { saveConfig(); });
safeOn("ccEnter", "click", function () { location.href = "/workspace.html"; });
safeOn("ccEdit", "click", function () { exitConfigCardMode(); window.scrollTo({ top: 0, behavior: "smooth" }); });
safeOn("ccClear", "click", async function () { if (!confirm("确认清除所有运行时配置？")) return; await fetch("/api/config", { method: "DELETE" }); exitConfigCardMode(); await loadConfig(); renderProviders(); refreshNavSummary(); toast("已清除", "ok"); });

safeOn("saveAndEnter", "click", async function () {
  try { await saveConfig(); setTimeout(function () { location.href = "/workspace.html"; }, 600); } catch (e) {}
});
safeOn("clearConfigBtn", "click", async function () {
  if (!confirm("确认清除所有运行时配置？将回到演示模式。")) return;
  await fetch("/api/config", { method: "DELETE" }); await loadConfig(); renderProviders(); refreshNavSummary(); exitConfigCardMode(); toast("已清除", "ok");
  setTimeout(function () { location.reload(); }, 600);
});
safeOn("exportConfigBtn", "click", function () {
  const blob = new Blob([JSON.stringify(STATE.cfg, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "narrative-studio-config.json";
  a.click();
  URL.revokeObjectURL(a.href);
  toast("已下载 JSON", "ok");
});
safeOn("importConfigBtn", "click", function () { const f = $("#importFile"); if (f) f.click(); });
safeOn("importFile", "change", async function (e) {
  const f = e.target.files[0]; if (!f) return;
  const text = await f.text();
  try {
    const j = JSON.parse(text);
    const r = await fetch("/api/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(j) });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error || "导入失败");
    toast("已导入，即将刷新", "ok");
    setTimeout(function () { location.reload(); }, 600);
  } catch (err) {
    toast(err.message, "err", "导入失败", 5000);
  }
});
function getPresetModels() {
  const p = STATE.providers.find(function (x) { return x.id === STATE.selectedProvider; });
  return (p && p.models) ? p.models : [];
}
// 模型选择器状态
const MODEL_PICKER = { all: [], live: new Set(), preset: new Set(), search: '', caps: new Set(['v','t','f','r','fn']), note: '' };
function modelMatchesSearch(name) {
  if (!MODEL_PICKER.search) return true;
  return name.toLowerCase().includes(MODEL_PICKER.search);
}
function modelMatchesCaps(name) {
  if (!MODEL_PICKER.caps.size) return true; // no caps filter = show all
  const caps = inferCaps(name);
  if (!caps.size) return true; // unknown caps: show (don't hide endpoint ids etc.)
  for (const want of MODEL_PICKER.caps) if (caps.has(want)) return true;
  return false;
}
function rebuildModelList() {
  const inner = document.getElementById('modelListInner');
  const meta = document.getElementById('modelMeta');
  if (!inner) return;
  const filtered = MODEL_PICKER.all.filter(function (m) {
    return modelMatchesSearch(m) && modelMatchesCaps(m);
  });
  if (!filtered.length) {
    inner.innerHTML = '<div class="mp-empty">' + (MODEL_PICKER.all.length ? '没有模型匹配筛选器，请清除筛选。' : '<code>点“拉取列表”获取最新模型</code>') + '</div>';
  } else {
    inner.innerHTML = filtered.map(function (m) {
      const caps = inferCaps(m);
      const capTags = Array.from(caps).map(function (c) { return '<span class="cap-tag ' + c + '">' + capLabel(c) + '</span>'; }).join('');
      const isPreset = MODEL_PICKER.preset.has(m);
      const isLive = MODEL_PICKER.live.has(m);
      const srcTag = isPreset ? '<span class="cap-tag" style="background:var(--bg-4);color:var(--text-2)">常用</span>' : (isLive ? '<span class="cap-tag" style="background:rgba(125,199,217,.12);color:var(--info)">实时</span>' : '');
      const sel = m === ($("#cfg-model") ? $("#cfg-model").value : '');
      return '<div class="model-row' + (sel ? ' selected' : '') + '" data-model="' + escapeHtml(m) + '"><div class="mr-name">' + escapeHtml(m) + '</div><div class="mr-cap">' + capTags + srcTag + '</div></div>';
    }).join('');
    inner.querySelectorAll('.model-row').forEach(function (row) {
      row.addEventListener('click', function () {
        const input = $("#cfg-model");
        if (input) input.value = row.dataset.model;
        inner.querySelectorAll('.model-row').forEach(function (r) { r.classList.remove('selected'); });
        row.classList.add('selected');
      });
    });
  }
  // meta
  if (meta) {
    const liveCount = MODEL_PICKER.live.size;
    const presetCount = MODEL_PICKER.preset.size;
    const total = MODEL_PICKER.all.length;
    const parts = [];
    if (liveCount) parts.push('<b>' + liveCount + '</b> 个实时模型');
    if (presetCount) parts.push('<b>' + presetCount + '</b> 个预设');
    parts.push('合并共 <b>' + total + '</b> 个');
    parts.push('筛选后 <b>' + filtered.length + '</b> 个');
    if (MODEL_PICKER.note) parts.push('<span style="color:var(--text-4)">· ' + escapeHtml(MODEL_PICKER.note) + '</span>');
    meta.innerHTML = parts.join(' · ');
  }
}
function buildCapFilters() {
  const host = document.getElementById('modelCaps');
  if (!host) return;
  const CAPS = [['v','视觉'], ['t','对话'], ['f','快速'], ['r','推理'], ['fn','工具']];
  let html = '<span class="mp-cap clear' + (MODEL_PICKER.caps.size === 0 ? ' active' : '') + '" data-cap="">全部</span>';
  for (const [k, label] of CAPS) {
    const active = MODEL_PICKER.caps.has(k) ? ' active' : '';
    html += '<span class="mp-cap' + active + '" data-cap="' + k + '">' + label + '</span>';
  }
  host.innerHTML = html;
  host.querySelectorAll('.mp-cap').forEach(function (c) {
    c.addEventListener('click', function () {
      const key = c.dataset.cap;
      if (!key) {
        // clear
        MODEL_PICKER.caps.clear();
      } else {
        if (MODEL_PICKER.caps.has(key)) MODEL_PICKER.caps.delete(key);
        else MODEL_PICKER.caps.add(key);
      }
      buildCapFilters();
      rebuildModelList();
    });
  });
}

async function fetchModels() {
  const btn = $("#fetchModelsBtn");
  const picker = $("#modelList");
  const inner = $("#modelListInner");
  const meta = $("#modelMeta");
  btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> 拉取中';
  picker.style.display = "flex";
  inner.innerHTML = '<div class="mp-empty"><span class="spinner"></span> 正在请求供应商模型列表…</div>';
  meta.innerHTML = '<b>请求中</b>';
  buildCapFilters();
  const searchInput = document.getElementById('modelSearch');
  if (searchInput && !searchInput.dataset.bound) {
    searchInput.dataset.bound = '1';
    searchInput.addEventListener('input', function () {
      MODEL_PICKER.search = searchInput.value.trim().toLowerCase();
      rebuildModelList();
    });
  }
  let live = [], endpoint = '', responseFmt = '', preset = [];
  try {
    const r = await fetch("/api/config/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: STATE.selectedProvider,
        baseUrl: $("#cfg-baseUrl").value.trim(),
        apiKey: $("#cfg-apiKey").value.trim(),
        model: $("#cfg-model").value.trim()
      })
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
    endpoint = j.endpoint || '';
    responseFmt = j.response || '';
    if (j.unsupported) {
      MODEL_PICKER.note = j.reason || '不支持实时列表';
    } else if (j.ok && j.models) {
      live = j.models;
    } else {
      // networkError or http error
      const noteHtml = '<div class="mp-empty" style="color:var(--err)">拉取失败：<b>' + escapeHtml(j.error || '未知错误') + '</b>' + (j.hint ? '<br><small style="color:var(--text-3)">' + escapeHtml(j.hint) + '</small>' : '') + '</div>';
      inner.innerHTML = noteHtml;
      MODEL_PICKER.note = j.hint || j.error || '';
      MODEL_PICKER.live = new Set();
      preset = getPresetModels();
      MODEL_PICKER.preset = new Set(preset);
      MODEL_PICKER.all = Array.from(new Set([].concat(preset, live))).sort();
      rebuildModelList();
      toast(j.error || '拉取失败', 'err', '拉取失败', 5000);
      return;
    }
    preset = getPresetModels();
    MODEL_PICKER.live = new Set(live);
    MODEL_PICKER.preset = new Set(preset);
    MODEL_PICKER.all = Array.from(new Set([].concat(preset, live))).sort();
    if (!live.length) {
      MODEL_PICKER.note = (endpoint ? ('endpoint ' + endpoint + ' 返回为空 / 不暴露列表') : '未拉取到实时模型') + (responseFmt ? ' (响应: ' + responseFmt + ')' : '');
    } else if (responseFmt === 'volces') {
      MODEL_PICKER.note = '火山方舟返回的是接入点 ep-xxx，请确认是否为你的 endpoint id';
    } else {
      MODEL_PICKER.note = endpoint ? ('从 ' + endpoint + ' 拉取') : '';
    }
    rebuildModelList();
    toast(live.length ? '实时拉取 ' + live.length + ' 个模型，已与预设合并' : '未拉取到实时模型，已加载预设', live.length ? 'ok' : 'warn', '', live.length ? 3500 : 4500);
  } catch (e) {
    inner.innerHTML = '<div class="mp-empty" style="color:var(--err)">拉取错误：<b>' + escapeHtml(e.message) + '</b></div>';
    toast(e.message, 'err', '拉取错误', 5000);
  } finally {
    btn.disabled = false; btn.innerHTML = '📋 拉取列表';
  }
}
function renderModelList(extra, extraIsPreset) {
  extra = extra || [];
  const list = $("#modelList");
  if (!list) return;
  const preset = getPresetModels();
  const live = extraIsPreset ? [] : extra;
  const merged = Array.from(new Set([].concat(preset, live)));
  list.style.display = "flex";
  if (!merged.length) {
    list.innerHTML = `<div class="check-row warn"><div class="check-icon">!</div><div class="check-name"><b>该供应商暂无预设模型</b><small>请在上方输入框手动填写模型名</small></div></div>`;
    return;
  }
  list.innerHTML = merged.map(function (m) {
    const caps = inferCaps(m);
    const capTags = Array.from(caps).map(function (c) { return `<span class="cap-tag ${c}">${capLabel(c)}</span>`; }).join("");
    const isPreset = preset.indexOf(m) >= 0;
    const srcTag = isPreset ? `<span class="cap-tag" style="background:var(--bg-4);color:var(--text-2)">常用</span>` : `<span class="cap-tag" style="background:rgba(125,199,217,.12);color:var(--info)">实时</span>`;
    const sel = m === $("#cfg-model").value;
    return `<div class="model-row${sel ? " selected" : ""}" data-model="${escapeHtml(m)}"><div class="mr-name">${escapeHtml(m)}</div><div class="mr-cap">${capTags}${srcTag}</div></div>`;
  }).join("");
  list.querySelectorAll(".model-row").forEach(function (row) {
    row.addEventListener("click", function () {
      $("#cfg-model").value = row.dataset.model;
      list.querySelectorAll(".model-row").forEach(function (r) { r.classList.remove("selected"); });
      row.classList.add("selected");
    });
  });
}
safeOn("fetchModelsBtn", "click", fetchModels);

// Auto-fetch from URL: welcome.html?fetch=1
if (typeof window !== 'undefined' && new URLSearchParams(location.search).get('fetch')) {
  setTimeout(function () { try { fetchModels(); } catch (e) { console.error(e); } }, 500);
;}

// Initial population of model list from preset
(function initPicker() {
  const preset = getPresetModels();
  MODEL_PICKER.live = new Set();
  MODEL_PICKER.preset = new Set(preset);
  MODEL_PICKER.all = preset.slice().sort();
  MODEL_PICKER.note = '未拉取实时列表';
  buildCapFilters();
  rebuildModelList();
  $("#modelList").style.display = "flex";
})();

// Update picker when provider changes
const origRenderProviders = renderProviders;
renderProviders = function () {
  origRenderProviders();
  const preset = getPresetModels();
  MODEL_PICKER.live = new Set();
  MODEL_PICKER.preset = new Set(preset);
  MODEL_PICKER.all = preset.slice().sort();
  MODEL_PICKER.note = '未拉取实时列表';
  rebuildModelList();
};


function doctorRow(name, detail, status, time) {
  const ico = status === "ok" ? "✓" : status === "err" ? "✗" : status === "warn" ? "!" : status === "running" ? "" : "·";
  return "<div class=\"check-row " + status + "\"><div class=\"check-icon\">" + ico + "</div><div class=\"check-name\"><b>" + name + "</b><small>" + detail + "</small></div><div class=\"check-time\">" + (time || "") + "</div></div>";
}
function checkOne(name, detail) {
  return fetch("/api/config/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: STATE.selectedProvider,
      baseUrl: $("#cfg-baseUrl").value.trim(),
      apiKey: $("#cfg-apiKey").value.trim(),
      model: $("#cfg-model").value.trim()
    })
  }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); });
}
async function runDoctor() {
  const wrap = $("#doctorChecks");
  const tag = $("#docProvTag");
  wrap.innerHTML = "";
  tag.className = "ds-tag";
  tag.textContent = "诊断中…";
  const steps = [
    { name: "网络连通性", detail: "DNS + TCP 握手到 BASE_URL", pick: function (j) { return j.networkOk ? { ok: true, detail: "可访问 " + (j.host || "") } : { ok: false, detail: j.networkError || "网络不可达" }; } },
    { name: "API Key 鉴权", detail: "发送最小 chat completion 请求", pick: function (j) { return j.authOk ? { ok: true, detail: "Key 有效 · 模型 " + (j.testModel || "") } : { ok: false, detail: j.authError || "鉴权失败" }; } },
    { name: "模型可用性", detail: "校验当前 model 是否可调用", pick: function (j) { if (!j.modelOk) return { ok: false, detail: j.modelError || "模型不可用" }; if (j.modelEmpty) return { ok: "warn", detail: "模型可达但返回空内容 · " + (j.modelWarn || "") }; return { ok: true, detail: "模型 " + j.testModel + " 可调用" }; } },
    { name: "延迟基准", detail: "单次 chat completion 耗时", pick: function (j) { return { ok: true, detail: "延迟 " + (j.latencyMs || 0) + "ms" }; } }
  ];
  let allOk = true;
  for (const c of steps) {
    wrap.insertAdjacentHTML("beforeend", doctorRow(c.name, c.detail, "running", ""));
    const rowEl = wrap.lastElementChild;
    const t0 = performance.now();
    try {
      const r = await checkOne(c.name, c.detail);
      const ms = Math.round(performance.now() - t0);
      const picked = c.pick(r.j);
      const st = picked.ok === "warn" ? "warn" : (picked.ok ? "ok" : "err");
      rowEl.outerHTML = doctorRow(c.name, picked.detail, st, ms + "ms");
      if (picked.ok !== true) allOk = false;
    } catch (e) {
      const ms = Math.round(performance.now() - t0);
      rowEl.outerHTML = doctorRow(c.name, e.message, "err", ms + "ms");
      allOk = false;
    }
  }
  tag.className = "ds-tag " + (allOk ? "ok" : "err");
  tag.textContent = allOk ? "✓ 全部通过" : "✗ 存在问题";
  toast(allOk ? "Provider Doctor 通过" : "部分检查未通过，详见右侧", allOk ? "ok" : "warn", "", 4500);
}
safeOn("runDoctor", "click", runDoctor);
(async function () {
  try {
    await loadConfig(); renderProviders(); checkHealth(); refreshNavSummary();
    if (STATE.cfg && STATE.cfg._hasKey) enterConfigCardMode();
    // URL 参数支持：?step=N&provider=ID
    try {
      const u = new URL(location.href);
      const p = u.searchParams.get("provider");
      if (p && STATE.providers.find(function (x) { return x.id === p; })) {
        STATE.selectedProvider = p;
        renderProviders();
      }
      const st = parseInt(u.searchParams.get("step") || "1", 10);
      if (st >= 1 && st <= 5) gotoStep(st);
    } catch (e) {}
  } catch (e) {
    console.error(e);
    toast("初始化失败：" + e.message, "err", "", 6000);
  }
})();
