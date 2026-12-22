const { randomUUID } = require('node:crypto');
const runtimeConfig = require('./runtime-config');

const STEP_FIELDS = {
  world: ['era','geography','rules','conflict','tone','themes','motifs','culturalNotes','foreshadowingSeeds','keyLocations'],
  character: ['name','basics','appearance','defaultCostume','voice','personality','backstory','motivation','arc','stageEarly','stageMiddle','stageLate','voiceVariants','relationships','abilities','weaknesses','secrets'],
  outline: ['title','structure','summary','chapters','characterArcs','foreshadowingPlan','keyBeats'],
  chapter: ['title','content','scenes','plotBeats','foreshadowingPlanted','foreshadowingPaid','characterDevelopment'],
  polish: ['chapterId','notes','pacing','consistency','style','dialogue','atmosphere'],
  screenplay: ['chapterId','sceneId','location','timeOfDay','charactersInScene','action','dialogue','subtext','cameraNotes','transitions','emotionalTone'],
  storyboard: ['chapterId','sceneId','shotNumber','shotType','cameraMovement','duration','charactersInShot','visualPrompt','lighting','colorPalette','composition','audio'],
  visual: ['storyboardId','sceneId','prompt','characterRefs','costumeRefs','lighting','composition','colorPalette','aspectRatio','moodBoard'],
  audio: ['storyboardId','sceneId','characterId','text','emotion','voice','delivery','duration','context','breathCues']
};

const STEP_PROMPTS = {
  world: '你是一位世界观架构师。基于灵感与项目名，给出 2-3 套风格迥异的世界观设定（近未来/远古架空/垂直都市等）。每个设定需包含这些字段：era、geography、rules、conflict、tone、themes、motifs、culturalNotes、foreshadowingSeeds、keyLocations。所有字段都用具体内容填满，不要省略。',
  character: '你是一位人物设计师。基于已确认的世界观，给出 2-3 位角色档案。每位角色必须填写这些字段：name、basics、appearance、defaultCostume、voice、personality、backstory、motivation、arc、stageEarly、stageMiddle、stageLate、voiceVariants、relationships、abilities、weaknesses、secrets。所有字段必须填满具体内容。',
  outline: '你是一位故事结构师。基于已确认的世界观与人物，给出 2-3 套故事大纲。每套大纲包含这些字段：title、structure、summary、chapters、characterArcs、foreshadowingPlan、keyBeats。',
  chapter: '你是一位小说家。基于已确认的世界观、人物、大纲（以及上一章节），写两个版本的章节草稿。每个版本除 title/content/scenes 外，需含 plotBeats、foreshadowingPlanted、characterDevelopment。content 至少 400 字中文。',
  polish: '你是一位文学编辑。基于已确认的章节，给出 2 套精修方案。字段：chapterId、notes、pacing、consistency、style、dialogue、atmosphere。',
  screenplay: '你是一位编剧。基于已确认的章节与人物档案，改写成 2 个版本的影视剧本片段：简洁对白版与长镜头版。每个剧本必须包含这些字段：chapterId、sceneId、location、timeOfDay、charactersInScene、action、dialogue、subtext、cameraNotes、transitions、emotionalTone。剧本必须与已确认的人物档案相符（服饰、声音、心理状态）。',
  storyboard: '你是一位分镜师。基于已确认的章节、剧本、人物档案，给出 2 套分镜方案（5 镜与 8 镜）。每个分镜必须包含这些字段：chapterId、sceneId、shotNumber、shotType、cameraMovement、duration、charactersInShot、visualPrompt、lighting、colorPalette、composition、audio。',
  visual: '你是一位概念美术。基于已确认的分镜，给出 2 张关键画面。字段：storyboardId、sceneId、prompt、characterRefs、costumeRefs、lighting、composition、colorPalette、aspectRatio、moodBoard。',
  audio: '你是一位声音导演。基于已确认的分镜与人物档案，给出 2 条配音：旁白与角色对白。字段：storyboardId、sceneId、characterId、text、emotion、voice、delivery、duration、context、breathCues。同角色在不同情绪下应使用 voiceVariants 中描述的变化。'
};

function buildContext(context) {
  const project = (context && context.project) ? context.project : {};
  const assets = (context && context.assets) || [];
  const blocks = [];
  if (project.name) blocks.push('项目名:' + project.name);
  if (project.idea) blocks.push('核心灵感:' + project.idea);
  for (const a of assets) {
    const summary = [];
    for (const k of Object.keys(a.fields || {})) {
      const v = a.fields[k];
      if (v && String(v).trim()) summary.push('  - ' + k + ': ' + (typeof v === 'object' ? JSON.stringify(v) : String(v)));
    }
    if (summary.length) blocks.push('【' + a.type + '】\n' + summary.join('\n'));
  }
  const result = blocks.join('\n\n');
  if (result.length > 100000) throw new Error('上下文超过100000字符预算，请精简资料后重试；未自动截断。');
  return result;
}

