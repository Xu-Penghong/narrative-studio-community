const { randomUUID } = require('node:crypto');

function hashCode(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return h;
}

const WORLD_OPTIONS = [
  { label: '雾港旧城', fields: {
    era: '近未来 2087',
    geography: '被潮汐环绕的港口旧城，盐雾让所有人记得一切。',
    rules: '记忆以雾的形式凝结，可以被收集、交易和遗忘；雾浓时旧记忆会浮出。',
    conflict: '失去记忆的人在城里是异类，而垄断记忆的人不愿交出权力。',
    tone: '潮湿、沉静、克制、略带忧郁的赛博边缘感。',
    themes: '记忆与遗忘、商品化记忆的权力、个体与集体、城市作为见证者。',
    motifs: '盐雾、潮汐声、旧表、玻璃瓶、旧徽章、磨损的风衣领口。',
    culturalNotes: '居民靠敲击盐罐交换信息；买卖记忆需在潮退时进行；旧城区拒绝一切电子屏幕。',
    foreshadowingSeeds: '无指针旧表 → 中段揭示指针停在事故前一刻；夜市瓶中某段未贴标签的记忆 → 来自林栖自己；祭司家纹的轮廓 → 林栖外婆的家族徽记。',
    keyLocations: '潮汐夜市、记忆交换站、气象台旧址、雾巷尽头、岩石守忆馆、灯塔顶。'
  } },
  { label: '霓虹垂直城', fields: {
    era: '2071，AI 治理时代',
    geography: '层层叠叠的霓虹垂直城市，居住层级决定身份，越往上越亮。',
    rules: '记忆可以被检索、重写与出租，官方维护主索引；删除记忆需支付租金。',
    conflict: '一个人试图找回被删除的童年记忆，被索引系统追猎。',
    tone: '高对比、冷蓝、密集信息的近未来都市感。',
    themes: '监控与自由、记忆所有权、数字身份、阶层与可见性。',
    motifs: '全息屏、故障像素、被锁定的门、冷蓝色调、城市俯拍。',
    culturalNotes: '中层居民佩戴统一识别环；高层可随时调取他人的官方记忆；底层靠走私记忆生存。',
    foreshadowingSeeds: '主角识别环的微小裂痕 → 表明身份曾被改写；一座永远亮着的窗 → 母亲在等。',
    keyLocations: '索引大厅、底层黑市、垂直电梯井、监控盲区、回收站、AI 治理塔。'
  } },
  { label: '遗城与岩壁', fields: {
    era: '远古与现代交错',
    geography: '黄沙覆盖的地下古城，岩壁上的记录能储存记忆。',
    rules: '记忆刻入岩壁，被允许阅读的人可短暂体验他人人生；非授权读取会被石化。',
    conflict: '守护记忆的祭司与想要公开记忆的探险者发生分裂。',
    tone: '神秘、苍凉、带有远古仪式感。',
    themes: '记忆的公开与守护、传统与现代、个体与传承、牺牲与延续。',
    motifs: '沙尘、岩壁纹路、火把、铜镜、祭司家纹、风铃声。',
    culturalNotes: '祭司以家族为传承单位；岩壁记忆只在特殊潮汐日被允许阅读；外来者需献出一样东西。',
    foreshadowingSeeds: '一面铜镜映出陌生面孔 → 主角曾来过；岩壁一角被新刻的家族徽记 → 林栖外婆的家纹。',
    keyLocations: '守忆祭坛、岩壁厅、地下祭司居、风化外城、储水井、铜镜间。'
  } }
];


