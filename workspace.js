
// ===== 创作工坊 workspace.js =====
// 三栏布局：左 = 项目列表 (ChatGPT 风格)，中 = 对话式创作，右 = 创作进度时间线
// 资产管理：右下角图标点开是资产抽屉，已保存的资产是可编辑卡片

const N = String.fromCharCode(10);
const $ = function(s, el) { return (el || document).querySelector(s); };
const $$ = function(s, el) { return Array.from((el || document).querySelectorAll(s)); };

// ===== 步骤定义 (与 wizard-store 同步) =====
const STEPS = [
  { id: "idea",       label: "灵感构思", icon: "*", desc: "一个故事种子" },
  { id: "world",      label: "世界观",   icon: "W", desc: "时代 / 地理 / 规则 / 冲突" },
  { id: "character",  label: "人物",     icon: "C", desc: "主角与关键配角" },
  { id: "outline",    label: "故事大纲", icon: "O", desc: "三幕结构与节拍" },
  { id: "chapter",    label: "章节撰写", icon: "T", desc: "完整章节正文" },
  { id: "polish",     label: "精修",     icon: "P", desc: "节奏 / 风格 / 一致性" },
  { id: "screenplay", label: "剧本",     icon: "S", desc: "场景 / 动作 / 对白" },
  { id: "storyboard", label: "分镜",     icon: "B", desc: "镜头语言与运镜" },
  { id: "visual",     label: "视觉",     icon: "V", desc: "原画与画面" },
  { id: "audio",      label: "配音",     icon: "A", desc: "情绪 / 音色 / 演绎" },
  { id: "final",      label: "成片",     icon: "F", desc: "合成输出" }
];

// 资产字段定义 (与 wizard-store ASSET_TYPES.fields 同步)
window.ASSET_FIELDS = {
  world: ["era", "geography", "rules", "conflict", "tone", "themes", "motifs", "culturalNotes", "foreshadowingSeeds", "keyLocations"],
  character: ["name", "basics", "appearance", "defaultCostume", "voice", "personality", "backstory", "motivation", "arc", "stageEarly", "stageMiddle", "stageLate", "voiceVariants", "relationships", "abilities", "weaknesses", "secrets"],
  outline: ["title", "structure", "summary", "chapters", "characterArcs", "foreshadowingPlan", "keyBeats"],
  chapter: ["title", "content", "wordCount", "scenes", "plotBeats", "foreshadowingPlanted", "foreshadowingPaid", "characterDevelopment"],
  polish: ["chapterId", "notes", "pacing", "consistency", "style", "dialogue", "atmosphere"],
  screenplay: ["chapterId", "sceneId", "location", "timeOfDay", "charactersInScene", "action", "dialogue", "subtext", "cameraNotes", "transitions", "emotionalTone"],
  storyboard: ["chapterId", "sceneId", "shotNumber", "shotType", "cameraMovement", "duration", "charactersInShot", "visualPrompt", "lighting", "colorPalette", "composition", "audio"],
  visual: ["storyboardId", "sceneId", "prompt", "characterRefs", "costumeRefs", "lighting", "composition", "colorPalette", "aspectRatio", "moodBoard"],
  audio: ["storyboardId", "sceneId", "characterId", "text", "emotion", "voice", "delivery", "duration", "context", "breathCues"]
};

const ASSET_LABELS = {
  world: "世界观",
  character: "人物",
  outline: "大纲",
  chapter: "章节",
  polish: "精修",
  screenplay: "剧本",
  storyboard: "分镜",
  visual: "视觉",
  audio: "配音"
};

const STATE = {
  project: null,
  epoch: 0,
  busy: false,
  needsReview: false,
  projects: [],         // 所有项目 (目前主要是当前的, 后续支持多项目)
  assets: [],            // 当前项目的资产
  drafts: {},
  currentStep: 0,
  conversations: [],     // 当前项目的对话历史
  currentOptions: null,  // 当前等待用户选择的 AI 选项
  assetFilter: "all",
  trayOpen: false,
  cfg: null
};

