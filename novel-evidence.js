// Evidence IDs select exact source sentences; they never generate story facts.
function evidenceUnits(content) {
  const rows = (content.match(/[^\n。！？]+[。！？]?[”’"]?/gu) || []).map(s => s.trim()).filter(s => /[\p{L}\p{N}]/u.test(s));
  if (!rows.length || rows.length > 500) throw new Error('正文证据句数量不在1–500范围，未截断保存。');
  const sentences=rows.map((text, i) => ({ id: 's' + (i + 1), text }));
  const seen=new Set(rows),paragraphs=[];
  for(const raw of content.split(/\n+/u)){const text=raw.trim();if(text.length<=3000&&!seen.has(text)&&/[\p{L}\p{N}]/u.test(text)){paragraphs.push({id:'p'+(paragraphs.length+1),text});seen.add(text);}}
  if(sentences.length+paragraphs.length>500)throw new Error('正文证据单元超过500项，未截断保存。');
  return [...sentences,...paragraphs];
}
function inventoryRegistry(context) {
  return (context.snapshots?.characters || []).map(c => ({ characterId: c.characterId,
    items: (c.possessions || []).map((name, i) => ({ id: c.characterId + ':' + (i + 1), name })) }));
}
function requiredCharacterIds(context) {
  return [...new Set([...(context.requiredCharacterIds || []),
    ...(context.snapshots?.characters || []).map(c => c.characterId),
    ...(context.chapterPlan?.characterIds || [])])];
}
function extraction(prepared, content) {
  const units = evidenceUnits(content), inventory = inventoryRegistry(prepared.context);
  const str = { type: 'string' }, list = items => ({ type: 'array', items });
  const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  const ids = prepared.context.characterRegistry.map(c => c.assetId), unitIds = units.map(u => u.id);
  const requiredIds = requiredCharacterIds(prepared.context);
  if (requiredIds.some(id => !ids.includes(id))) throw new Error('必需人物不属于当前项目，请整理前章状态与本章计划。');
  const oldIds = (prepared.context.threads || []).map(t => t.id), itemIds = inventory.flatMap(c => c.items.map(i => i.id));
  const evidence = { ...str, enum: unitIds }, evidenceIds = list(evidence);
  const decisions = { ...list(object({ itemId: itemIds.length ? { ...str, enum: itemIds } : str, custody: { ...str, enum: ['kept','transferred','lost','used_up'] }, evidenceId: { type: ['string','null'], enum: [null,...unitIds] } })), maxItems: itemIds.length };
  if (ids.length === 1) decisions.minItems = itemIds.length;
  const character = object({ characterId: { ...str, enum: ids }, emotion: str, goal: str, knownFacts: list(str),
    relationships: ids.length === 1 ? object({}) : { type: 'object', additionalProperties: str },
    inventoryDecisions: decisions, newPossessions: list(object({ name: str, evidenceId: evidence })) });
  const openIds=(prepared.context.threads||[]).filter(t=>t.status!=='resolved').map(t=>t.id);
  const resolvedIds=(prepared.context.threads||[]).filter(t=>t.status==='resolved').map(t=>t.id);
  const update=(ids,decision,resolution,nonempty=false)=>object({id:{...str,enum:ids},resolutionDecision:{type:'string',enum:[decision]},evidenceIds:{...evidenceIds,...(nonempty?{minItems:1}:{})},resolutionEvidenceId:resolution});
  const choices=[];
  if(openIds.length){choices.push(update(openIds,'leave_open',{type:'null'}),update(openIds,'resolve_from_evidence',evidence,true));}
  if(resolvedIds.length)choices.push(update(resolvedIds,'keep_resolved',{type:'null'}));
  const updates={type:'array',items:choices.length?{anyOf:choices}:object({id:str,resolutionDecision:{type:'string',enum:['leave_open','resolve_from_evidence','keep_resolved']},evidenceIds,resolutionEvidenceId:{type:'null'}}),maxItems:oldIds.length,...(prepared.context.chapterPlan.number===prepared.settings?.totalChapters?{minItems:openIds.length}:{})};
  const data = object({ chapterNumber: { type: 'integer', enum: [prepared.context.chapterPlan.number] }, title: str, summary: str,
    scenes: list(str), plotBeats: list(str), snapshots: object({ world: object({ setting: str, time: str, facts: list(str) }),
      chapter: object({ majorEvents: list(str), openQuestions: list(str) }), characters: { ...list(character), minItems: Math.max(1, requiredIds.length), maxItems: ids.length, description: '每位人物最多一次，必须覆盖这些assetId：' + JSON.stringify(requiredIds) } }),
    threadUpdates: updates,
    newThreads: list({anyOf:['open','resolved'].map(status=>object({description:str,status:{...str,enum:[status]},evidenceIds:{...evidenceIds,minItems:1},resolutionEvidenceId:status==='resolved'?evidence:{type:'null'}}))})
  });
  return { units, inventory, schema: { name: 'novel_chapter_delta', strict: ids.length === 1, schema: object({ candidates: { ...list(object({ label: str, data })), minItems: 1, maxItems: 1 } }) } };
}
function discoveryExtraction(prepared, content, characterIds) {
  const config = extraction(prepared, content), str = { type: 'string' };
  const list = items => ({ type: 'array', items });
  const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  if (!Array.isArray(characterIds) || !characterIds.length || new Set(characterIds).size !== characterIds.length || characterIds.some(id => !prepared.context.characterRegistry.some(c => c.assetId === id))) throw new Error('发现提取的人物列表无效或不属于当前项目');
  const evidenceIds = config.units.map(u => u.id), evidence = { ...str, enum: evidenceIds };
  const branches = characterIds.map(id => {
    const itemIds = (config.inventory.find(c => c.characterId === id)?.items || []).map(i => i.id);
    return object({ characterId: { ...str, enum: [id] },
      inventoryDecisions: { ...list(object({ itemId: itemIds.length ? { ...str, enum: itemIds } : str,
        custody: { ...str, enum: ['kept', 'transferred', 'lost', 'used_up'] },
        evidenceId: { type: ['string', 'null'], enum: [null, ...evidenceIds] } })), minItems: itemIds.length, maxItems: itemIds.length },
      newPossessions: list(object({ name: str, evidenceId: evidence })) });
  });
  const newThreads = config.schema.schema.properties.candidates.items.properties.data.properties.newThreads;
  return { units: config.units, inventory: config.inventory.filter(c => characterIds.includes(c.characterId)), characterIds: [...characterIds],
    schema: { name: 'novel_chapter_discovery', strict: true, schema: object({
      inventories: { ...list({ anyOf: branches }), minItems: characterIds.length, maxItems: characterIds.length }, newThreads }) } };
}
module.exports = { evidenceUnits, inventoryRegistry, requiredCharacterIds, extraction, discoveryExtraction };