const CHARACTER_TEMPLATES = [
  {
    label: '失忆者主角 · 林栖',
    name: '林栖',
    basics: '26 岁女性，前气象台观测员。失忆后被旧货商收留，潮汐夜里偶尔会闪过一些不属于她的画面。',
    appearance: '鹅蛋脸，浅棕齐耳短发，右眉上方一道 2cm 陈旧疤痕；深灰色瞳孔，眼距略宽；身高 165cm，体型偏瘦，常年保持警觉的姿势。',
    defaultCostume: '深灰防水风衣，黑色高领内搭，深棕工装裤，旧皮靴；左手腕一只黑铜旧表（无指针）；不佩戴任何徽章。',
    voice: '中低音域，语速中等偏慢，习惯先停顿再说话；用短句，不爱解释，喜欢留白；偶尔出现潮汐呼吸般的句尾。',
    personality: '内敛、警觉、对陌生人保持距离；面对信任的人会变得极其细致与温柔；不轻易表露情感。',
    backstory: '气象台观测员出身，三年前一次雾中事故后失忆，被港口旧货商收养。事故细节被官方封存。',
    motivation: '表面：找回自己的过去。深层：希望被这座记得一切的城市再次记住。恐惧：彻底被遗忘。',
    arc: '从被动逃避过去，到主动承担记忆守护者的责任，最终接受自己也曾是城市记忆的一部分。',
    stageEarly: { costume: '破旧防水风衣、头发凌乱、面色苍白', psyche: '迷茫、警觉、被动', voiceNote: '低沉、简短、回避眼神' },
    stageMiddle: { costume: '深色合身外套、利落短发、左腕旧表仍戴', psyche: '开始主动，但仍自我怀疑', voiceNote: '坚定中带犹豫，偶有长句' },
    stageLate: { costume: '深灰长大衣，衣领别一枚新铸徽章（旧表换成指针走动的新表）', psyche: '接纳过去、愿意承担', voiceNote: '沉稳、有分量，句尾呼吸平稳' },
    voiceVariants: '平静：气息平稳，语速缓慢；愤怒：音高提升，咬字加重，呼吸急促；悲伤：气声多，句尾下沉，节奏破碎；亲密：靠近麦克风，音量小，语速最慢；耳语：气声为主，几乎无声。',
    relationships: '与裴时：从对立到理解；与守忆祭司：互相戒备后协作；与雾港旧友：失联三年。',
    abilities: '气象观测、读雾、辨识记忆痕迹、对盐雾浓度敏感。',
    weaknesses: '对记忆执念过深时会陷入眩晕；无法承受同一段记忆被反复播放。',
    secrets: '曾在事故前主动删除自己的一段记忆，原因不明。'
  },
  {
    label: '记忆商主角 · 裴时',
    name: '裴时',
    basics: '34 岁男性，记忆交易所创始人，气质冷峻；左手无名指戴一枚无字戒指。',
    appearance: '窄长脸，剑眉，深棕色眼瞳；黑发整齐后梳，下颌线条硬朗；身高 182cm，体型修长；左耳后有一道很细的旧烫伤痕迹。',
    defaultCostume: '炭灰色立领长外套，内搭黑色衬衫，深黑西裤，擦亮的黑皮鞋；胸口一枚银质记忆交易徽章。',
    voice: '低音域，语速偏快，咬字利落；陈述句多，疑问句少；带一点港口口音。',
    personality: '理性、克制、商业嗅觉敏锐；对私事回避；面对自己的过去会突然失语。',
    backstory: '出身于守忆祭司家族，20 岁脱离家族建立记忆交易所；7 年前曾向雾港售出一段影响整个城市的关键记忆。',
    motivation: '表面：找出当年交易的终极客户。深层：赎回自己曾经卖掉的一段真实记忆。',
    arc: '从冷血商人，到愿意拿自己的记忆做抵押换取真相，最终承认记忆属于个人而非商品。',
    stageEarly: { costume: '全黑正装、无名指戒指', psyche: '掌控一切、压抑私人情感', voiceNote: '冷静、命令式短句' },
    stageMiddle: { costume: '外套袖口出现轻微磨损、徽章偶被摘下', psyche: '开始怀疑自己的交易逻辑', voiceNote: '语速变慢、长句增多' },
    stageLate: { costume: '立领敞开，徽章永久摘下', psyche: '接受记忆是个人而非商品', voiceNote: '罕见出现犹豫和自嘲' },
    voiceVariants: '平静：低音稳定，几乎无停顿；愤怒：胸腔共鸣强，音量提升；悲伤：出现罕见的颤抖；亲密：压低音量，语速放慢；冷峻：句尾收得很紧。',
    relationships: '与林栖：从买卖关系到信任；与守忆祭司：被家族放逐；与旧买家：保持距离。',
    abilities: '谈判、记忆鉴定、交易结构设计。',
    weaknesses: '对自己被卖出的记忆毫无防御；对亲情有未愈合的创伤。',
    secrets: '7 年前卖出的记忆，正是他母亲临终前的一段。'
  },
  {
    label: '守忆祭司主角 · 苏潮',
    name: '苏潮',
    basics: '40 岁男性，守忆一脉最后的传承祭司，沉默寡言。',
    appearance: '圆润脸，浓眉，琥珀色眼瞳；花白长发束成低马尾；身高 175cm，体格厚实；左小臂内侧刺有守忆一脉的家纹。',
    defaultCostume: '墨青色长袍，外罩深灰披肩，腰系青铜扣带；赤脚或穿布履。',
    voice: '中音域，语速慢，常用古体称呼；句尾常带轻微的尾韵。',
    personality: '沉稳、保守、敬畏传统；对外部世界警惕；内心深处对家族决策存疑。',
    backstory: '守忆一脉最后一代完整继承者，30 年前目睹家族分裂，选择独守岩壁。',
    motivation: '表面：阻止官方索引吞并最后一段原始记忆。深层：让守忆传统以新的形式延续。',
    arc: '从固守古老仪式，到承认记忆也属于个人，最终允许岩壁记录向公众开放。',
    stageEarly: { costume: '全套祭司长袍、家纹完整可见', psyche: '戒备、压抑、对外界怀疑', voiceNote: '句尾拖长、带有仪式感' },
    stageMiddle: { costume: '披肩解开、长袍袖口挽起', psyche: '开始相信外界的诚意', voiceNote: '语速自然、减少古体称呼' },
    stageLate: { costume: '披肩被赠予他人、长袍依旧但无家纹装饰', psyche: '接受新的传承方式', voiceNote: '恢复平静、句尾无拖音' },
    voiceVariants: '平静：低音共鸣、缓慢；愤怒：罕见出现，伴随仪式腔调；悲伤：句尾下沉，气息长；亲密：使用现代称呼代替古体；耳语：几乎没有。',
    relationships: '与林栖：从戒备到托付；与裴时：曾经的师徒；与长老会：分道扬镳。',
    abilities: '岩壁刻录、记忆引导、仪式主持。',
    weaknesses: '对现代信息体系极度陌生；家纹被触碰会引发应激反应。',
    secrets: '年轻时曾私自刻录过一段家族禁止的记忆。'
  }
];
const CHARACTER_OPTIONS = CHARACTER_TEMPLATES.map(t => ({ label: t.label, fields: {
  name: t.name, basics: t.basics, appearance: t.appearance, defaultCostume: t.defaultCostume,
  voice: t.voice, personality: t.personality, backstory: t.backstory, motivation: t.motivation,
  arc: t.arc, stageEarly: typeof t.stageEarly === 'string' ? t.stageEarly : JSON.stringify(t.stageEarly),
  stageMiddle: typeof t.stageMiddle === 'string' ? t.stageMiddle : JSON.stringify(t.stageMiddle),
  stageLate: typeof t.stageLate === 'string' ? t.stageLate : JSON.stringify(t.stageLate),
  voiceVariants: t.voiceVariants, relationships: t.relationships, abilities: t.abilities,
  weaknesses: t.weaknesses, secrets: t.secrets
} }));