function escapeHtml(s) {
  const APOS = String.fromCharCode(39);
  return String(s == null ? "" : s)
    .replace(/[&<>"]/g, function(c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]; })
    .replace(new RegExp(APOS, "g"), "&#" + "39;");
}

function toast(msg, type, title, timeout) {
  type = type || "info"; timeout = timeout || 3500;
  const stack = $("#toastStack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = "toast " + type;
  const ico = { ok: "✓", warn: "!", err: "x", info: "i" }[type] || "i";
  el.innerHTML = '<div style="font-size:14px">' + ico + "</div><div>" + (title ? "<b>" + escapeHtml(title) + "</b> " : "") + escapeHtml(msg) + "</div>";
  stack.appendChild(el);
  setTimeout(function() {
    el.style.opacity = "0";
    el.style.transition = "all .2s";
    setTimeout(function() { el.remove(); }, 220);
  }, timeout);
}


// ===== API 调用 =====
function projectHeaders(id) { return (id || STATE.project?.id) ? { "X-Project-Id": id || STATE.project.id } : {}; }
function linkedProjectId(){return window.location?.href?new URL(window.location.href).searchParams.get('projectId'):null;}
function syncProjectURL(id){if(id&&window.location?.href&&window.history?.replaceState){const url=new URL(window.location.href);url.searchParams.set('projectId',id);window.history.replaceState(null,'',url.toString());}}
async function apiGet(path, id) {
  const r = await fetch(path, { headers: projectHeaders(id) });
  if (!r.ok) throw new Error("GET " + path + " failed: " + r.status);
  return r.json();
}

async function apiPost(path, body, id) {
  const r = await fetch(path, {
    method: "POST",
    headers: Object.assign({ "Content-Type": "application/json" }, projectHeaders(id)),
    body: JSON.stringify(body || {})
  });
  if (!r.ok) {
    let msg = "HTTP " + r.status;
    try { const j = await r.json(); msg = j.error || msg; } catch (e) {}
    throw new Error(msg);
  }
  return r.json();
}

async function apiDelete(path) {
  const r = await fetch(path, { method: "DELETE", headers: projectHeaders() });
  if (!r.ok) throw new Error("DELETE " + path + " failed: " + r.status);
  return r.json();
}

// ===== 状态管理 =====
let conversationQueue = Promise.resolve();
let cancelIdeaConfirm = null;

function applyState(state) {
  STATE.project = state.project;
  STATE.novelSettings = state.novelSettings || { totalChapters: 3, wordsPerChapter: 1200 };
  STATE.chapterEngine = state.chapterEngine || 'legacy';
  STATE.novelCapabilities=state.novelCapabilities||null;
  STATE.novelTargetId = null;
  STATE.assets = state.assets || [];
  STATE.drafts = state.drafts || {};
  STATE.currentStep = Math.max(0, Math.min(STEPS.length - 1, Number(state.currentStep) || 0));
  STATE.conversations = state.conversations || [];
  STATE.currentOptions = STATE.drafts[STEPS[STATE.currentStep].id] || null;
  STATE.novelTargetId = STATE.currentOptions?.[0]?.targetId || null;
  STATE.needsReview = Boolean(state.needsReview);
  if (STATE.project?.id) sessionStorage.setItem("ns-project-id", STATE.project.id);
  renderWritingMode();
  syncProjectURL(STATE.project?.id);
  if (typeof studioAfterState === 'function') studioAfterState();
  if (typeof novelRenderJobs === 'function') novelRenderJobs();
}

async function refreshProjects() {
  const result = await apiGet("/api/projects");
  STATE.projects = result.projects;
  renderProjectList();
}

async function loadState() {
  const epoch = STATE.epoch;
  const linkedId=STATE.project?.id?null:linkedProjectId();
  const savedId = STATE.project?.id || linkedId || sessionStorage.getItem("ns-project-id");
  let state;
  try { state = await apiGet("/api/wizard/state", savedId); }
  catch (error) {
    if (linkedId || !savedId || !error.message.endsWith("404")) throw error;
    sessionStorage.removeItem("ns-project-id");
    STATE.project = null;
    state = await apiGet("/api/wizard/state");
  }
  if (epoch !== STATE.epoch) return state;
  applyState(state);
  await refreshProjects();
  return state;
}

function setBusy(value) {
  STATE.busy = value;
  $("#chatSendBtn").disabled = value;
  $("#regenBtn").disabled = value;
  if ($('#writingMode')) $('#writingMode').disabled = value;
  if (typeof studioSetBusy === 'function') studioSetBusy(value);
}

async function switchProject(id) {
  if (id === STATE.project?.id) return;
  if (cancelIdeaConfirm) cancelIdeaConfirm();
  const epoch = ++STATE.epoch;
  setBusy(true);
  try {
    await conversationQueue;
    const state = await apiPost("/api/projects/select", { projectId: id });
    if (epoch !== STATE.epoch) return;
    applyState(state);
    $("#chatInput").value = "";
    $("#messageIntent").value = "feedback";
    await refreshProjects();
    renderAll();
  } catch (error) { toast(error.message, "err"); }
  finally { if (epoch === STATE.epoch) setBusy(false); }
}

async function setIdea(name, idea) {
  const state = await apiPost("/api/wizard/idea", { name, idea });
  applyState(state);
  await refreshProjects();
  return state;
}

// A tab-local preference, independent of the saved chapter engine and running jobs.
function selectedWritingMode() {
  if (!STATE.project?.id || STATE.chapterEngine !== 'writing' || !STATE.novelCapabilities?.features?.characterChoice) return null;
  return sessionStorage.getItem('ns-writing-mode:' + STATE.project.id) === 'choice' ? 'choice' : 'classic';
}

function changeWritingMode(event) {
  if (!STATE.busy && selectedWritingMode()) {
    sessionStorage.setItem('ns-writing-mode:' + STATE.project.id, event.currentTarget.value === 'choice' ? 'choice' : 'classic');
  }
  renderWritingMode();
}

function renderWritingMode() {
  const mode = selectedWritingMode(), choice = mode === 'choice';
  const panel = $('#writingModePanel');
  if (panel) {
    panel.hidden = !mode;
    $('#writingMode').value = mode || 'classic';
    $('#writingMode').disabled = STATE.busy;
    $('#writingModeHint').textContent = choice ? '让人物的选择与后果推动下一场，暂不调整后续大纲。' : '按章节方向推进，保留原有写作设置。';
    $('#writingModeNotice').hidden = !STATE.drafts.chapter?.length;
  }
  if ($('#storyDirectionLabel')) $('#storyDirectionLabel').hidden = STATE.chapterEngine !== 'writing' || choice;
  if ($('#writingPlanLabel')) $('#writingPlanLabel').hidden = STATE.chapterEngine !== 'writing' || choice || STATE.novelSettings?.storyDirection === true;
}

async function generateStep(step, note, rewriteDraftId, chapterOperation) {
  const route = ["world", "character", "outline", "chapter"].includes(step) ? "/api/novel/generate" : "/api/wizard/generate";
  const body = {step, note: note || "", assetId: STATE.novelTargetId || (step !== "chapter" ? STATE.assets.find(a => a.type === step && a.stale)?.id : undefined)};
  if (step === 'chapter') {
    if (chapterOperation) body.chapterOperation = chapterOperation;
    if (rewriteDraftId) body.rewriteDraftId = rewriteDraftId;
    const mode = selectedWritingMode();
    const creating = !chapterOperation && !body.assetId && !rewriteDraftId;
    if (mode && (creating || chapterOperation === 'rewrite')) body.writingMode = mode;
  }
  return route === "/api/novel/generate" && typeof novelRun === "function" ? novelRun(body) : apiPost(route, body);
}

async function acceptDraft(step, optionIndex, changeNote) {
  // 后端期望 { step, draft (index) } 或 { step, fields }
  return apiPost("/api/wizard/accept", { step, draft: STATE.currentOptions[optionIndex], changeNote: changeNote || "" });
}

async function regenerateStep(step) {
  return ["world", "character", "outline", "chapter"].includes(step) ? generateStep(step) : apiPost("/api/wizard/regenerate", { step });
}

async function rejectOption(step, optionIndex) {
  return apiPost("/api/wizard/reject", { step, optionIndex });
}

async function upsertAsset(type, fields, assetId, changeNote) {
  return apiPost("/api/wizard/asset", { type, fields, assetId, changeNote });
}

async function deleteAsset(id) {
  return apiDelete("/api/wizard/asset/" + id);
}

async function gotoStep(step) {
  return apiPost("/api/wizard/step", { step });
}

async function rollback(assetId, versionIndex) {
  return apiPost("/api/wizard/rollback", { assetId, versionIndex });
}

// ===== 渲染：项目列表 =====
function renderProjectList() {
  const title = $("#chatTitle"), subtitle = $("#chatStep");
  if (title) title.textContent = STATE.project ? (STATE.project.name || "未命名故事") : "未选择项目";
  if (subtitle) subtitle.textContent = STATE.project ? "当前步骤：" + STEPS[STATE.currentStep].label : "请从左侧选择或新建一个项目开始创作";
  const list = $("#projList");
  const search = ($("#projSearch").value || "").trim().toLowerCase();
  const items = STATE.projects.filter(function(project) { return !search || (project.name || "未命名故事").toLowerCase().includes(search); });
  list.innerHTML = items.length ? items.map(function(project) {
    const active = project.id === STATE.project?.id;
    const step = STEPS[active ? STATE.currentStep : project.currentStep] || STEPS[0];
    return '<button type="button" class="proj-item' + (active ? ' active' : '') + '" data-project-id="' + escapeHtml(project.id) + '" style="width:100%;text-align:left;color:inherit">' +
      '<div class="pi-icon">' + escapeHtml((project.name || '新')[0]) + '</div><div class="pi-meta"><div class="pi-name">' + escapeHtml(project.name || '未命名故事') +
      '</div><div class="pi-sub">' + escapeHtml(step.label) + ' · ' + project.assetCount + ' 个资产</div></div></button>';
  }).join("") : '<div class="proj-empty">' + (search ? '没有匹配的项目' : '点击 + 新创作开始') + '</div>';
  list.querySelectorAll("[data-project-id]").forEach(function(item) {
    item.addEventListener("click", function() { switchProject(item.dataset.projectId); });
  });
}



// ===== 渲染：右侧创作进度时间线 =====
function renderTimeline() {
  const list = $("#timelineList");
  if (!list) return;
  list.innerHTML = STEPS.map(function(step, idx) {
    let cls = "";
    if (idx < STATE.currentStep) cls = "done";
    else if (idx === STATE.currentStep) cls = "current";
    else cls = "upcoming";
    const assetOfType = STATE.assets.filter(function(a) { return a.type === step.id; });
    const meta = assetOfType.length
      ? (assetOfType.length + " 个资产")
      : (idx === STATE.currentStep ? "正在创作" : "未开始");
    const cta = idx === STATE.currentStep ? "→ 当前步骤" : (idx < STATE.currentStep ? "已完成" : "");
    return '<button type="button" class="tl-step ' + cls + '" data-step="' + step.id + '">' +
      '<div class="tl-dot"></div>' +
      '<div class="tl-content">' +
        '<div class="tl-num">STEP ' + String(idx + 1).padStart(2, "0") + '</div>' +
        '<div class="tl-name">' + step.label + '</div>' +
        '<div class="tl-meta">' + meta + '</div>' +
        (cta ? '<div class="tl-cta">' + cta + '</div>' : '') +
      '</div>' +
    '</button>';
  }).join("");
  list.querySelectorAll(".tl-step").forEach(function(el) {
    el.addEventListener("click", function() {
      const stepId = el.dataset.step;
      const idx = STEPS.findIndex(function(s) { return s.id === stepId; });
      if (idx >= 0) focusStep(idx);
    });
  });
  // Update summary
  const summary = $("#timelineSummary");
  if (summary) {
    summary.textContent = STEPS.length + " 步 · " + (STATE.currentStep + 1) + "/" + STEPS.length + " " + STEPS[STATE.currentStep].label;
  }
  const label = $("#currentStepLabel");
  if (label) label.textContent = STEPS[STATE.currentStep] ? STEPS[STATE.currentStep].label : "--";
}

async function focusStep(idx) {
  if (STATE.busy) return;
  if (idx > STATE.currentStep && !STATE.assets.some(function(asset) { return asset.type === STEPS[idx].id; })) {
    toast("请先完成当前步骤", "warn"); return;
  }
  const epoch = STATE.epoch;
  try {
    const state = await gotoStep(STEPS[idx].id);
    if (epoch !== STATE.epoch) return;
    applyState(state);
    renderAll();
  } catch (error) { toast(error.message, "err"); }
}



// ===== 渲染：对话流 =====
function renderChat() {
  const stream = $("#chatStream");
  if (!stream) return;
  const shelf = $("#candidateShelf");
  if (shelf && typeof shelf.replaceChildren === 'function') shelf.replaceChildren();
  stream.innerHTML = "";
  // 顶部欢迎消息
  if (!STATE.project || !STATE.project.name) {
    const sys = document.createElement("div");
    sys.className = "msg system";
    sys.textContent = "欢迎使用叙事工坊。点击左上角 + 新创作，告诉我你想写一个什么样的故事。";
    stream.appendChild(sys);
    return;
  }
  // 系统提示
  const intro = document.createElement("div");
  intro.className = "msg system";
  intro.innerHTML = "项目 " + "<b>" + escapeHtml(STATE.project.name) + "</b>" + " · 当前步骤：" + STEPS[STATE.currentStep].label;
  stream.appendChild(intro);
  // 对话历史
  STATE.conversations.forEach(function(msg) {
    appendMessage(msg.role, escapeHtml(msg.text), null, null, false);
  });
  if (STATE.needsReview) { const notice = document.createElement("div"); notice.className = "msg system"; notice.textContent = "灵感已修改，已有资产已保留，请复核世界观及后续内容。"; stream.appendChild(notice); }
  // 当前待选
  if (STATE.currentOptions) {
    renderOptions(STATE.currentOptions);
  }
  // 滚动到底部
  stream.scrollTop = stream.scrollHeight;
}

function appendMessage(role, text, options, assetCard, persist = true) {
  const stream = $("#chatStream");
  const el = document.createElement("div");
  el.className = "msg " + role;
  if (role === "typing") {
    el.innerHTML = '<span class="spinner"></span> ' + (STEPS[STATE.currentStep]?.id==='chapter'&&STATE.chapterEngine==='writing'?'正在书写完整章节，完成后保存为待审草稿…':['world','character','outline','chapter'].includes(STEPS[STATE.currentStep]?.id) ? 'AI 正在生成与核对；章节会先检查完整篇幅，再提取状态，必要时自动纠错…' : 'AI 正在思考…');
  } else {
    el.innerHTML = text || "";
  }
  stream.appendChild(el);
  if (persist && ["user", "ai"].includes(role) && STATE.project?.id) {
    const plain = document.createElement("div");
    plain.innerHTML = text || "";
    const message = { id: crypto.randomUUID(), role: role, text: plain.textContent };
    const projectId = STATE.project.id;
    STATE.conversations.push(message);
    conversationQueue = conversationQueue.then(function() {
      return apiPost("/api/wizard/conversation", message, projectId);
    }).catch(function(error) { toast("对话保存失败：" + error.message, "err"); });
  }
  if (options) renderOptions(options, el);
  if (assetCard) renderAssetCard(assetCard, el);
  stream.scrollTop = stream.scrollHeight;
  return el;
}

function renderOptions(options, anchorEl) {
  if (typeof studioHasUI === 'function' && studioHasUI()) { studioRenderOptions(options); return; }
  const epoch = STATE.epoch;
  $$(".options-row").forEach(function(row) { row.remove(); });
  const stream = $("#chatStream");
  const wrap = document.createElement("div");
  wrap.className = "options-row";
  wrap.innerHTML = options.map(function(opt, idx) {
    const fields = Object.entries(opt.fields || {}).filter(function(f) { return f[1]; }).slice(0, 6);
    const fieldsHtml = fields.map(function(f) {
      return '<div class="opt-field"><label>' + escapeHtml(f[0]) + '</label><span>' + escapeHtml(String(f[1]).slice(0, 80)) + '</span></div>';
    }).join("");
    return '<div class="option-card" data-idx="' + idx + '">' +
      '<div class="opt-num">选项 ' + (idx + 1) + (opt.novel ? ' · 待审阅草稿' : ' · 演示/旧版候选') + '</div>' +
      '<div class="opt-title">' + escapeHtml(opt.label || ("方案 " + (idx + 1))) + '</div>' +
      '<div class="opt-fields">' + fieldsHtml + '</div>' +
    '</div>';
  }).join("");
  stream.appendChild(wrap);
  wrap.querySelectorAll(".option-card").forEach(function(card) {
    card.addEventListener("click", function() {
      if (epoch !== STATE.epoch || STATE.busy) return;
      const idx = Number(card.dataset.idx);
      wrap.querySelectorAll(".option-card").forEach(function(c) { c.classList.remove("selected"); });
      card.classList.add("selected");
      if (options[idx].novel) openNovelDraft(idx);
      else handleAcceptOption(idx);
    });
  });
  stream.scrollTop = stream.scrollHeight;
}

async function handleAcceptOption(idx) {
  if (STATE.busy) return;
  const epoch = STATE.epoch;
  const stepId = STEPS[STATE.currentStep].id;
  setBusy(true);
  try {
    appendMessage("user", "我选择选项 " + (idx + 1));
    const result = await acceptDraft(stepId, idx);
    if (epoch !== STATE.epoch) return;
    await loadState();
    if (epoch !== STATE.epoch) return;
    STATE.currentOptions = null;
    appendMessage("ai", "已采纳，内容已保存为资产。");
    renderAll();
    renderAssetCardFromAsset(result);
    setBusy(false);
    if (result.data && stepId === "chapter") { appendMessage("ai", "本章已确认，故事状态已更新。可在上方小说创作栏续写下一章，或进入精修与影视。"); renderNovelPanel(); }
    else await promptForNextStep({automatic:stepId!=='character'});
  } catch (error) { if (epoch === STATE.epoch) toast("采纳失败：" + error.message, "err"); }
  finally { if (epoch === STATE.epoch) setBusy(false); }
}

function removeTyping() {
  const stream = $("#chatStream");
  const typing = stream.querySelector(".msg.typing");
  if (typing) typing.remove();
}

// ===== 资产卡片 =====
function renderAssetCardFromAsset(asset) {
  if (!asset) return;
  if (typeof studioHasUI === 'function' && studioHasUI()) { studioOpenAsset(asset); return; }
  const stream = $("#chatStream");
  const card = document.createElement("div");
  card.className = "asset-card";
  card.dataset.assetId = asset.id;
  const spec = (window.ASSET_FIELDS && window.ASSET_FIELDS[asset.type]) || [];
  const fieldsHtml = spec.map(function(fname) {
    const v = (asset.fields && asset.fields[fname]) || "";
    const isLong = v.length > 60;
    return '<div class="field"><label>' + escapeHtml(fname) + '</label>' +
      (isLong ? '<textarea data-field="' + fname + '">' + escapeHtml(v) + '</textarea>'
              : '<input type="text" data-field="' + fname + '" value="' + escapeHtml(v) + '" />') +
    '</div>';
  }).join("");
  card.innerHTML = '<div class="asset-card-head">' +
    '<div class="ach-title">' + (ASSET_LABELS[asset.type] || asset.type) + ' #' + (asset.versions ? asset.versions.length : 1) + '</div>' +
    '<div class="ach-meta">' + (asset.stale ? '需重新检查 · ' : '') + new Date(asset.updatedAt || asset.createdAt).toLocaleString() + '</div>' +
  '</div>' +
  '<div class="asset-card-fields">' + fieldsHtml + '</div>' +
  '<div class="asset-card-actions">' +
    '<button class="b b-primary save-asset-btn">保存修改</button>' +
    '<button class="b b-sm b-ghost revert-asset-btn">取消</button>' +
    '<button class="b b-sm b-ghost rollback-asset-btn">查看历史版本</button>' +
  '</div>';
  stream.appendChild(card);
  if (asset.data && ["world", "character", "outline"].includes(asset.type)) {
    const revise = document.createElement("button"); revise.className = "b b-sm"; revise.textContent = "根据修改重建创作资料";
    const epoch = STATE.epoch;
    revise.addEventListener("click", function() { if (epoch === STATE.epoch) novelNavigate(asset.type, asset.id); });
    card.querySelector(".asset-card-actions").appendChild(revise);
  }
  card.querySelector(".save-asset-btn").addEventListener("click", function() {
    const fields = {};
    card.querySelectorAll("[data-field]").forEach(function(el) {
      fields[el.dataset.field] = el.value;
    });
    saveAssetEdit(asset.id, asset.type, fields);
  });
  card.querySelector(".revert-asset-btn").addEventListener("click", function() {
    renderChat();
  });
  card.querySelector(".rollback-asset-btn").addEventListener("click", function() {
    showVersionHistory(asset);
  });
  stream.scrollTop = stream.scrollHeight;
}

async function saveAssetEdit(assetId, type, fields) {
  const epoch = STATE.epoch;
  try {
    appendMessage("typing");
    const result = await upsertAsset(type, fields, assetId, "手动编辑");
    if (epoch !== STATE.epoch) return;
    removeTyping();
    if (result && result.id) {
      const existing = STATE.assets.findIndex(function(a) { return a.id === result.id; });
      if (existing >= 0) STATE.assets[existing] = result;
      else STATE.assets.push(result);
    }
    toast("已保存", "success");
    appendMessage("ai", "已保存修改。继续创作吧。");
    await loadState();
    if (epoch !== STATE.epoch) return;
    renderChat();
    renderTimeline();
    renderAssetTray();
    renderNovelPanel();
  } catch (e) {
    removeTyping();
    toast(e.message, "danger");
  }
}

async function showVersionHistory(asset) {
  if (typeof studioHasUI === 'function' && studioHasUI()) { studioHistory(asset); return; }
  if (!asset.versions || !asset.versions.length) {
    toast("还没有历史版本", "info");
    return;
  }
  appendMessage("ai", "该资产共有 <b>" + asset.versions.length + "</b> 个历史版本。当前为最新版本。");
  asset.versions.slice().reverse().forEach(function(v, idx) {
    const realIdx = asset.versions.length - 1 - idx;
    const card = document.createElement("div");
    card.className = "asset-card";
    card.innerHTML = '<div class="asset-card-head"><div class="ach-title">版本 ' + (realIdx + 1) + '</div>' +
      '<div class="ach-meta">' + (v.savedAt ? new Date(v.savedAt).toLocaleString() : "") + ' · ' + escapeHtml(v.changeNote || "") + '</div></div>';
    const stream = $("#chatStream");
    stream.appendChild(card);
  });
}


// ===== 流程控制 =====
async function promptForNextStep({automatic=true}={}) {
  const step = STEPS[STATE.currentStep];
  if (!step) return;
  const stepPrompts = {
    idea: "请先用一段话告诉我你想创作什么样的故事（主角 + 核心冲突 + 你的独特想法）。",
    world: "已记录故事灵感，现在搭建世界观。系统会生成候选并检查格式、引用与设定一致性。",
    character: "世界观已确定，开始创建人物。AI 会基于你的故事生成关键角色。",
    outline: "人物已就位，开始按写作目标生成分层大纲，并自动核对设定一致性。",
    chapter: "大纲确定，开始写第一章节。",
    polish: "章节撰写完成，开始精修。",
    screenplay: "精修完成，开始改写为剧本格式。",
    storyboard: "剧本完成，开始拆分分镜。",
    visual: "分镜完成，开始为关键画面生成视觉。",
    audio: "视觉完成，开始为每个镜头写配音。",
    final: "所有资产就绪，可以合成成片。"
  };
  const description=!automatic&&step.id==='outline'?'人物已保存。可继续补充人物；准备好后点击“开始当前步骤”生成大纲。':stepPrompts[step.id]||'';
  appendMessage("ai", "<b>第 " + (STATE.currentStep + 1) + " 步 · " + step.label + "</b><br>" + description);
  // 自动触发生成 (除 idea 外)
  if (automatic && step.id !== "idea" && step.id !== "final") {
    await triggerGenerate();
  }
}

async function triggerGenerate(note, rewriteDraftId, chapterOperation) {
  if (STATE.busy) return;
  const epoch = STATE.epoch;
  const stepId = STEPS[STATE.currentStep].id;
  setBusy(true);
  try {
    appendMessage("typing");
    const result = await generateStep(stepId, note, rewriteDraftId, chapterOperation);
    if (epoch !== STATE.epoch) return;
    removeTyping();
    const drafts = Array.isArray(result) ? result : (result.drafts || []);
    STATE.drafts[stepId] = drafts;
    STATE.currentOptions = drafts;
    if (stepId === 'chapter') renderWritingMode();
    if (result._degraded) appendMessage("ai", "模型生成失败，以下为演示候选。原因：" + escapeHtml(result._reason || "未知错误"));
    if (!drafts.length) { appendMessage("ai", "没有可用选项，请检查模型返回或重试。"); return; }
    appendMessage("ai", "为「" + STEPS[STATE.currentStep].label + "」准备了 " + drafts.length + " 个候选，请选择。");
    renderOptions(drafts);
    if (typeof studioSync === 'function') studioSync();
    await refreshProjects();
  } catch (error) {
    if (epoch === STATE.epoch) { removeTyping(); appendMessage("ai", "生成失败：" + escapeHtml(error.message)); }
  } finally { if (epoch === STATE.epoch) setBusy(false); }
}

async function handleSend() {
  if (STATE.busy) return;
  const input = $("#chatInput");
  const text = input.value.trim();
  if (!text) return;
  const epoch = STATE.epoch;
  let intent = $("#messageIntent").value;
  if (STATE.project?.name && intent === "feedback" && _looksLikeNewIdea(text)) {
    setBusy(true);
    intent = await _askNewIdeaConfirm();
    if (epoch !== STATE.epoch || !intent) { if (epoch === STATE.epoch) setBusy(false); return; }
    setBusy(false);
  }
  input.value = ""; input.style.height = "auto";
  if (intent === "feedback" && STATE.project?.name) {
    if (typeof studioHasUI === 'function' && studioHasUI()) { await studioFeedback(text); return; }
    appendMessage("user", escapeHtml(text));
    await triggerGenerate(text); return;
  }
  setBusy(true);
  try {
    const isNew = intent === "new";
    const name = isNew || !STATE.project?.name ? text.split(/[\n\r]/)[0].slice(0, 40) : STATE.project.name;
    const state = isNew ? await apiPost("/api/projects", { name: name, idea: text, chapterEngine:"writing" }) : await apiPost("/api/wizard/idea", { name: name, idea: text });
    if (epoch !== STATE.epoch) return;
    applyState(state);
    $("#messageIntent").value = "feedback";
    await refreshProjects();
    renderAll();
    appendMessage("user", escapeHtml(text));
    appendMessage("ai", isNew ? "新故事已建立，旧项目完整保留。" : (state.needsReview ? "灵感已修改，原资产保留，请从世界观开始复核。" : "灵感已保存。"));
    setBusy(false);
    await promptForNextStep();
  } catch (error) {
    if (epoch === STATE.epoch) { input.value = text; toast("保存失败：" + error.message, "err"); }
  } finally { if (epoch === STATE.epoch) setBusy(false); }
}

async function handleRegenerate() {
  if (STATE.busy) return;
  if (STATE.currentStep <= 0) { toast("请先输入故事灵感", "info"); return; }
  if (typeof studioHasUI === 'function' && studioHasUI()) { await studioFeedback('重新生成当前步骤'); return; }
  appendMessage("user", "重新生成当前步骤");
  await triggerGenerate();
}

function _looksLikeNewIdea(text) {
  return /^(\/new|@new)(\s|$)|换(?:一个|个)?(?:灵感|故事)|新(?:灵感|故事|项目)|重新开始|从头开始|start over/i.test(text);
}

function _askNewIdeaConfirm() {
  return new Promise(function(resolve) {
    const card = document.createElement("div");
    card.className = "msg system";
    card.innerHTML = '<b>这段输入要用于哪里？</b><p>新故事会独立保存；修改灵感会保留资产并提醒复核。</p>' +
      '<button class="b b-sm" data-act="new">开启新故事</button> ' +
      '<button class="b b-sm" data-act="idea">修改当前灵感</button> ' +
      '<button class="b b-sm" data-act="feedback">当前步骤反馈</button> ' +
      '<button class="b b-sm" data-act="cancel">取消</button>';
    $("#chatStream").appendChild(card);
    function done(action) { card.remove(); cancelIdeaConfirm = null; resolve(action === "cancel" ? null : action); }
    cancelIdeaConfirm = function() { done(null); };
    card.querySelectorAll("button").forEach(function(button) { button.addEventListener("click", function() { done(button.dataset.act); }); });
    card.scrollIntoView({ block: "nearest" });
  });
}

async function handleNewProject() {
  if (cancelIdeaConfirm) cancelIdeaConfirm();
  const epoch = ++STATE.epoch;
  setBusy(true);
  try {
    await conversationQueue;
    const state = await apiPost("/api/projects", {chapterEngine:"writing"});
    if (epoch !== STATE.epoch) return;
    applyState(state);
    $("#chatInput").value = "";
    $("#messageIntent").value = "feedback";
    await refreshProjects();
    renderAll();
    $("#chatInput").focus();
    toast("新故事已建立，旧项目已保留", "info");
  } catch (error) { toast(error.message, "err"); }
  finally { if (epoch === STATE.epoch) setBusy(false); }
}



// ===== 资产管理抽屉 =====
function renderAssetTray() {
  const list = $("#atpList");
  if (!list) return;
  const filtered = STATE.assetFilter === "all"
    ? STATE.assets
    : STATE.assets.filter(function(a) { return a.type === STATE.assetFilter; });
  filtered.sort(function(a, b) { return new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt); });
  list.innerHTML = filtered.length ? filtered.map(function(a) {
    const typeLabel = ASSET_LABELS[a.type] || a.type;
    const summary = a.summary || ((a.fields && (a.fields.title || a.fields.name || a.fields.content)) || "").toString().slice(0, 80);
    return '<div class="asset-mini" data-id="' + a.id + '">' +
      '<div class="am-type">' + escapeHtml(typeLabel) + '</div>' +
      '<div class="am-name">' + escapeHtml((a.fields && (a.fields.title || a.fields.name)) || typeLabel) + '</div>' +
      '<div class="am-sum">' + escapeHtml(summary) + '</div>' +
      '<div class="am-meta"><span>v' + (a.versions ? a.versions.length : 1) + '</span><span>' + new Date(a.updatedAt || a.createdAt).toLocaleDateString() + '</span></div>' +
    '</div>';
  }).join("") : '<div class="proj-empty">还没有资产</div>';
  list.querySelectorAll(".asset-mini").forEach(function(el) {
    el.addEventListener("click", function() {
      const id = el.dataset.id;
      const asset = STATE.assets.find(function(a) { return a.id === id; });
      if (asset) {
        renderAssetCardFromAsset(asset);
        $("#assetTrayPanel").classList.remove("open");
        STATE.trayOpen = false;
      }
    });
  });
  const count = STATE.assets.length;
  const badge = $("#assetBadge");
  if (badge) {
    badge.hidden = count === 0;
    if (count > 0) { badge.style.display = ""; badge.textContent = String(count); }
    else { badge.style.display = "none"; }
  }
  const label = $("#assetCountLabel");
  if (label) label.textContent = count + " 个资产";
}

function renderAll() {
  renderNovelPanel();
  renderProjectList();
  renderTimeline();
  renderChat();
  renderAssetTray();
  if (typeof studioSync === 'function') studioSync();
  if (typeof novelRefreshJobs === 'function') novelRefreshJobs();
}

// ===== 健康检查 =====
async function checkHealth() {
  const pill = $("#healthPill");
  const txt = $("#healthText");
  try {
    const r = await apiGet("/api/health");
    pill.classList.remove("warn", "err");
    if (r.configured) {
      pill.classList.add("ok");
      txt.textContent = "已连接 · " + (r.provider || "") + " " + (r.model || "");
    } else {
      pill.classList.add("warn");
      txt.textContent = "演示模式";
    }
  } catch (e) {
    pill.classList.remove("warn", "ok");
    pill.classList.add("err");
    txt.textContent = "服务离线";
  }
}


// ===== 导出 =====
async function exportMd() {
  try {
    const blob = await fetch("/api/export/markdown", { headers: projectHeaders() }).then(function(r) { return r.blob(); });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = (STATE.project && STATE.project.name ? STATE.project.name : "novel") + ".md";
    a.click();
    URL.revokeObjectURL(url);
    toast("已下载小说 Markdown", "success");
  } catch (e) {
    toast("导出失败: " + e.message, "danger");
  }
}

async function exportAllAssets() {
  const data = JSON.stringify({ project: STATE.project, assets: STATE.assets }, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = (STATE.project && STATE.project.name ? STATE.project.name : "project") + "-assets.json";
  a.click();
  URL.revokeObjectURL(url);
  toast("已下载所有资产 JSON", "success");
}

// ===== 主题切换 =====
function initTheme() {
  try {
    const t = localStorage.getItem("ns-theme");
    if (t) document.documentElement.setAttribute("data-theme", t);
  } catch (e) {}
  $("#themeToggle").addEventListener("click", function() {
    const cur = document.documentElement.getAttribute("data-theme");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("ns-theme", next); } catch (e) {}
  });
}

// ===== 输入框自适应 =====
function autoResize(input) {
  input.style.height = "auto";
  input.style.height = Math.min(160, input.scrollHeight) + "px";
}

// ===== 初始化 =====
async function init() {
  initTheme();
  // 事件绑定
  $("#chatSendBtn").addEventListener("click", handleSend);
  $("#regenBtn").addEventListener("click", handleRegenerate);
  $("#newProjectBtn").addEventListener("click", handleNewProject);
  $("#exportMdBtn").addEventListener("click", exportMd);
  $("#exportAllBtn").addEventListener("click", exportAllAssets);
  $("#rollbackBtn").addEventListener("click", function() {
    if (typeof studioHasUI === 'function' && studioHasUI()) { studioHistory(studioSelectedAsset() || STATE.assets.at(-1)); return; }
    if (STATE.assets.length) {
      const last = STATE.assets[STATE.assets.length - 1];
      showVersionHistory(last);
    } else {
      toast("还没有资产", "info");
    }
  });
  $("#novelSettingsBtn").addEventListener("click", async function() {
    if (STATE.busy) return;
    const epoch = STATE.epoch; setBusy(true);
    try { await apiPost("/api/novel/settings", { totalChapters: Number($("#novelChapterCount").value), wordsPerChapter: Number($("#novelWordTarget").value),narration:$('#novelNarration')?.value||'author-directed',storyDirection:$('#storyDirection')?.checked===true }); if (epoch !== STATE.epoch) return; await loadState(); renderNovelPanel(); toast("写作目标已保存"); }
    catch (error) { if (epoch === STATE.epoch) toast(error.message, "err"); }
    finally { if (epoch === STATE.epoch) setBusy(false); }
  });
  $("#novelContinueBtn").addEventListener("click", function() { novelNavigate("chapter"); });
  $('#writingMode')?.addEventListener('change', changeWritingMode);
  $('#novelEngineBtn').addEventListener('click',async function(){if(STATE.busy)return;const epoch=STATE.epoch;setBusy(true);try{await apiPost('/api/novel/engine',{engine:$('#novelEngine').value});if(epoch!==STATE.epoch)return;await loadState();renderAll();toast('写作方式已保存');}catch(error){if(epoch===STATE.epoch)toast(error.message,'err');}finally{if(epoch===STATE.epoch)setBusy(false);}});
  $("#novelCharacterBtn").addEventListener("click", function() { novelNavigate("character"); });
  $("#novelFilmBtn").addEventListener("click", function() { novelNavigate("polish"); });
  // 输入回车发送
  const input = $("#chatInput");
  input.addEventListener("keydown", function(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    } else {
      autoResize(e.target);
    }
  });
  input.addEventListener("input", function(e) { autoResize(e.target); });
  // 项目搜索
  $("#projSearch").addEventListener("input", function() {
    renderProjectList();
  });
  // 资产抽屉
  $("#assetTrayToggle").addEventListener("click", function() {
    const panel = $("#assetTrayPanel");
    STATE.trayOpen = !STATE.trayOpen;
    if (STATE.trayOpen) panel.classList.add("open");
    else panel.classList.remove("open");
  });
  $$("#atpTabs button").forEach(function(btn) {
    btn.addEventListener("click", function() {
      $$("#atpTabs button").forEach(function(b) { b.classList.remove("active"); });
      btn.classList.add("active");
      STATE.assetFilter = btn.dataset.filter;
      renderAssetTray();
    });
  });
  // 加载状态
  try {
    await loadState();

    renderAll();
    checkHealth();

  } catch (e) {
    toast("初始化失败: " + e.message, "danger");
    console.error(e);
  }
}

document.addEventListener("DOMContentLoaded", init);



function renderNovelPanel() {
  const el = $("#novelStatus"); if (!el) return;
  const settings = STATE.novelSettings || { totalChapters: 3, wordsPerChapter: 1200 };
  $("#novelChapterCount").value = settings.totalChapters;
  $("#novelWordTarget").value = settings.wordsPerChapter;
  if($('#novelNarration'))$('#novelNarration').value=settings.narration||'author-directed';
  if($('#storyDirection'))$('#storyDirection').checked=settings.storyDirection===true;
  const chapters = STATE.assets.filter(a => a.type === "chapter" && a.data?.chapterNumber).sort((a,b) => a.data.chapterNumber - b.data.chapterNumber);
  if($('#novelEngine')){$('#novelEngine').value=STATE.chapterEngine||'legacy';$('#novelEngine').disabled=chapters.length>0;$('#novelEngineBtn').disabled=chapters.length>0;}
  el.innerHTML = '<p>已确认 ' + chapters.length + ' 章。生成内容先存草稿；确认采用后才进入后续章节资料。模型未配置时请先前往设置。</p>' + chapters.map(a =>
    '<button class="b b-sm" data-chapter="' + escapeHtml(a.id) + '">第' + a.data.chapterNumber + '章 · ' + escapeHtml(a.fields.title) + (a.stale ? ' · 需修订' : '') + '</button>'
  ).join('') + '<p>' + (STATE.assets.some(a => a.stale) ? '前文资料有修改，下游内容需重新检查。' : '可继续创作。') + '</p>';
  if(STATE.novelCapabilities){const c=STATE.novelCapabilities,missing=[];if(!c.features.characterState)missing.push('结构化人物状态');if(!c.features.cumulativeThreads)missing.push('累计伏笔');if(!c.features.localStateRepair)missing.push('局部状态修复');el.innerHTML+='<p>'+escapeHtml(c.label)+' · 生成质量待验收'+(missing.length?'；当前不提供：'+escapeHtml(missing.join('、')):'')+'。</p>';}
  el.querySelectorAll('[data-chapter]').forEach(btn => btn.addEventListener('click', function() {
    if (STATE.busy) return;
    const asset = STATE.assets.find(a => a.id === btn.dataset.chapter);
    renderAssetCardFromAsset(asset);
    appendMessage("ai", "本章可直接编辑；编辑后需修订以更新故事状态。");
    const action = document.createElement('button'); action.className = 'b b-sm'; action.textContent = '基于本章生成修订稿';
    const epoch = STATE.epoch;
    action.addEventListener('click', function() { if (epoch === STATE.epoch) novelNavigate('chapter', asset.id); });
    $("#chatStream").appendChild(action);
  }));
  if (typeof studioSync === 'function') studioSync();
}
async function novelNavigate(step, assetId, note, rewriteDraftId, chapterOperation) {
  if (STATE.busy) return;
  if (typeof studioSafeToGenerate === 'function' && !studioSafeToGenerate()) return;
  const epoch = STATE.epoch; setBusy(true);
  try {
    await gotoStep(step);
    if (epoch !== STATE.epoch) return;
    await loadState(); if (epoch !== STATE.epoch) return;
    STATE.novelTargetId = assetId || null; renderAll(); setBusy(false);
    const fallback=step==='chapter'&&STATE.chapterEngine==='writing'?(chapterOperation==='rewrite'?'依据作者要求和此前正式章节，重新写本章。':assetId?'按当前要求局部修订正文，保留未涉及的原文。':''):assetId?'根据当前已编辑正文修订，并重新提取摘要、故事状态与伏笔。':'';
    await triggerGenerate(note || fallback,rewriteDraftId,chapterOperation);
  } catch (error) { if (epoch === STATE.epoch) toast(error.message, 'err'); }
  finally { if (epoch === STATE.epoch) setBusy(false); }
}
function openNovelDraft(index) {
  if (typeof studioHasUI === 'function' && studioHasUI()) { studioOpenDraft(index); return; }
  const draft = STATE.currentOptions[index], epoch = STATE.epoch, step = STEPS[STATE.currentStep].id;
  const copy = JSON.parse(JSON.stringify(draft.data));
  const card = document.createElement('div'); card.className = 'asset-card';
  const heading = document.createElement('h3'); heading.textContent = draft.label + ' · 审阅与修改'; card.appendChild(heading);
  const notice = document.createElement('p'); notice.textContent = (draft.review?.warnings || []).join('；') + ' 请核对正文、摘要、人物状态与伏笔是否一致。'; card.appendChild(notice);
  const labels = { data:"创作资料", chapterNumber:'章号',title:'标题',content:'正文',summary:'事件摘要',snapshots:'章末故事状态',world:'世界状态',chapter:'章节状态',characters:'人物状态',threads:'伏笔',setting:'地点',time:'时间',facts:'事实',majorEvents:'主要事件',openQuestions:'未解问题',characterId:'关联人物',emotion:'情绪',goal:'目标',relationships:'关系',id:'编号',description:'描述',status:'状态（open未回收 / resolved已回收）',plantedChapter:'埋设章',resolvedChapter:'回收章（未回收留空）',arcs:'分卷',units:'单元',chapters:'章节',number:'章号',characterIds:'登场人物',plotPoints:'情节',wordTarget:'目标字数',scenes:'场景',plotBeats:'节拍',era:'时代',geography:'地理',tone:'基调',conflict:'核心冲突',rules:'规则',rule:'规则内容',explanation:'作用与代价',factions:'势力',name:'名称',role:'定位',appearance:'外貌',voice:'语言风格',personality:'性格',values:'价值观',desires:'渴望',fears:'恐惧',blindSpot:'盲点',nonNegotiable:'底线',sacrifice:'牺牲',startBelief:'起点信念',endBelief:'终点信念',secret:'秘密',backstory:'经历',arc:'人物弧线' };
  function editor(value, parent, key, container) {
    if (value && typeof value === 'object') {
      const details = document.createElement('details'); details.open = !['snapshots','threads','arcs'].includes(key);
      const summary = document.createElement('summary'); summary.textContent = labels[key] || key; details.appendChild(summary); container.appendChild(details);
      Object.keys(value).forEach(k => editor(value[k], value, k, details)); return;
    }
    const label = document.createElement('label'); label.style.display = 'block'; label.textContent = labels[key] || key;
    const input = document.createElement(typeof value === 'number' || value === null ? 'input' : 'textarea');
    input.style.width = '100%'; input.value = value === null ? '' : value;
    if (key === 'content') { input.className = 'novel-content-editor'; input.rows = 12; }
    input.addEventListener('input', function() { parent[key] = (typeof value === 'number' || value === null) ? (input.value === '' ? null : Number(input.value)) : input.value; });
    label.appendChild(input); container.appendChild(label);
  }
  editor(copy, null, 'data', card);
  const save = document.createElement('button'); save.className = 'b'; save.textContent = '保存草稿修改'; card.appendChild(save);
  const accept = document.createElement('button'); accept.className = 'b b-primary'; accept.textContent = '确认采用'; card.appendChild(accept);
  save.addEventListener('click', async function() {
    if (STATE.busy || epoch !== STATE.epoch) return;
    setBusy(true);
    try {
      const result = await apiPost('/api/novel/draft', { step, id: draft.id, data: copy });
      if (epoch !== STATE.epoch) return;
      STATE.currentOptions[index] = result; STATE.drafts[step] = STATE.currentOptions;
      toast('草稿修改已保存，故事状态尚未更新');
    } catch (error) { if (epoch === STATE.epoch) toast(error.message, 'err'); }
    finally { if (epoch === STATE.epoch) setBusy(false); }
  });
  accept.addEventListener('click', function() {
    if (epoch !== STATE.epoch || STATE.busy) return;
    if (STATE.currentOptions[index]?.id !== draft.id) { toast("候选已更新，请重新打开", "warn"); return; }
    if (JSON.stringify(copy) !== JSON.stringify(STATE.currentOptions[index].data)) { toast('请先保存草稿修改，再确认采用', 'warn'); return; }
    handleAcceptOption(index);
  });
  $("#chatStream").appendChild(card);
}