function buildHistoryBlock(history) {
  if (!Array.isArray(history) || history.length === 0) return '';
  const lines = history.slice(-8).map(function(h) {
    const parts = [];
    parts.push('[' + (h.timestamp || '').slice(11, 19) + '] ');
    parts.push(h.action || '');
    if (h.chosenLabel) parts.push('采纳:' + h.chosenLabel);
    else if (h.optionCount != null) parts.push('生成 ' + h.optionCount + ' 项');
    else if (h.changeNote) parts.push('编辑:' + h.changeNote);
    if (h.note) parts.push('备注:' + h.note.slice(0, 80));
    return parts.join(' · ');
  });
  return '对话历史（最近 8 条操作）:\n' + lines.join('\n');
}

function buildRejectedBlock(rejected) {
  if (!Array.isArray(rejected) || rejected.length === 0) return '';
  const lines = rejected.slice(-6).map(function(r) {
    const summary = (r.summary || '').slice(0, 100);
    const note = r.note ? ' · 拒绝原因:' + r.note.slice(0, 60) : '';
    return '- ' + (r.label || '未命名') + (summary ? ' (' + summary + ')' : '') + note;
  });
  return '已被创作者拒绝的方向（请勿再次生成与之高度相似的方案）:\n' + lines.join('\n');
}

function buildUserNote(note) {
  if (!note || !String(note).trim()) return '';
  return '创作者特别要求:\n' + String(note).slice(0, 400);
}

function buildPrompt(step, context, options) {
  const fields = STEP_FIELDS[step] || [];
  const sys = '你是中文长篇小说与影视短片孵化平台的 AI 协作伙伴。输出必须是严格的 JSON 数组（外层用[]），包含 2-3 个对象，每个对象有 label（简短中文名）和 fields（对象）。fields 的键名严格按给定的字段要求填写，不要任何解释、注释或多余文本。';
  const ctx = context || {};
  const historyBlock = buildHistoryBlock(ctx.history);
  const rejectedBlock = buildRejectedBlock(ctx.rejected);
  const userNote = buildUserNote(options && options.note);
  let user = STEP_PROMPTS[step] + '\n\n项目上下文：\n' + buildContext(ctx);
  if (historyBlock) user += '\n\n' + historyBlock;
  if (rejectedBlock) user += '\n\n' + rejectedBlock;
  if (userNote) user += '\n\n' + userNote;
  user += '\n\n字段要求（严格按这些 key 填值）: ' + JSON.stringify(fields);
  user += '\n\n请只输出一个 JSON 数组，不要 markdown 代码块，不要任何前后文字。';
  return { sys: sys, user: user };
}

function _findBalancedJSON(text) {
  let startIdx = -1; let open = '';
  for (const ch of ['[', '{']) {
    const i = text.indexOf(ch);
    if (i >= 0 && (startIdx < 0 || i < startIdx)) { startIdx = i; open = ch; }
  }
  if (startIdx < 0) return null;
  const close = open === '[' ? ']' : '}';
  let depth = 0; let inStr = false; let escape = false;
  for (let i = startIdx; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (escape) { escape = false; continue; }
      if (c === '\\') { escape = true; continue; }
      if (c === '"') inStr = false;
    } else {
      if (c === '"') { inStr = true; continue; }
      if (c === open) depth++;
      else if (c === close) { depth--; if (depth === 0) return text.slice(startIdx, i + 1); }
    }
  }
  return null;
}

function _unwrapArray(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    const keys = ['drafts', 'options', 'results', 'data', 'items', 'choices', 'list'];
    for (const k of keys) {
      if (Array.isArray(parsed[k])) return parsed[k];
    }
    const label = parsed.label || parsed.title || parsed.name;
    const fieldsObj = parsed.fields || parsed;
    if (label && typeof fieldsObj === 'object') {
      return [{ label: String(label), fields: fieldsObj }];
    }
  }
  return null;
}

function _mapOptions(arr, step) {
  const fields = STEP_FIELDS[step] || [];
  return arr.slice(0, 3).map(function(item, idx) {
    const f = {};
    let label = '方向 ' + (idx + 1);
    if (item && typeof item === 'object') {
      for (const k of fields) {
        const fromFields = item.fields ? item.fields[k] : undefined;
        const fromTop = item[k];
        let v;
        if (fromFields !== undefined && fromFields !== null && String(fromFields).trim() !== '') v = fromFields;
        else if (fromTop !== undefined && fromTop !== null && String(fromTop).trim() !== '') v = fromTop;
        if (v !== undefined) f[k] = String(v);
      }
      if (item.label) label = String(item.label);
      else if (item.title) label = String(item.title);
      else if (item.name) label = String(item.name);
    }
    return { id: randomUUID(), label: label, fields: f };
  });
}