const CHAPTER_SEEDS_A = [
  '那夜雾把整座港口压得很低。林栖走出旧船坞时，鞋底还能听到潮水拍打堤岸的回响。他在巷口站了一会儿，想起自己小时候也常在这里等雾散。',
  '雾从海里来，从记忆里来。港口旧城的夜市永远在雾里开张。林栖低头走过摆满玻璃瓶的摊子，每个瓶子里都封着一段不属于他的过去。'
];

const CHAPTER_SEEDS_B = [
  '镜头起：雾气沉沉，远处灯影摇晃。林栖的背影走进画面，鞋跟声在潮湿石板上嗒嗒作响。他停下来，回头看镜头，像是看着自己的过去。',
  '镜头起：高角度俯视港口旧城的夜市。雾气从画面下方升起。镜头下摇，林栖从人群中走出，抬头看向镜头。'
];


function assetByType(ctx, type) {
  const list = (ctx && ctx.assets) || [];
  return list.find(a => a.type === type) || null;
}
function latestAssetByType(ctx, type) {
  const list = (ctx && ctx.assets) || [];
  for (let i = list.length - 1; i >= 0; i--) if (list[i].type === type) return list[i];
  return null;
}
function buildContextLine(ctx) {
  const w = assetByType(ctx, 'world');
  const c = assetByType(ctx, 'character');
  const o = assetByType(ctx, 'outline');
  const ch = latestAssetByType(ctx, 'chapter');
  const sb = latestAssetByType(ctx, 'storyboard');
  const parts = [];
  if (w && w.fields) parts.push('世界观:' + (w.fields.tone || w.fields.geography || w.fields.era || ''));
  if (c && c.fields) parts.push('主角:' + (c.fields.name || '') + '·' + (c.fields.role || ''));
  if (o && o.fields) parts.push('大纲:' + (o.fields.title || '') + '·' + (o.fields.act || ''));
  if (ch && ch.fields) parts.push('章节:' + (ch.fields.title || ''));
  if (sb && sb.fields) parts.push('分镜:' + (sb.fields.shotType || '') + ' ' + (sb.fields.visualPrompt || '').slice(0, 60));
  return parts.join(' | ');
}
const CTX_REF = (ctx) => {
  const line = buildContextLine(ctx);
  return line ? ' [已带入上下文]' : ' [通用示例]';
};

function pickSeed(arr, seed) {
  if (!arr || !arr.length) return '';
  const i = Math.abs(hashCode(String(seed))) % arr.length;
  return arr[i];
}

function wordCountOf(s) { return String(s || '').replace(/\s+/g, '').length; }

function withComputedFields(step, draft) {
  if (step === 'chapter') {
    draft.fields.wordCount = String(wordCountOf(draft.fields.content));
  }
  return draft;
}

function generateDrafts(step, context, regenCount, rejectedCount) {
  const seed = JSON.stringify(context || {}).slice(0, 200);
  const regen = Number(regenCount) || 0;
  const rej = Number(rejectedCount) || 0;
  const variation = regen > 0 ? ' · 重新生成 #' + regen : (rej > 0 ? ' · 已规避 ' + rej + ' 个方向' : '');
  function vary(label) { return label + variation; }
  if (step === 'world') {
    return WORLD_OPTIONS.map(o => ({ id: randomUUID(), label: vary(o.label), fields: o.fields }));
  }
  if (step === 'character') {
    return CHARACTER_OPTIONS.map(o => ({ id: randomUUID(), label: vary(o.label), fields: o.fields }));
  }
  if (step === 'outline') {
    const worldTone = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.tone) || '潮湿、沉静';
    return [
      { id: randomUUID(), label: '三幕 · 寻找与抗争' + CTX_REF(context), fields: {
        title: '雾港旧城 · 大纲',
        structure: '三幕结构（建立 · 对抗 · 解决）',
        summary: '主角在雾港醒来失忆，被旧货商收留；第二幕与记忆商合作进入交易所，付出代价找回一段记忆；第三幕与祭司达成协议，向城市公开一段关键记忆。',
        chapters: '第1章 雾中的名字（建立主角失忆状态 + 引入夜市） · 第2章 旧货商的请求（接下第一次记忆任务） · 第3章 交易所的代价（主角交出旧表换取线索） · 第4章 岩壁前的对质（与祭司相遇） · 第5章 公开（关键记忆在城市上空播放） · 第6章 新的名字（主角接受新身份）',
        characterArcs: '林栖：从迷茫到承担；裴时：从冷血到共情；苏潮：从守旧到放开。',
        foreshadowingPlan: '无指针旧表 → 第3章揭示（指针停在事故前）→ 第5章作为纪念保留；夜市瓶中未贴标签的记忆 → 第2章埋下 → 第5章揭示来自林栖自己；祭司家纹轮廓 → 第4章对质时出现 → 第6章正式展示。',
        keyBeats: '潮汐夜市开张（视觉锚点） · 旧表被发现（动机锚点） · 岩壁前的对话（情感锚点） · 公开记忆的高潮（主题锚点）。基调：' + worldTone + '。'
      } },
      { id: randomUUID(), label: '英雄之旅 · 七段' + CTX_REF(context), fields: {
        title: '雾港旧城 · 大纲',
        structure: '英雄之旅七段（召唤 · 拒绝 · 导师 · 跨越 · 考验 · 归来 · 蜕变）',
        summary: '失忆者被旧货商召唤找回一段童年；最初拒绝相信；祭司成为导师；跨越雾墙进入过去；面对自己删除的记忆；归来向所有人讲述真相；蜕变为新的守忆者。',
        chapters: '第1章 召唤（旧货商递过来一瓶无标签记忆） · 第2章 拒绝（主角把瓶子扔回海里） · 第3章 导师（雾巷尽头的祭司） · 第4章 跨越（主角穿越记忆浓雾） · 第5章 考验（被要求删掉一段记忆才能离开） · 第6章 归来（向夜市讲述那段记忆） · 第7章 蜕变（戴上新的指针走动的手表）',
        characterArcs: '林栖：被动 → 觉醒；裴时：召唤者 → 反派 → 协助者；苏潮：导师 → 退出者。',
        foreshadowingPlan: '无标签瓶 → 第1章引入 → 第5章揭晓是主角自己删除；祭司最后一句话 → 第3章铺垫 → 第7章呼应。',
        keyBeats: '瓶子入海（拒绝） · 雾墙（跨越） · 删除仪式（考验） · 公开讲述（归来） · 新手表（蜕变）。基调：' + worldTone + '。'
      } },
      { id: randomUUID(), label: '双线叙事 · 守忆 / 失忆' + CTX_REF(context), fields: {
        title: '雾港旧城 · 大纲',
        structure: '双线交叉叙事（守忆线 / 失忆线）',
        summary: '主线林栖追查自己的过去，副线祭司守护一段被禁止的记忆；两线在第5章交汇；最终在公开仪式上彼此呼应。',
        chapters: '第1章 失忆线 林栖在夜市 · 第2章 守忆线 苏潮在岩壁 · 第3章 双线 旧货商请求 · 第4章 双线 裴时介入 · 第5章 交汇 雾墙前的对质 · 第6章 双线 各自付出 · 第7章 公开 仪式结束',
        characterArcs: '林栖：追寻真相；裴时：从利益到共情；苏潮：从守旧到主动放手。',
        foreshadowingPlan: '守忆线的家纹 → 第2章铺垫 → 第5章与林栖外婆家纹吻合；失忆线的玻璃瓶 → 第1章埋下 → 第7章被公开播放。',
        keyBeats: '两条线在第5章同时抵达雾墙 · 林栖外婆家纹揭示 · 最终公开仪式。基调：' + worldTone + '。'
      } }
    ];
  }
  if (step === 'chapter') {
    const c = assetByType(context, 'character');
    const scenes = '港口旧城 · 夜市 · 记忆交换站';
    const title = '第一章 · 雾里的名字';
    const charObj = latestAssetByType(context, 'character');
    const charName = (charObj && charObj.fields && charObj.fields.name) || '林栖';
    const charArc = (charObj && charObj.fields && charObj.fields.arc) || '';
    const wMotifs = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.motifs) || '盐雾、潮汐、旧表';
    const wSeeds = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.foreshadowingSeeds) || '';
    const stage = (charObj && charObj.fields && charObj.fields.stageEarly) || '';
    const contentA = pickSeed(CHAPTER_SEEDS_A, seed);
    const contentB = pickSeed(CHAPTER_SEEDS_B, seed).replace(/主角/g, charName);
    return [
      withComputedFields('chapter', { id: randomUUID(), label: '章节草稿 A · 平实叙事' + CTX_REF(context), fields: {
        title, content: contentA, wordCount: '',
        scenes: scenes,
        plotBeats: '建立主角失忆状态 → 引入夜市 → 旧货商递出无标签瓶子 → 主角疑惑地接下',
        foreshadowingPlanted: '旧货商递出的瓶子（将在中段揭示来自主角自己）；左腕无指针的旧表（功能保留）',
        foreshadowingPaid: '',
        characterDevelopment: '本阶段主角处于「' + (stage || 'stageEarly') + '」状态。' + (charArc ? '成长弧线提示：' + charArc : '')
      } }),
      withComputedFields('chapter', { id: randomUUID(), label: '章节草稿 B · 镜头化' + CTX_REF(context), fields: {
        title, content: contentB, wordCount: '',
        scenes: scenes,
        plotBeats: '建立镜头 → 主观视角进入雾港 → ' + charName + '表情特写 → 摊主手部特写 → 长镜头离去',
        foreshadowingPlanted: '瓶子内部雾气凝聚的微光（预示内含活记忆）',
        foreshadowingPaid: '',
        characterDevelopment: charName + '在本章末尾开始察觉「自己不属于这座城市」的违和感。视觉锚点：' + wMotifs + '。'
      } })
    ];
  }
  if (step === 'polish') {
    const ch = latestAssetByType(context, 'chapter');
    const chapterId = ch ? ch.id : '';
    const wTone = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.tone) || '潮湿、沉静';
    const wMotifs = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.motifs) || '盐雾、潮汐';
    const charObj = latestAssetByType(context, 'character');
    const charName = (charObj && charObj.fields && charObj.fields.name) || '主角';
    return [
      { id: randomUUID(), label: '精修 · 节奏加强' + CTX_REF(context), fields: {
        chapterId,
        notes: '第二段节奏加快，对话密度提升，与章节『' + ((ch && ch.fields && ch.fields.title) || '') + '』对齐。' + charName + '的对白要更短促，呼吸与停顿更明显。',
        pacing: '紧张 → 缓和 → 紧张',
        consistency: '人物动机一致，无矛盾；' + charName + '的服饰与本阶段档案一致。',
        style: '短句优先，动词驱动，感官动词多于形容动词。',
        dialogue: '避免冗长对白，每句不超过 18 个字；保留一句长对白用于情绪爆发。',
        atmosphere: '环境音持续在场（潮汐、低语、脚步声），让' + wTone + '的基调不被对白压过。'
      } },
      { id: randomUUID(), label: '精修 · 氛围加强' + CTX_REF(context), fields: {
        chapterId,
        notes: '加重『' + wTone + '』的环境描写，主意象 (' + wMotifs + ') 至少出现两次。',
        pacing: '缓慢烘托 → 关键揭示',
        consistency: '与已确认的世界观基调一致；' + charName + '的「' + ((charObj && charObj.fields && charObj.fields.stageEarly) || 'stageEarly') + '」形象贯穿全章。',
        style: '句子更长，节奏绵延，留白加大；用具体感官描写替代抽象情绪词。',
        dialogue: '对白减少，更多以动作 / 沉默 / 环境反应代替；关键情绪只在必要时用一句点睛对白。',
        atmosphere: '强化 ' + wTone + ' 的连续氛围镜头，让读者先于情节进入情绪。'
      } }
    ];
  }
  if (step === 'screenplay') {
    const ch = latestAssetByType(context, 'chapter');
    const charObj = latestAssetByType(context, 'character');
    const chapterId = ch ? ch.id : '';
    const sceneId = 'S1';
    const charName = (charObj && charObj.fields && charObj.fields.name) || '林栖';
    const costume = (charObj && charObj.fields && charObj.fields.defaultCostume) || '深灰防水风衣';
    const voiceNote = (charObj && charObj.fields && charObj.fields.voice) || '中低音';
    const wGeo = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.geography) || '港口旧城';
    return [
      { id: randomUUID(), label: '剧本 · 简洁对白' + CTX_REF(context), fields: {
        chapterId, sceneId,
        location: wGeo + ' · 夜市 · 记忆交换站',
        timeOfDay: '潮汐夜 · 雾浓',
        charactersInScene: charName + '（早期服饰：' + costume + '）、摊主',
        action: '潮汐雾低伏。' + charName + '（' + voiceNote + '）穿过夜市人群，鞋跟声在湿石板上清晰。她停在交换站前，犹豫地伸手接过一只未贴标签的玻璃瓶。',
        dialogue: charName + '（停顿，再低声）：你忘了什么？\n摊主（抬头瞥一眼）：记错，就是记错。',
        subtext: charName + '其实是在问自己；摊主的「记错」是对「记错」一词的故意混淆。',
        cameraNotes: '中近景 → 特写玻璃瓶内雾的凝聚；' + charName + '手部轻微抖动暗示她的紧张。',
        transitions: '硬切至下一场景：潮水拍岸声起。',
        emotionalTone: '克制、试探、未说出口的信任。'
      } },
      { id: randomUUID(), label: '剧本 · 长镜头' + CTX_REF(context), fields: {
        chapterId, sceneId: 'S2',
        location: wGeo + ' · 夜市长镜头',
        timeOfDay: '潮汐夜 · 雾浓',
        charactersInScene: charName + '（早期服饰：' + costume + '）及若干路人剪影',
        action: '长镜头从高角度缓缓下降，跟随' + charName + '从远处走到夜市深处。无台词，只有环境音与她的呼吸。',
        dialogue: '（无台词）',
        subtext: '用空间感表现' + charName + '的孤立感；潮汐的呼吸节律暗示她与城市同频。',
        cameraNotes: '高角度固定 → 缓慢下摇 → 与' + charName + '齐平；运镜跟随但不逼近。',
        transitions: '溶解至天空雾色。',
        emotionalTone: '孤独、神秘、城市作为见证者。'
      } }
    ];
  }
  if (step === 'storyboard') {
    const ch = latestAssetByType(context, 'chapter');
    const charObj = latestAssetByType(context, 'character');
    const chapterId = ch ? ch.id : '';
    const sceneId = 'S1';
    const charName = (charObj && charObj.fields && charObj.fields.name) || '主角';
    const costume = (charObj && charObj.fields && charObj.fields.defaultCostume) || '深灰防水风衣';
    const stage = (charObj && charObj.fields && charObj.fields.stageEarly) || '';
    const wGeo = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.geography) || '雾港夜市';
    const wTone = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.tone) || '潮湿、沉静';
    const wMotifs = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.motifs) || '盐雾、潮汐、旧表';
    return [
      { id: randomUUID(), label: '分镜 · 5 镜' + CTX_REF(context), fields: {
        chapterId, sceneId,
        shotNumber: '1-5',
        shotType: '远 → 中 → 近 → 特 → 远',
        cameraMovement: '固定 → 缓推 → 缓摇 → 切 → 拉远',
        duration: '24s',
        charactersInShot: charName + '（早期形象：' + (typeof stage === 'string' ? stage : '早期') + '，服饰：' + costume + '）',
        visualPrompt: wGeo + '，霓虹倒映在潮湿石板，' + charName + '黑色风衣背影，' + charName + '接瓶瞬间的手部特写，对方面部特写',
        lighting: '冷蓝环境光 + 暖黄路灯光晕',
        colorPalette: '深蓝、青灰、暖橙点缀',
        composition: '中心构图 → 三分法 → 满帧特写',
        audio: '潮汐、低语、脚步声、市井嘈杂 · 基调：' + wTone + ' · 主意象：' + wMotifs
      } },
      { id: randomUUID(), label: '分镜 · 8 镜' + CTX_REF(context), fields: {
        chapterId, sceneId: 'S1',
        shotNumber: '1-8',
        shotType: '全景建立 + 交替剪辑',
        cameraMovement: '高角度固定 → 缓慢下摇 → 跟拍 → 手部特写 → 眼神特写 → 拉远',
        duration: '40s',
        charactersInShot: charName + '（早期服饰：' + costume + '，面部疲惫）、摊主（手部特写）',
        visualPrompt: '高角度建立镜头（雾港全景） → ' + charName + '穿越人群 → 摊主手部特写（递出瓶子） → ' + charName + '眼神特写（犹豫） → 拉远至城市雾色',
        lighting: '全场景冷蓝、霓虹侧光、玻璃瓶内微光',
        colorPalette: '青灰、冷蓝、瓶内淡金',
        composition: '高角度鸟瞰 → 中心 → 特写 → 远景',
        audio: '潮汐 + 雾中风声 + 远处雾笛 + 玻璃瓶轻微碰撞声'
      } }
    ];
  }
  if (step === 'visual') {
    const sb = latestAssetByType(context, 'storyboard');
    const charObj = latestAssetByType(context, 'character');
    const storyboardId = sb ? sb.id : '';
    const sceneId = 'S1';
    const charName = (charObj && charObj.fields && charObj.fields.name) || '主角';
    const appearance = (charObj && charObj.fields && charObj.fields.appearance) || '';
    const costume = (charObj && charObj.fields && charObj.fields.defaultCostume) || '深灰防水风衣';
    const stageEarly = (charObj && charObj.fields && charObj.fields.stageEarly) || '';
    const wGeo = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.geography) || '雾港夜市';
    const wTone = (assetByType(context, 'world') && assetByType(context, 'world').fields && assetByType(context, 'world').fields.tone) || '潮湿、沉静';
    return [
      { id: randomUUID(), label: '画面 · 雨夜港口' + CTX_REF(context), fields: {
        storyboardId, sceneId,
        prompt: wGeo + '，霓虹倒映在潮湿石板，' + charName + '黑色风衣背影（早期形象），电影感',
        characterRefs: charName + '（' + (typeof stageEarly === 'string' ? stageEarly : '早期') + '）',
        costumeRefs: costume,
        lighting: '冷蓝环境光 + 暖黄路灯晕，潮湿石板上的霓虹倒影',
        composition: '中心构图 + 远景建立，人物占画面 1/3',
        colorPalette: '深蓝、青灰、暖橙点缀',
        aspectRatio: '16:9 电影构图',
        moodBoard: wTone + ' · 潮湿、沉静、克制'
      } },
      { id: randomUUID(), label: '画面 · 摊主特写' + CTX_REF(context), fields: {
        storyboardId, sceneId: 'S1',
        prompt: '摊主面部特写，潮湿皮肤，霓虹侧光，半身像，背景是模糊的玻璃瓶墙',
        characterRefs: '摊主（次要角色，无档案）',
        costumeRefs: '深色旧布衫 + 围裙',
        lighting: '霓虹侧光（青蓝）+ 玻璃瓶反射微光（淡金）',
        composition: '三分法构图，脸部占画面 60%',
        colorPalette: '青灰、淡金、皮肤暖色',
        aspectRatio: '4:3 特写镜头',
        moodBoard: '神秘、克制、城市见证者'
      } }
    ];
  }
  if (step === 'audio') {
    const sb = latestAssetByType(context, 'storyboard');
    const charObj = latestAssetByType(context, 'character');
    const storyboardId = sb ? sb.id : '';
    const sceneId = 'S1';
    const charName = (charObj && charObj.fields && charObj.fields.name) || '林栖';
    const voiceVariants = (charObj && charObj.fields && charObj.fields.voiceVariants) || '平静：低音稳定 / 愤怒：音高提升 / 悲伤：气声多 / 亲密：音量小';
    const baseVoice = (charObj && charObj.fields && charObj.fields.voice) || '中低音';
    return [
      { id: randomUUID(), label: '配音 · 男声旁白' + CTX_REF(context), fields: {
        storyboardId, sceneId,
        characterId: 'narrator',
        text: '雾从海上来，从记忆里来，' + charName + '走进港口旧城。',
        emotion: '沉静、略带感伤',
        voice: 'alloy',
        delivery: '低音稳定，语速缓慢，句尾呼吸平稳',
        duration: '6',
        context: '开篇定调，建立城市与角色的距离感',
        breathCues: '句首吸气、句尾停顿'
      } },
      { id: randomUUID(), label: '配音 · ' + charName + ' · 对白（克制）' + CTX_REF(context), fields: {
        storyboardId, sceneId,
        characterId: charName,
        text: '你忘了什么？',
        emotion: '试探、克制、未说出口的焦虑',
        voice: 'nova',
        delivery: baseVoice + '，音量略低，句尾带停顿；参考音色变化：' + voiceVariants,
        duration: '3',
        context: charName + '向摊主发问，也在问自己',
        breathCues: '句首深呼吸、句尾气短'
      } }
    ];
  }
  if (step === 'idea') {
    return [{ id: randomUUID(), label: vary('创意种子'), fields: { name: (context && context.project && context.project.name) || '未命名故事', idea: (context && context.project && context.project.idea) || '一段故事灵感' } }];
  }
  if (step === 'final') {
    return [{ id: randomUUID(), label: vary('成片方案'), fields: { name: (context && context.project && context.project.name) || '未命名作品', chapters: '所有章节已就绪', visual: '所有视觉资产已生成', audio: '所有配音已生成', note: '可直接在导出菜单合成成片' } }];
  }
  return [{ id: randomUUID(), label: '尚未支持', fields: { step: step, note: '该步骤暂无本地兜底，请重试 AI 生成' } }];
}

module.exports = { generateDrafts, withComputedFields };