function parseOptions(raw, step) {
  if (!raw || !String(raw).trim()) return [];
  let txt = String(raw).trim();
  txt = txt.replace(/^```[a-zA-Z]*\s*/i, '').replace(/```\s*$/i, '').trim();
  let arr;
  try { arr = JSON.parse(txt); } catch (e) {}
  if (arr) { const u = _unwrapArray(arr); if (u) return _mapOptions(u, step); }
  const cand = _findBalancedJSON(txt);
  if (cand) {
    try { arr = JSON.parse(cand); } catch (e) {}
    if (arr) { const u = _unwrapArray(arr); if (u) return _mapOptions(u, step); }
  }
  return [];
}

async function callUpstream(opts) {
  const apiBase = opts.apiBase, apiKey = opts.apiKey, model = opts.model, provider = opts.provider || 'openai';
  const prompt = opts.prompt;
  const temperature = opts.temperature != null ? opts.temperature : runtimeConfig.param('temperature');
  const timeoutMs = (opts.timeoutMs != null ? opts.timeoutMs : runtimeConfig.param('timeoutMs')) * 1000;
  const maxTokens = opts.maxTokens != null ? opts.maxTokens : runtimeConfig.param('maxTokens');
  const topP = opts.topP != null ? opts.topP : runtimeConfig.param('topP');
  const frequencyPenalty = opts.frequencyPenalty != null ? opts.frequencyPenalty : runtimeConfig.param('frequencyPenalty');
  const presencePenalty = opts.presencePenalty != null ? opts.presencePenalty : runtimeConfig.param('presencePenalty');
  const ctrl = new AbortController();
  const timer = setTimeout(function() { ctrl.abort(); }, timeoutMs);
  try {
    let upstream, result;
    if (provider === 'anthropic') {
      upstream = await fetch(apiBase + '/v1/messages', {
        method: 'POST', signal: ctrl.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({
          model: model,
          system: prompt.sys || '',
          messages: [{ role: 'user', content: prompt.user || '' }],
          max_tokens: maxTokens,
          temperature: temperature,
          top_p: (typeof topP === 'number' && topP < 1) ? topP : undefined
        })
      });
      result = await upstream.json();
      if (!upstream.ok) throw new Error((result && result.error && result.error.message) || ('HTTP ' + upstream.status));
      if (Array.isArray(result.content)) return result.content.filter(function(b) { return b.type === 'text'; }).map(function(b) { return b.text; }).join('\n');
      return '';
    }
    upstream = await fetch(apiBase + '/chat/completions', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
      body: JSON.stringify({
        model: model,
        temperature: temperature,
        max_tokens: maxTokens,
        top_p: topP,
        frequency_penalty: frequencyPenalty,
        presence_penalty: presencePenalty,
        messages: [
          { role: 'system', content: prompt.sys },
          { role: 'user', content: prompt.user }
        ]
      })
    });
    result = await upstream.json();
    if (!upstream.ok) throw new Error((result && result.error && result.error.message) || ('HTTP ' + upstream.status));
    return (result.choices && result.choices[0] && result.choices[0].message && result.choices[0].message.content) || '';
  } finally { clearTimeout(timer); }
}

async function callOpenAICompatible(opts) { return callUpstream(opts); }

async function generateWithAI(step, context, config, options) {
  if (!config || !config.apiBase || !config.apiKey || !config.model) throw new Error('AI 未配置');
  const prompt = buildPrompt(step, context, options);
  const content = await callUpstream({
    apiBase: config.apiBase,
    apiKey: config.apiKey,
    model: config.model,
    provider: config.provider || 'openai',
    prompt: prompt
  });
  const opts = parseOptions(content, step);
  if (!opts.length) {
    const preview = String(content || '').slice(0, 240);
    throw new Error('AI 返回无法解析为选项（已尝试自动抽取失败）。原始返回前 240 字符: ' + preview);
  }
  return opts;
}

module.exports = {
  generateWithAI: generateWithAI,
  buildPrompt: buildPrompt,
  parseOptions: parseOptions,
  STEP_FIELDS: STEP_FIELDS,
  buildContext: buildContext,
  buildHistoryBlock: buildHistoryBlock,
  buildRejectedBlock: buildRejectedBlock
};