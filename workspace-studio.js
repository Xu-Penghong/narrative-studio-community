// Presentation layer only: all persisted writes use the existing project-bound APIs.
const Studio = { projectId: null, view: { kind: 'empty' }, reference: 'outline', buffers: new Map(), focus: false, cancelDialog: null };
const STUDIO_LABELS = { title:'标题',content:'正文',summary:'事件摘要',chapterNumber:'章号',schemaVersion:'资料格式版本',era:'时代',geography:'地理',tone:'基调',conflict:'核心冲突',rules:'规则',rule:'规则内容',explanation:'作用与代价',factions:'势力',name:'名称',role:'定位',appearance:'外貌',voice:'语言风格',personality:'性格',values:'价值观',desires:'渴望',fears:'恐惧',blindSpot:'盲点',nonNegotiable:'底线',sacrifice:'牺牲',startBelief:'起点信念',endBelief:'终点信念',secret:'秘密',backstory:'经历',arc:'人物弧线',arcs:'分卷',units:'单元',chapters:'章节',number:'章号',characterIds:'登场人物',plotPoints:'情节',wordTarget:'目标字数',scenes:'场景',plotBeats:'节拍',snapshots:'章末故事状态',world:'世界状态',chapter:'章节状态',characters:'人物状态',threads:'伏笔',setting:'地点',time:'时间',facts:'事实',majorEvents:'主要事件',openQuestions:'本章问题记录',characterId:'关联人物',emotion:'情绪',goal:'目标',relationships:'关系',id:'编号',description:'描述',status:'状态',plantedChapter:'埋设章',resolvedChapter:'回收章',resolutionEvidence:'回收证据',developments:'发展记录',evidence:'正文证据',knownFacts:'已知事实',possessions:'持有物品',custodyChanges:'物品去向与证据',item:'物品',custody:'去向',wordCount:'字数记录',basics:'人物定位',motivation:'动机',structure:'结构',themes:'主题',motifs:'意象',culturalNotes:'文化资料',foreshadowingSeeds:'伏笔种子',keyLocations:'重要地点',defaultCostume:'常用服装',stageEarly:'前期状态',stageMiddle:'中期状态',stageLate:'后期状态',voiceVariants:'声音变化',abilities:'能力',weaknesses:'弱点',secrets:'秘密',characterArcs:'人物弧线',foreshadowingPlan:'伏笔规划',keyBeats:'关键节拍',foreshadowingPlanted:'埋设伏笔',foreshadowingPaid:'回收伏笔',characterDevelopment:'人物发展',notes:'备注',pacing:'节奏',consistency:'一致性',style:'风格',dialogue:'对白',atmosphere:'氛围',chapterId:'关联章节',sceneId:'关联场景',location:'地点',timeOfDay:'时间',charactersInScene:'登场人物',action:'动作',subtext:'潜台词',cameraNotes:'镜头备注',transitions:'转场',emotionalTone:'情绪',shotNumber:'镜头编号',shotType:'景别',cameraMovement:'运镜',duration:'时长',charactersInShot:'镜中人物',visualPrompt:'画面提示',lighting:'光线',colorPalette:'配色',composition:'构图',audio:'音频',storyboardId:'关联分镜',prompt:'提示词',characterRefs:'人物引用',costumeRefs:'服装引用',aspectRatio:'画幅',moodBoard:'情绪板',text:'文本',delivery:'演绎',context:'上下文',breathCues:'换气提示' };
function studioLabel(key) { return STUDIO_LABELS[key] || key; }
function studioClone(value) { return JSON.parse(JSON.stringify(value)); }
function studioKey(kind, id, projectId = STATE.project?.id) { return projectId + ':' + kind + ':' + id; }
function studioHasUI() { return Boolean($('#studioApp')); }
function studioViewKey() { return 'ns-studio-view:' + STATE.project?.id; }
function studioStoredView() { try { return JSON.parse(sessionStorage.getItem(studioViewKey()) || 'null'); } catch { return null; } }
function studioSetView(view) {
  Studio.view = view;
  try { sessionStorage.setItem(studioViewKey(), JSON.stringify(view)); } catch {}
  studioSync();
  window.scrollTo?.({ top: 0 });
}
function studioFindDraft(view = Studio.view) { return (STATE.drafts[view.step] || []).find(d => d.id === view.id); }
function studioAssetBuffer(asset) {
  const key = studioKey('asset', asset.id), version = asset.revision || asset.updatedAt;
  let buffer = Studio.buffers.get(key);
  if (!buffer || (!buffer.dirty && buffer.version !== version)) {
    buffer = { data: studioClone(asset.fields || {}), version, dirty: false, projectId: STATE.project.id, id: asset.id };
    Studio.buffers.set(key, buffer);
  }
  return buffer;
}
function studioDraftBuffer(draft, step) {
  const key = studioKey('draft', draft.id), signature = JSON.stringify(draft);
  let buffer = Studio.buffers.get(key);
  if (!buffer || (!buffer.dirty && buffer.signature !== signature)) {
    buffer = { data: studioClone(draft.novel ? draft.data : draft.fields), signature, dirty: false, projectId: STATE.project.id, id: draft.id, step, checks: { story: false, threads: false } };
    Studio.buffers.set(key, buffer);
  }
  return buffer;
}
function studioAfterState() {
  const id = STATE.project?.id;
  if (id !== Studio.projectId) {
    Studio.cancelDialog?.(); Studio.projectId = id;
    Studio.historyRows = [];
    Studio.view = studioStoredView() || { kind: 'empty' };
    Studio.reference = 'outline';
  }
  const view = Studio.view;
  if (view.kind === 'asset' && !STATE.assets.some(a => a.id === view.id)) Studio.view = { kind:'empty' };
  if (view.kind === 'draft' && !studioFindDraft(view)) Studio.view = { kind:'empty' };
  if (Studio.view.kind === 'empty') {
    const chapters = STATE.assets.filter(a => a.type === 'chapter');
    const last = chapters.at(-1);
    if (last && STATE.currentStep === 4) Studio.view = { kind:'asset', id:last.id };
  }
}
function studioSelectedAsset() { return Studio.view.kind === 'asset' ? STATE.assets.find(a => a.id === Studio.view.id) : null; }
function studioSelectedNumber() {
  const asset = studioSelectedAsset(), draft = studioFindDraft();
  return asset?.data?.chapterNumber || draft?.data?.chapterNumber || null;
}
function studioSafeToGenerate() {
  const view = Studio.view, key = studioKey(view.kind, view.id), buffer = Studio.buffers.get(key);
  if (buffer?.dirty) { toast('请先保存当前正文或草稿修改，再生成修订。', 'warn'); return false; }
  return true;
}
function studioOpenAsset(asset) {
  if (!asset || !STATE.assets.some(a => a.id === asset.id)) return;
  studioSetView({ kind:'asset', id:asset.id });
}
function studioOpenDraft(index) {
  const draft = STATE.currentOptions?.[index]; if (!draft) return;
  // Legacy candidates have no id; assign only a local view identity, never change the payload.
  const step = STEPS[STATE.currentStep].id;
  if (!draft.id) { studioSetView({ kind:'legacy', index, step }); return; }
  studioSetView({ kind:'draft', id:draft.id, step });
}
function studioRenderOptions(options) {
  const host = $('#candidateShelf'); if (!host) return;
  host.replaceChildren();
  if (!options?.length) return;
  if(Studio.view.kind==='draft'&&!studioFindDraft())Studio.view={kind:'empty'};
  const title = document.createElement('div'); title.className='shelf-heading'; title.textContent='待审阅 · ' + STEPS[STATE.currentStep].label + ' · ' + options.length + ' 个候选'; host.appendChild(title);
  const row = document.createElement('div'); row.className='options-row'; host.appendChild(row);
  const epoch = STATE.epoch;
  options.forEach((option,index) => {
    const button = document.createElement('button'); button.type='button'; button.className='option-card';
    button.innerHTML='<div class="opt-num">候选 '+(index+1)+' · '+(option.novel?'待审阅草稿':'演示 / 旧版候选')+'</div><div class="opt-title">'+escapeHtml(option.label||'未命名候选')+'</div><div class="opt-field">'+escapeHtml(option.fields?.title || option.fields?.name || option.fields?.summary || option.fields?.tone || option.fields?.content?.slice(0,120) || '打开全文、资料与故事状态')+'</div>';
    button.addEventListener('click',()=>{if(epoch===STATE.epoch&&!STATE.busy)studioOpenDraft(index);}); row.appendChild(button);
  });
  studioRenderDirectory();
}
function studioRenderDirectory() {
  $('#bookTitle').textContent=STATE.project?.name||'未命名故事';
  $('#bookIdea').textContent=(STATE.project?.idea||'从一个故事种子开始').slice(0,85);
  const picker=$('#projectPicker'); picker.innerHTML=STATE.projects.map(p=>'<option value="'+escapeHtml(p.id)+'">'+escapeHtml(p.name||'未命名故事')+'</option>').join(''); picker.value=STATE.project?.id||'';
  const host=$('#chapterDirectory'); host.replaceChildren(); const epoch=STATE.epoch;
  const chapters=STATE.assets.filter(a=>a.type==='chapter').sort((a,b)=>(a.data?.chapterNumber||0)-(b.data?.chapterNumber||0));
  function button(title,status,action,active,stale){const b=document.createElement('button');b.className='chapter-item'+(active?' active':'')+(stale?' stale':'');b.setAttribute('aria-current',active?'page':'false');b.innerHTML='<span>'+escapeHtml(title)+'</span><small>'+escapeHtml(status)+'</small>';b.addEventListener('click',()=>{if(epoch===STATE.epoch&&!STATE.busy)action();});host.appendChild(b);}
  const pending=Object.entries(STATE.drafts).flatMap(([step,list])=>(list||[]).filter(d=>d.novel&&step==='chapter').map(d=>({step,d})));
  const outline=STATE.assets.find(a=>a.type==='outline'&&a.data?.arcs);
  if(outline){for(const arc of outline.data.arcs){const heading=document.createElement('div');heading.className='section-label';heading.textContent=arc.title;host.appendChild(heading);for(const unit of arc.units||[]){for(const plan of unit.chapters||[]){const asset=chapters.find(a=>a.data?.chapterNumber===plan.number);if(asset){button(String(plan.number).padStart(2,'0')+'　'+(asset.fields.title||plan.title),asset.stale?'需修订':'已采用 · v'+asset.revision,()=>studioOpenAsset(asset),Studio.view.id===asset.id,asset.stale);}else{button(String(plan.number).padStart(2,'0')+'　'+plan.title,'大纲已就绪',()=>{studioSetView({kind:'plan',number:plan.number});},Studio.view.kind==='plan'&&Studio.view.number===plan.number,false);}}}}}
  for(const asset of chapters.filter(a=>!outline || !a.data?.chapterNumber)){button(asset.fields.title||'未命名章节',asset.stale?'需修订':'已采用',()=>studioOpenAsset(asset),Studio.view.id===asset.id,asset.stale);}
  for(const {step,d} of pending){button('待审阅 · '+(d.data.title||'章节候选'),d.targetId?(d.generation?.operation==='rewrite'?'重写草稿 · 尚未采用':'修订草稿 · 尚未采用'):'新章草稿 · 尚未采用',()=>studioSetView({kind:'draft',id:d.id,step}),Studio.view.id===d.id,false);}
  if(!chapters.length&&!outline&&!pending.length){const p=document.createElement('p');p.className='hint';p.textContent='世界、人物、大纲确认后，从这里开始写章节。';host.appendChild(p);}
}
function studioFormat(value) {
  if(value==null)return '无'; if(typeof value!=='object'){
    const asset=STATE.assets.find(a=>a.id===value);
    if(asset)return asset.fields.name||asset.fields.title||ASSET_LABELS[asset.type];
    return ({open:'未回收',resolved:'已回收',kept:'仍持有或控制',transferred:'已移交',lost:'已遗失',used_up:'已用尽',acquired:'本章取得'})[value]||String(value);
  }
  if(Array.isArray(value))return value.length?value.map(studioFormat).join('\n'):'无';
  return Object.entries(value).map(([k,v])=>studioLabel(k)+'：'+studioFormat(v)).join('\n');
}
function studioChanges(before,after,path='') {
  if(JSON.stringify(before)===JSON.stringify(after))return [];
  if(before&&after&&typeof before==='object'&&typeof after==='object'&&!Array.isArray(before)&&!Array.isArray(after))return [...new Set([...Object.keys(before),...Object.keys(after)])].flatMap(k=>studioChanges(before[k],after[k],path?path+' / '+studioLabel(k):studioLabel(k)));
  return [{path:path||'故事资料',before:studioFormat(before),after:studioFormat(after)}];
}
// Paragraph-level comparison, including repeated paragraphs; never interpret story text as HTML.
function studioParagraphDiff(before,after) {
  const parts=text=>String(text||'').split(/\n+/).filter(p=>p.trim());
  const left=parts(before),right=parts(after);
  function mark(items,other){const counts=new Map();for(const p of other)counts.set(p,(counts.get(p)||0)+1);return items.map(text=>{const count=counts.get(text)||0;if(count)counts.set(text,count-1);return {text,changed:count===0};});}
  return {before:mark(left,right),after:mark(right,left)};
}
function studioManuscriptNotes(data,host){
 const record=data.continuity?.snapshotCommit,delta=data.continuity?.stateChanges;
 const note=document.createElement('p');note.className='hint';note.textContent=record?'已采用的世界、人物、章节快照；原文出处可追溯，仍需留意语义是否准确。':delta?'以下是本章状态变化，确认采用后才合并到故事快照。':'本章尚无增量快照，续写会明确标出覆盖缺口，并保留原文查阅。';host.appendChild(note);
 if(record?.uncovered?.length){const p=document.createElement('p');p.textContent='尚未覆盖的旧章：'+record.uncovered.join('、')+'；未登记不表示不存在。';host.appendChild(p);}
 const snapshots=record?.snapshots||delta;
 if(snapshots)for(const [group,label] of [['world','世界状态'],['characters','人物状态'],['chapter','章节与未解事项']]){
  const details=document.createElement('details'),title=document.createElement('summary');title.textContent=label+' · '+snapshots[group].length+' 项';details.appendChild(title);
  for(const row of snapshots[group]){const p=document.createElement('p');p.style.whiteSpace='pre-wrap';p.textContent=({established:'已发生',reported:'转述',uncertain:'未确定',planned:'计划',open:'待交代',resolved:'已交代'}[row.status]||row.status)+' · '+row.value+'\n依据：'+row.quote;details.appendChild(p);}host.appendChild(details);
 }
 for(const row of data.draftIntroductions||[]){const p=document.createElement('p');p.textContent=({worldFact:'叙事新增',characterClaim:'人物说法',hypothesis:'未证实推测'}[row.kind]||row.kind)+'：'+row.statement;host.appendChild(p);}
 for(const q of data.openQuestions||[]){const p=document.createElement('p');p.textContent='本章未解：'+q;host.appendChild(p);}
}
function studioStoryDirection(bundle,host,adopted=false){
 if(!bundle)return;
 const details=document.createElement('details');details.className='review-details';
 const summary=document.createElement('summary');summary.textContent='故事统筹 · 根据前 '+bundle.throughChapter+' 章调整后续方向';details.appendChild(summary);
 const note=document.createElement('p');note.className='hint';note.textContent=(adopted?'本章采用时已同步更新未来大纲。':'随本章采用同步更新未来大纲，保留已采用正文与过去章节计划。')+'以下是当时的创作方向，不是已发生事实。';details.appendChild(note);
 const reason=document.createElement('p');reason.textContent=bundle.adjustment;details.appendChild(reason);
 if(bundle.closure){
   const items=[['核心疑点',bundle.closure.question],['人物取舍',bundle.closure.choice],['可留白',bundle.closure.leaveOpen.join('、')]];
   for(const [label,value] of items){
     if(!value)continue;
     const row=document.createElement('p');const name=document.createElement('strong');name.textContent=label+' · ';
     row.append(name,document.createTextNode(value));details.appendChild(row);
   }
 }
 if(bundle.continuity){
   const {timeline,deadlines,promises}=bundle.continuity;
   const rows=[...(timeline?[['已发生的时间',timeline,timeline.time]]:[]),
     ...deadlines.map(row=>['待处理时限',row,[row.commitment,row.agreedAt&&'约定于 '+row.agreedAt,'到期 '+row.dueAt].filter(Boolean).join(' · ')]),
     ...promises.map(row=>['待交代的核心承诺',row,row.promise])];
   for(const [label,row,value] of rows){
     const box=document.createElement('div');box.className='reference-note';const title=document.createElement('strong');title.textContent=label+' · 第'+row.chapterNumber+'章';
     const text=document.createElement('p');text.textContent=value;const quote=document.createElement('blockquote');quote.textContent=row.quote;box.append(title,text,quote);details.appendChild(box);
   }
 }
 for(const row of bundle.progress||[]){const box=document.createElement('div');box.className='reference-note';const change=document.createElement('strong');change.textContent='第'+row.chapterNumber+'章 · '+row.change;const quote=document.createElement('blockquote');quote.textContent=row.quote;box.append(change,quote);details.appendChild(box);}
 const future=document.createElement('p');future.style.whiteSpace='pre-wrap';future.textContent=(bundle.outline?.data?.arcs||[]).flatMap(a=>a.units.flatMap(u=>u.chapters)).filter(c=>c.number>bundle.throughChapter).map(c=>'第'+c.number+'章　'+c.title+'\n'+c.goal+'\n'+c.plotPoints.join('\n')).join('\n\n');details.appendChild(future);host.appendChild(details);
}
function studioRenderReference() {
  const host=$('#referenceContent'),view=Studio.view,draft=studioFindDraft(),target=draft?.targetId?STATE.assets.find(a=>a.id===draft.targetId):null;
  host.replaceChildren();$('#referenceTitle').textContent=view.kind==='draft'?'修订影响与参考':'本章参考';
  function note(title,text){const el=document.createElement('div');el.className='reference-note';const strong=document.createElement('strong');strong.textContent=title;const p=document.createElement('p');p.textContent=text;el.append(strong,p);host.appendChild(el);}
  if(Array.isArray(draft?.data?.threads)){const open=draft.data.threads.filter(t=>t.status==='open');note('尚未回收伏笔 · '+open.length+' 项',open.map(t=>t.description||t.id).join('\n')||'当前伏笔表没有未回收项。');}
  if(draft?.data?.snapshots){const changes=studioChanges(target?.data?.snapshots,draft.data.snapshots);if(changes.length)for(const change of changes)note(change.path,(target?'原稿：'+change.before+'\n修订：':'候选：')+change.after);else note('章末故事状态','与当前正式稿相同。');
    note('后文复核',STATE.assets.filter(a=>a.type==='chapter'&&a.data?.chapterNumber>draft.data.chapterNumber).sort((a,b)=>a.data.chapterNumber-b.data.chapterNumber).map(a=>'第'+a.data.chapterNumber+'章：采用后需依序复核').join('\n')||'尚无后文章节。');
  }
  if(Studio.reference==='state'){
    const data=draft?.data||studioSelectedAsset()?.data;if(data?.schemaVersion===3)studioManuscriptNotes(data,host);else if(data?.schemaVersion===2)studioEventState(data,host);else if(data?.snapshots)note('章末故事状态',studioFormat(data.snapshots));else note('暂无当前章节状态','先打开章节或候选。');
  }else if(Studio.reference==='threads'&&(draft?.data?.schemaVersion===3||studioSelectedAsset()?.data?.schemaVersion===3)){
    studioManuscriptNotes(draft?.data||studioSelectedAsset().data,host);
  }else if(Studio.reference==='threads'){
    const number=studioSelectedNumber();const previous=STATE.assets.filter(a=>a.type==='chapter'&&(a.data?.snapshots||a.data?.storyState)&&!a.stale&&(!number||a.data.chapterNumber<=number)).sort((a,b)=>a.data.chapterNumber-b.data.chapterNumber).at(-1);
    const threads=draft?.data?.threads||previous?.data?.threads||[]; if(!threads.length)note('暂无有效伏笔表','先确认章节草稿及章末故事状态。');
    threads.forEach(t=>note(t.description||t.id,(t.status==='resolved'?'已回收':'未回收')+' · 埋设章 '+t.plantedChapter+(t.resolvedChapter?' · 回收章 '+t.resolvedChapter:'')));
  }else if(Studio.reference==='character'){
    const people=STATE.assets.filter(a=>a.type==='character');if(!people.length)note('人物资料','采用人物候选后，在此查阅。');people.forEach(a=>note((a.fields.name||'人物')+(a.stale?' · 需复核':''),studioFormat(a.data||a.fields)));
  }else{
    const outline=STATE.assets.find(a=>a.type==='outline');if(outline){const number=studioSelectedNumber()||Studio.view.number;const data=draft?.storyDirection?.outline?.data||outline.data;const plans=data?.arcs?.flatMap(a=>a.units.flatMap(u=>u.chapters))||[];const plan=plans.find(p=>p.number===number);note(draft?.storyDirection?'故事统筹提案 · 采用本章时更新':outline.stale?'大纲 · 需重建':'章节计划',studioFormat(plan||data||outline.fields));}else note('章节计划','先与助手确认世界、人物和分层大纲。');
  }
  $$('[data-reference]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.reference===Studio.reference)));
}
function studioFieldEditor(value,container,onChange,path=[],omit=new Set()) {
  for(const key of Object.keys(value||{})){
    if(!path.length&&omit.has(key))continue;
    const item=value[key],label=studioLabel(key);
    if(item&&typeof item==='object'){
      const details=document.createElement('details');details.open=path.length<1&&!['snapshots','threads','arcs'].includes(key);const summary=document.createElement('summary');summary.textContent=label+(Array.isArray(item)?' · '+item.length+' 项':'');details.appendChild(summary);container.appendChild(details);
      studioFieldEditor(item,details,onChange,[...path,key]);continue;
    }
    const wrapper=document.createElement('label');wrapper.textContent=/^\d+$/.test(key)?'第 '+(Number(key)+1)+' 项':label;
    const linkedPerson=key==='characterId'||path.includes('characterIds');
    const input=document.createElement(linkedPerson?'select':typeof item==='number'||item===null?'input':'textarea');
    if(linkedPerson){const ids=STATE.assets.filter(a=>a.type==='character');if(!ids.some(a=>a.id===item)){const o=document.createElement('option');o.value=item;o.textContent=String(item);input.appendChild(o);}for(const a of ids){const o=document.createElement('option');o.value=a.id;o.textContent=a.fields.name||a.id;input.appendChild(o);}}
    if(typeof item==='number'||item===null)input.type='number';
    if(typeof item==='boolean'){input.type='text';}
    input.value=item==null?'':String(item);input.dataset.path=[...path,key].join('.');
    input.addEventListener('input',()=>{value[key]=typeof item==='number'||item===null?(input.value===''?null:Number(input.value)):typeof item==='boolean'?input.value==='true':input.value;onChange();});wrapper.appendChild(input);container.appendChild(wrapper);
  }
}
function studioRenderManuscript(asset) {
  const buffer=studioAssetBuffer(asset);$('#emptyEditor').hidden=true;$('#manuscriptEditor').hidden=false;
  $('#paperKicker').textContent=(asset.data?.chapterNumber?'第 '+asset.data.chapterNumber+' 章':'旧版章节')+' / 正式书稿';
  $('#manuscriptTitle').value=buffer.data.title||'';$('#manuscriptBody').value=buffer.data.content||'';
  const meta=$('#manuscriptMeta');meta.replaceChildren();if(buffer.data.schemaVersion===3)studioManuscriptNotes(buffer.data,meta);else studioFieldEditor(buffer.data,meta,()=>{buffer.dirty=true;$('#manuscriptNotice').textContent='章节资料有未保存修改。';},[],new Set(['title','content']));
  studioStoryDirection(asset.storyDirection,meta,true);
  $('#paperStatus').textContent=asset.stale?'需修订 · 保存正文后请重建故事状态':'已采用 · v'+(asset.revision||asset.versions?.length||1);
  $('#reviseManuscriptBtn').textContent=STATE.chapterEngine==='writing'?'局部修订':'生成本章修订稿';
  if($('#rewriteManuscriptBtn'))$('#rewriteManuscriptBtn').hidden=STATE.chapterEngine!=='writing';
  $('#manuscriptNotice').textContent=buffer.dirty?'有未保存修改 · 切换章节或项目后仍保留在本标签页':asset.stale?'本章和后文章节需复核；修订采用前不可继续写作。':'手动改稿会使故事状态与后文章节失效。';studioCount();
}
function studioCount() { const body=$('#manuscriptBody');if(body&&!$('#manuscriptEditor').hidden)$('#studioCount').textContent=body.value.replace(/\s/g,'').length.toLocaleString()+' 字';else $('#studioCount').textContent=''; }
function studioRenderAsset(asset) {
  if(asset.type==='chapter'){studioRenderManuscript(asset);return;}
  $('#emptyEditor').hidden=true;$('#paperStatus').textContent=(asset.stale?'需复核 · ':'正式资料 · ')+(ASSET_LABELS[asset.type]||asset.type);
  $('#paperKicker').textContent=ASSET_LABELS[asset.type]||asset.type;
  const host=$('#assetEditorHost'),buffer=studioAssetBuffer(asset),card=document.createElement('div');card.className='asset-card';
  const h=document.createElement('h2');h.textContent=asset.fields.title||asset.fields.name||ASSET_LABELS[asset.type];card.appendChild(h);
  const fields=document.createElement('div');fields.className='structured-fields';studioFieldEditor(buffer.data,fields,()=>{buffer.dirty=true;});card.appendChild(fields);
  const actions=document.createElement('div');actions.className='asset-card-actions';card.appendChild(actions);
  function action(text,fn,primary=false){const b=document.createElement('button');b.className='b'+(primary?' b-primary':'');b.textContent=text;b.addEventListener('click',fn);actions.appendChild(b);}
  action('保存资料修改',()=>studioSaveAsset(asset.id),true);action('历史版本',()=>studioHistory(asset));
  if(asset.data&&['world','character','outline'].includes(asset.type))action('根据修改重建创作资料',()=>{if(studioSafeToGenerate())novelNavigate(asset.type,asset.id);});host.appendChild(card);
}
function studioEventState(data,host){
 const state=data.storyState,heading=document.createElement('h3');heading.textContent='章末已记录状态';host.appendChild(heading);
 if(!state){const p=document.createElement('p');p.className='hint';p.textContent='正文已修改或尚未对齐，重核后再确认状态。';host.appendChild(p);return;}
 const person=id=>state.characters.find(p=>p.id===id)?.name||'未知',place=id=>state.locations.find(p=>p.id===id)?.name||'未记录',fact=id=>state.facts.find(f=>f.id===id),note=(title,text)=>{const box=document.createElement('div');box.className='reference-note';const strong=document.createElement('strong');strong.textContent=title;const p=document.createElement('p');p.style.whiteSpace='pre-wrap';p.style.overflowWrap='anywhere';p.textContent=text;box.append(strong,p);host.appendChild(box);};
 for(const p of state.characters){const mind=data.characterStates?.find(row=>row.characterId===p.id);note(p.name,(p.destinationId?'途中 → '+place(p.destinationId):place(p.locationId))+(mind?'\n情绪 / 态度：'+(mind.emotion||'未记录')+'\n当前目标：'+(mind.goal||'未记录')+Object.entries(mind.relationships||{}).map(([id,text])=>'\n对'+person(id)+'的认知：'+text).join(''):'')+'\n已记录知情：'+(p.knownFactIds.map(id=>{const f=fact(id);return f.text+'（'+({claim:'未核实说法',hypothesis:'猜测',verified:'已确认事实'})[f.kind]+'）';}).join('；')||'尚无记录；不代表人物一无所知'));}
 for(const o of state.objects)note(o.name,'保管：'+(o.custody.status==='known'?person(o.custody.characterId):({unknown:'未知',unassigned:'未指定保管人',lost:'已遗失'})[o.custody.status])+' · 位置：'+(o.placement.kind==='carried'?person(o.placement.characterId)+'随身':o.placement.kind==='stored'?place(o.placement.locationId):'未知'));
 if(data.threads?.length)for(const t of data.threads)note(t.description,(t.status==='resolved'?'已回收 · 第'+t.resolvedChapter+'章':'未回收 · 第'+t.plantedChapter+'章埋设')+'\n'+(t.resolutionEvidence||t.developments?.at(-1)?.evidence||''));
}
function studioWritingDescription(generation) {
  const mode = generation.operation === 'revise' ? '局部修订' :
    generation.writingMode === 'choice' ? '人物选择驱动（试验）' : '经典 · ' + (generation.planning ? '轻计划' : '直接写作');
  const length = generation.sceneCount ? ' · ' + generation.sceneCount + ' 场' : '';
  return mode + length + ' · 已记录 ' + (generation.actualModelCalls ?? generation.modelCalls) +
    ' 次调用。采用后，后续章节可参考全文。新增说明不会自动变成人物知情。';
}

function studioChoiceTrail(generation, host) {
  const rows = generation?.choiceTrail;
  if (generation?.writingMode !== 'choice' || !Array.isArray(rows) || !rows.length) return null;
  const details = document.createElement('details');
  details.className = 'review-details choice-trail';
  const summary = document.createElement('summary');
  summary.textContent = '逐场核对人物选择与后果 · ' + rows.length + ' 场';
  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent = '选择与后果摘自草稿，后续问题仅供参考。修改正文后，原摘录会隐藏。';
  details.append(summary, note);
  rows.forEach((row, index) => {
    const scene = document.createElement('section');
    scene.className = 'reference-note';
    const heading = document.createElement('strong');
    heading.textContent = '第 ' + (index + 1) + ' 场';
    const list = document.createElement('dl');
    for (const [label, value] of [['选择', row.decision], ['后果', row.consequence], ['后续问题', row.nextScene ?? '本章收束']]) {
      const term = document.createElement('dt'), text = document.createElement('dd');
      term.textContent = label;
      text.textContent = value;
      list.append(term, text);
    }
    scene.append(heading, list);
    details.appendChild(scene);
  });
  host.appendChild(details);
  return details;
}

function studioRenderReview(draft,step,legacyIndex) {
  const view=Studio.view,buffer=draft.novel?studioDraftBuffer(draft,step):{data:studioClone(draft.fields||{}),dirty:false,checks:{}},isChapter=step==='chapter'&&draft.novel;
  const target=STATE.assets.find(a=>a.id===draft.targetId),host=$('#reviewView');
  host.innerHTML='<div class="review-header"><div><div class="paper-kicker">'+escapeHtml(ASSET_LABELS[step]||step)+' / '+(target?'修订审阅':'候选审阅')+'</div><h1>'+escapeHtml(draft.data?.title||draft.data?.name||draft.label||'审阅与修改')+'</h1></div><button class="b b-sm" id="reviewBackBtn">返回书写</button></div><p class="hint">'+escapeHtml(draft.label||'候选')+' · 尚未采用</p><div class="review-warning">'+(target?'原稿保留在左侧。采用修订后，后文章节仍须依序复核。':'首次候选尚无正式原稿；只有确认采用才会更新正式资料。')+'</div><div id="reviewFields"></div><div class="studio-status" id="reviewSaveStatus" aria-live="polite"></div><div class="review-actions"><button class="b" id="reviewSaveBtn">保存草稿修改</button><button class="b b-primary" id="reviewAcceptBtn">'+(target?'采用本章修订':'确认采用')+'</button><button class="b b-ghost" id="reviewRejectBtn">放弃此候选</button></div>';
  const fields=host.querySelector('#reviewFields');
  studioStoryDirection(draft.storyDirection,fields);
  if(draft.novel){const status=document.createElement('p');status.className='hint';const generation=draft.generation;status.textContent=generation?.pipeline==='chapter-writing'?studioWritingDescription(generation):generation?.pipeline==='events-first'?'按事件推进 · 模型调用 '+(generation.actualModelCalls??generation.modelCalls)+' 次 · '+(draft.data.workflow.status==='ready'?'关键事件已与正文对齐，等待你的审阅采用。':'尚有分歧，请保留正文重核或生成修订稿。'):(generation?(generation.pipeline==='prose-then-state'?(generation.reusedDraftId?'保留原正文':'正文生成 '+generation.proseGenerations+' 轮')+' · 状态提取 '+(generation.metadataGenerations??generation.attempts)+' 次':'生成 '+generation.attempts+' 轮')+' · 模型调用 '+(generation.actualModelCalls??generation.modelCalls)+' 次'+(generation.transportRetries?' · 网络重试 '+generation.transportRetries+' 次':'')+' · 自动归一化 '+generation.normalizations.length+' 项。 ':'')+(draft.review?.stateCustody?.status==='passed'?'人物持有物与伏笔已专项核对。 ':'')+(draft.review?.consistency?.status==='passed'?'已通过模型一致性核对，仍需人工审阅。':'一致性结论未核验或草稿已编辑，需重新审阅。');fields.appendChild(status);for(const warning of draft.review?.warnings||[]){const p=document.createElement('p');p.className='review-warning';p.textContent=warning;fields.appendChild(p);}}
  if(draft.generation?.localRepairs?.length){const p=document.createElement('p');p.className='local-repair-result';const rows=draft.generation.localRepairs;p.textContent='局部修复记录 · '+rows.map(r=>r.scope==='threads'?'指定伏笔 '+r.threadIds.length+' 项':({summary:'摘要',state:'人物与世界状态'}[r.scope]||r.scope)+' '+r.changedPaths.length+' 处文字变动').join(' / ')+' · 正文保持不变';fields.appendChild(p);}
  function changed(){buffer.dirty=true;host.querySelector('#reviewSaveStatus').textContent='草稿有未保存修改，请先保存再采用。';}
  if(isChapter){
    const columns=document.createElement('div');columns.className='review-columns';
    const original=document.createElement('section'),revised=document.createElement('section');original.innerHTML='<h2>原稿 · '+(target?'v'+target.revision:'尚无正式稿')+'</h2>';const old=document.createElement('div');old.className='original-text';old.textContent=target?.fields.content||'这是一篇新章草稿。采用前，正文与故事状态都不会进入正式书稿。';original.appendChild(old);
    const draftHeading=document.createElement('h2');
    const operation=draft.generation?.operation;
    draftHeading.textContent=(operation==='rewrite'?'重写稿':operation==='revise'||target?'修订稿':'新章草稿')+' · 可编辑';
    revised.appendChild(draftHeading);
    const titleLabel=document.createElement('label');titleLabel.className='hint';titleLabel.textContent='草稿标题';const title=document.createElement('input');title.className='paper-title';title.value=buffer.data.title;titleLabel.appendChild(title);revised.appendChild(titleLabel);
    const contentLabel=document.createElement('label');contentLabel.className='hint';contentLabel.textContent='草稿正文';const content=document.createElement('textarea');content.className='review-input';content.value=buffer.data.content;content.spellcheck=false;contentLabel.appendChild(content);revised.appendChild(contentLabel);
    if(target)columns.append(original);else columns.classList.add('review-single');columns.append(revised);fields.appendChild(columns);
    const trail = studioChoiceTrail(draft.generation, fields);
    if (trail) trail.hidden = buffer.data.content !== draft.data.content;
    const diffDetails=document.createElement('details');diffDetails.className='review-details';const diffSummary=document.createElement('summary');diffDetails.appendChild(diffSummary);const diffBody=document.createElement('div');diffBody.className='review-columns';diffDetails.appendChild(diffBody);fields.appendChild(diffDetails);
    function updateDiff(){const diff=studioParagraphDiff(target?.fields.content,buffer.data.content);const removed=diff.before.filter(p=>p.changed),added=diff.after.filter(p=>p.changed);diffSummary.textContent='正文段落对照 · '+removed.length+' 段移除或改写 / '+added.length+' 段新增或改写';diffBody.replaceChildren();for(const [name,rows] of [['原稿改动段落',removed],['修订改动段落',added]]){const section=document.createElement('section');const h=document.createElement('h3');h.textContent=name;section.appendChild(h);const body=document.createElement('div');body.className='original-text';for(const row of rows){const p=document.createElement('p'),mark=document.createElement('mark');mark.textContent=row.text;p.appendChild(mark);body.appendChild(p);}if(!rows.length)body.textContent='没有改动段落。';section.appendChild(body);diffBody.appendChild(section);}}
    updateDiff();title.addEventListener('input',()=>{buffer.data.title=title.value;changed();});content.addEventListener('input',()=>{
      buffer.data.content = content.value;
      if (trail) trail.hidden = buffer.data.content !== draft.data.content;
      changed();updateDiff();
    });
  }
  const details=document.createElement('details');details.className='review-details';details.open=!isChapter;const summary=document.createElement('summary');summary.textContent=draft.data?.schemaVersion===3?'续写依据与能力范围':isChapter?'共同核对摘要、故事状态与伏笔':'完整创作资料 · 可编辑';details.appendChild(summary);
  const form=document.createElement('div');form.className='structured-fields';if(draft.data?.schemaVersion===3){studioManuscriptNotes(draft.data,form);}else if(draft.data?.schemaVersion===2){const editable={summary:buffer.data.summary};studioFieldEditor(editable,form,()=>{buffer.data.summary=editable.summary;changed();});studioEventState(draft.data,form);}else studioFieldEditor(buffer.data,form,changed,[],isChapter?new Set(['title','content']):new Set());details.appendChild(form);fields.appendChild(details);
  if(isChapter){const checks=document.createElement('div');checks.className='review-checks';for(const [key,text] of [['story',draft.data?.schemaVersion===3?'我已阅读正文，核对人物言行和前文衔接':'我已核对正文、摘要与人物状态'],['threads','我已核对伏笔与后文影响']]){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.checked=buffer.checks[key];input.addEventListener('change',()=>buffer.checks[key]=input.checked);label.append(input,document.createTextNode(text));checks.appendChild(label);}fields.appendChild(checks);}
  if(buffer.dirty)host.querySelector('#reviewSaveStatus').textContent='草稿有未保存修改，请先保存再采用。';
  host.querySelector('#reviewBackBtn').addEventListener('click',()=>{studioSetView(target?{kind:'asset',id:target.id}:{kind:'empty'});});
  host.querySelector('#reviewSaveBtn').hidden=!draft.novel;
  host.querySelector('#reviewSaveBtn').addEventListener('click',()=>studioSaveDraft(draft,step,buffer));
  if(draft.novel&&isChapter&&draft.data?.schemaVersion!==3){const recheck=document.createElement('button');recheck.id='reviewRecheckBtn';recheck.className='b';recheck.textContent='保留正文，重核状态';recheck.title=draft.data?.schemaVersion===2?'按原事件方案核对固定正文与伏笔':'保留已保存正文，重新提取并核对摘要、人物状态和伏笔';recheck.addEventListener('click',()=>studioRecheckDraft(draft,buffer));host.querySelector('.review-actions').appendChild(recheck);}
  if(draft.novel&&isChapter&&draft.data?.schemaVersion!==3){
    const box=document.createElement('div');box.className='local-repair-controls';
    const label=document.createElement('label');label.textContent='只修复 ';const select=document.createElement('select');select.id='localRepairScope';select.setAttribute('aria-label','局部修复范围');
    for(const[value,text]of [['summary','摘要'],['state',draft.data?.schemaVersion===2?'事件状态核对':'人物与世界状态'],['threads',draft.data?.schemaVersion===2?'伏笔证据核对':'旧伏笔证据']]){const o=document.createElement('option');o.value=value;o.textContent=text;select.appendChild(o);}label.appendChild(select);box.appendChild(label);
    const request=document.createElement('input');request.id='localRepairNote';request.type='text';request.placeholder='修复 / 重核关注点（可选）';request.setAttribute('aria-label','修复与重核关注点');request.setAttribute('aria-describedby','localRepairNoteHint');box.appendChild(request);
    const repair=document.createElement('button');repair.className='b';repair.id='localRepairBtn';repair.textContent='开始局部修复';repair.title='固定正文，仅修改所选范围，核查通过后保存为新待审稿';repair.addEventListener('click',()=>studioLocalRepair(draft,buffer,select.value,request.value));box.appendChild(repair);
    const hint=document.createElement('p');hint.id='localRepairNoteHint';hint.className='hint';hint.style.flexBasis='100%';hint.textContent='局部修复与保留正文重核共用此关注点，均以已保存正文和已确认资料为依据。';box.appendChild(hint);host.insertBefore(box,host.querySelector('.review-actions'));
  }
  host.querySelector('#reviewAcceptBtn').addEventListener('click',()=>studioAcceptDraft(draft,step,buffer,isChapter,legacyIndex));
  if(draft.data?.schemaVersion===2&&draft.data.workflow.status!=='ready')host.querySelector('#reviewAcceptBtn').disabled=true;
  host.querySelector('#reviewRejectBtn').textContent='记录不采用';
  host.querySelector('#reviewRejectBtn').addEventListener('click',()=>studioRejectDraft(draft,step,legacyIndex));
}
async function studioRecheckDraft(draft,buffer){
  if(STATE.busy)return;if(buffer.dirty){toast('请先保存草稿修改，再重核状态。','warn');return;}
  const note=$('#localRepairNote')?.value.trim()||undefined,epoch=STATE.epoch,pid=STATE.project.id;setBusy(true);
  $('#reviewSaveStatus').textContent='正在保留正文，重新提取并核对人物状态与伏笔…';
  try{const result=await novelRun({step:'chapter',assetId:draft.targetId||undefined,reextractDraftId:draft.id,note},pid);if(epoch!==STATE.epoch)return;await loadState();if(epoch!==STATE.epoch)return;Studio.view={kind:'draft',step:'chapter',id:result.drafts[0].id};renderAll();$('#reviewSaveStatus').textContent='已保留正文并完成状态重核，请审阅。';appendMessage('ai','已保留正文并重新提取、核对状态与伏笔，请审阅。');}
  catch(e){if(epoch===STATE.epoch){$('#reviewSaveStatus').textContent='重核失败，原候选保留：'+e.message;appendMessage('ai','状态重核失败，原候选未替换：'+escapeHtml(e.message));toast(e.message,'err');}}
  finally{if(epoch===STATE.epoch)setBusy(false);}
}
async function studioSaveDraft(draft,step,buffer) {
  if(STATE.busy)return;const epoch=STATE.epoch,pid=STATE.project.id;setBusy(true);
  try{const result=await apiPost('/api/novel/draft',{step,id:draft.id,data:buffer.data},pid);buffer.data=studioClone(result.data);buffer.dirty=false;buffer.signature=JSON.stringify(result);
    if(epoch!==STATE.epoch)return;STATE.drafts[step]=STATE.drafts[step].map(d=>d.id===draft.id?result:d);if(STEPS[STATE.currentStep].id===step)STATE.currentOptions=STATE.drafts[step];studioRenderOptions(STATE.currentOptions);studioSync();$('#reviewSaveStatus').textContent='草稿修改已保存，正式故事状态尚未更新。';
  }catch(error){if(epoch===STATE.epoch)toast(error.message,'err');}finally{if(epoch===STATE.epoch)setBusy(false);}
}
async function studioAcceptDraft(draft,step,buffer,isChapter,legacyIndex) {
  if(STATE.busy)return;
  const stored=draft.novel?(STATE.drafts[step]||[]).find(d=>d.id===draft.id):STATE.currentOptions?.[legacyIndex];
  if(!stored){toast('候选已更新，请重新打开。','warn');return;}
  if(draft.novel&&(buffer.dirty||JSON.stringify(buffer.data)!==JSON.stringify(stored.data))){toast('请先保存草稿修改，再确认采用。','warn');return;}
  if(isChapter&&(!buffer.checks.story||!buffer.checks.threads)){toast('请先核对正文、故事状态和伏笔，再勾选审阅项。','warn');return;}
  const pid=STATE.project.id,epoch=STATE.epoch;setBusy(true);
  try{const result=await apiPost('/api/wizard/accept',{step,draft:draft.novel?stored:{...stored,fields:buffer.data}},pid);
    Studio.buffers.delete(studioKey('draft',draft.id,pid));if(epoch!==STATE.epoch)return;
    appendMessage('ai','已采用'+(isChapter?'本章':'创作资料')+'，正式资料已更新。');await conversationQueue;await loadState();if(epoch!==STATE.epoch)return;
    Studio.view=isChapter?{kind:'asset',id:result.id}:{kind:'empty'};renderAll();setBusy(false);
    if(isChapter)toast('本章已采用。可主动续写，或依序修订后文章节。','ok');else await promptForNextStep({automatic:step!=='character'});
  }catch(error){if(epoch===STATE.epoch)toast('采用失败：'+error.message,'err');}finally{if(epoch===STATE.epoch)setBusy(false);}
}
async function studioRejectDraft(draft,step,index) {
  if(STATE.busy)return;const epoch=STATE.epoch,pid=STATE.project.id;const optionIndex=draft.id?(STATE.drafts[step]||[]).findIndex(d=>d.id===draft.id):index;if(optionIndex<0)return;
  setBusy(true);try{await apiPost('/api/wizard/reject',{step,optionIndex},pid);if(epoch!==STATE.epoch)return;Studio.buffers.delete(studioKey('draft',draft.id,pid));await loadState();if(epoch!==STATE.epoch)return;Studio.view={kind:'empty'};renderAll();toast('已记录不采用的方向；可重新生成。');}catch(e){if(epoch===STATE.epoch)toast(e.message,'err');}finally{if(epoch===STATE.epoch)setBusy(false);}
}
async function studioSaveAsset(id) {
  if(STATE.busy)return;const asset=STATE.assets.find(a=>a.id===id);if(!asset)return;
  const buffer=studioAssetBuffer(asset),pid=STATE.project.id,epoch=STATE.epoch;
  if(buffer.version!==(asset.revision||asset.updatedAt)){toast('正式资料已变化，请保留修改文本并重新打开最新版本。','warn');return;}
  if(!buffer.dirty){toast('没有需要保存的修改。');return;}
  setBusy(true);try{const result=await apiPost('/api/wizard/asset',{type:asset.type,fields:buffer.data,assetId:id,changeNote:'书写工作台手动编辑'},pid);
    buffer.dirty=false;Studio.buffers.delete(studioKey('asset',id,pid));if(epoch!==STATE.epoch)return;await loadState();if(epoch!==STATE.epoch)return;Studio.view={kind:'asset',id:result.id};renderAll();$('#manuscriptNotice').textContent='已保存。本章与后文章节需修订，以更新故事状态。';toast('正文修改已保存。','ok');
  }catch(e){if(epoch===STATE.epoch)toast(e.message,'err');}finally{if(epoch===STATE.epoch)setBusy(false);}
}
function studioSync() {
  if(!studioHasUI())return;
  studioRenderDirectory();const host=$('#assetEditorHost');host.replaceChildren();$('#manuscriptEditor').hidden=true;$('#emptyEditor').hidden=false;
  $('#writingView').hidden=false;$('#reviewView').hidden=true;$('#historyView').hidden=true;$('#paperKicker').textContent='你的故事，你来决定';$('#studioCount').textContent='';
  const view=Studio.view,asset=studioSelectedAsset();
  $('#candidateShelf').hidden=view.kind==='draft'&&(STATE.drafts[view.step]||[]).length===1;
  const area=asset?asset.type:(view.kind==='film'?'polish':view.step||STEPS[STATE.currentStep].id);
  $('#bookAreaBtn').setAttribute('aria-pressed',String(!['world','character','outline'].includes(area)&&STEPS.findIndex(s=>s.id===area)<5));
  $('#settingAreaBtn').setAttribute('aria-pressed',String(['world','character','outline'].includes(area)));$('#filmAreaBtn').setAttribute('aria-pressed',String(STEPS.findIndex(s=>s.id===area)>=5));
  if(asset)studioRenderAsset(asset);
  else if(view.kind==='draft'&&studioFindDraft()){const draft=studioFindDraft();$('#writingView').hidden=true;$('#reviewView').hidden=false;$('#paperStatus').textContent='待审阅草稿 · 尚未采用';studioRenderReview(draft,view.step);}
  else if(view.kind==='legacy'&&STATE.currentOptions?.[view.index]){$('#writingView').hidden=true;$('#reviewView').hidden=false;studioRenderReview(STATE.currentOptions[view.index],view.step,view.index);}
  else if(view.kind==='history'){studioRenderHistory(view);}
  else if(view.kind==='film'){
    $('#emptyEditor').hidden=true;$('#paperStatus').textContent='影视改编 · 主动进入';$('#paperKicker').textContent='从书稿到银幕';
    const h=document.createElement('h1');h.textContent='为故事，选择下一种表达。';host.appendChild(h);const p=document.createElement('p');p.className='hint';p.textContent='小说正文与影视资产分别保存。可从精修开始，或打开已有剧本、分镜与媒体资料。';host.appendChild(p);
    const start=document.createElement('button');start.className='b b-primary';start.textContent='开始精修';start.disabled=STATE.busy;start.addEventListener('click',()=>novelNavigate('polish'));host.appendChild(start);
    for(const step of STEPS.slice(5)){const section=document.createElement('section');section.className='reference-note';const title=document.createElement('h2');title.textContent=step.label;section.appendChild(title);const assets=STATE.assets.filter(a=>a.type===step.id);if(!assets.length){const hint=document.createElement('p');hint.className='hint';hint.textContent='尚无'+step.label+'资产，可从完整创作流程继续。';section.appendChild(hint);}for(const a of assets){const b=document.createElement('button');b.className='b b-sm';b.textContent=a.fields.title||a.fields.name||a.summary||step.label;b.addEventListener('click',()=>studioOpenAsset(a));section.appendChild(b);}host.appendChild(section);}
    const link=document.createElement('a');link.className='b';link.href='/timeline.html';link.textContent='打开影视时间线';host.appendChild(link);
  }
  else{const step=STEPS[STATE.currentStep];$('#paperStatus').textContent='当前创作：'+step.label;$('#emptyEditor').querySelector('h1').textContent=view.kind==='plan'?'第 '+view.number+' 章，准备开始。':STATE.project?.idea?'让故事逐渐成形。':'把故事写在这里。';$('#startStepBtn').textContent=STATE.project?.idea?'生成'+step.label+'候选':'写下故事灵感';}
  $$('a[href^="/timeline.html"]').forEach(a=>{a.href='/timeline.html?projectId='+encodeURIComponent(STATE.project.id);});
  studioRenderReference();studioSetBusy(STATE.busy);
}
function studioSetBusy(value) {
  if(!studioHasUI())return;
  // Selection remains available during a request; its result is guarded by project epoch.
  for(const id of ['saveManuscriptBtn','reviseManuscriptBtn','rewriteManuscriptBtn','reviewSaveBtn','reviewRecheckBtn','localRepairBtn','reviewAcceptBtn','reviewRejectBtn','novelSettingsBtn','novelContinueBtn','novelCharacterBtn','novelFilmBtn','startStepBtn']){const button=$('#'+id);if(button)button.disabled=value;}
}
function studioAsk(title,text) {
  Studio.cancelDialog?.();return new Promise(resolve=>{const dialog=$('#studioDialog');$('#dialogTitle').textContent=title;$('#dialogText').textContent=text;
    function done(value){dialog.close();$('#dialogConfirm').onclick=null;$('#dialogCancel').onclick=null;dialog.oncancel=null;Studio.cancelDialog=null;resolve(value);}
    $('#dialogConfirm').onclick=()=>done(true);$('#dialogCancel').onclick=()=>done(false);dialog.oncancel=e=>{e.preventDefault();done(false);};Studio.cancelDialog=()=>done(false);dialog.showModal();});
}
function studioHistory(asset) { studioSetView({kind:'history',id:asset?.id||null}); }
function studioRenderHistory(view) {
  $('#writingView').hidden=true;$('#historyView').hidden=false;const host=$('#historyView'),asset=STATE.assets.find(a=>a.id===view.id);host.innerHTML='<h1 style="font:26px Georgia,SimSun,serif">'+(asset?'版本记录':'项目操作历史')+'</h1>';
  const back=document.createElement('button');back.className='b b-sm';back.textContent='返回书写';back.addEventListener('click',()=>studioSetView(asset?{kind:'asset',id:asset.id}:{kind:'empty'}));host.appendChild(back);
  if(asset){const epoch=STATE.epoch,pid=STATE.project.id;(asset.versions||[]).slice().reverse().forEach((v,reverseIndex)=>{const index=asset.versions.length-1-reverseIndex;const block=document.createElement('details');block.className='version';const summary=document.createElement('summary');summary.textContent=(v.revision?'v'+v.revision:'历史快照')+' · '+new Date(v.savedAt).toLocaleString()+' · '+(v.changeNote||'');block.appendChild(summary);const pre=document.createElement('pre');pre.textContent=studioFormat(v.fields);block.appendChild(pre);const b=document.createElement('button');b.className='b b-sm';b.textContent='回滚到此版本';b.addEventListener('click',async()=>{if(epoch!==STATE.epoch||STATE.busy)return;if(!await studioAsk('回滚本项目资产？','当前内容会保留在历史中；下游故事状态将标记需复核。'))return;if(epoch!==STATE.epoch)return;setBusy(true);try{await apiPost('/api/wizard/rollback',{assetId:asset.id,versionIndex:index},pid);if(epoch!==STATE.epoch)return;Studio.buffers.delete(studioKey('asset',asset.id,pid));await loadState();if(epoch!==STATE.epoch)return;Studio.view={kind:'asset',id:asset.id};renderAll();toast('已回滚，请复核下游资料。');}catch(e){if(epoch===STATE.epoch)toast(e.message,'err');}finally{if(epoch===STATE.epoch)setBusy(false);}});block.appendChild(b);host.appendChild(block);});}
  else{const rows=Studio.historyRows||[];for(const row of rows){const p=document.createElement('p');p.className='version hint';p.textContent=new Date(row.timestamp).toLocaleString()+' · '+({generate:'生成候选',accept:'采用',edit:'编辑',rollback:'回滚',reject:'拒绝',delete:'删除'}[row.action]||row.action)+' · '+(ASSET_LABELS[row.step]||row.step||'')+(row.changeNote?' · '+row.changeNote:'');host.appendChild(p);}if(!rows.length){const p=document.createElement('p');p.className='hint';p.textContent='当前项目暂无操作记录。';host.appendChild(p);}}
}
async function studioOperationHistory(){const epoch=STATE.epoch,pid=STATE.project.id;try{const response=await apiGet('/api/wizard/history',pid);if(epoch!==STATE.epoch)return;Studio.historyRows=Array.isArray(response)?response:(response.history||response.entries||[]);studioSetView({kind:'history'});}catch(e){if(epoch===STATE.epoch)toast(e.message,'err');}}
async function studioFeedback(text) {
  if(!studioSafeToGenerate())return;
  const asset=studioSelectedAsset(),view=Studio.view;
  appendMessage('user',escapeHtml(text));
  if(asset&&['world','character','outline','chapter'].includes(asset.type))await novelNavigate(asset.type,asset.id,text);
  else if(view.kind==='draft'){const draft=studioFindDraft(view);await novelNavigate(view.step,draft?.targetId,text,view.step==='chapter'&&draft?.novel?draft.id:undefined);}
  else await triggerGenerate(text);
}
function studioInit(){
  if(!studioHasUI())return;
  $('#projectPicker').addEventListener('change',e=>switchProject(e.target.value));
  $('#directoryBtn').addEventListener('click',()=>{document.body.classList.toggle('mobile-directory');$('#directoryBtn').setAttribute('aria-expanded',String(document.body.classList.contains('mobile-directory')));});
  $('#focusBtn').addEventListener('click',()=>{Studio.focus=!Studio.focus;document.body.classList.toggle('focus-mode',Studio.focus);$('#focusBtn').textContent=Studio.focus?'退出专注':'专注书写';$('#focusBtn').setAttribute('aria-pressed',String(Studio.focus));});
  for(const id of ['manuscriptTitle','manuscriptBody'])$('#'+id).addEventListener('input',()=>{const asset=studioSelectedAsset();if(!asset)return;const buffer=studioAssetBuffer(asset);buffer.data.title=$('#manuscriptTitle').value;buffer.data.content=$('#manuscriptBody').value;buffer.dirty=true;$('#manuscriptNotice').textContent='有未保存修改 · 切换后保留在本标签页，刷新前请保存。';studioCount();});
  $('#saveManuscriptBtn').addEventListener('click',()=>{const a=studioSelectedAsset();if(a)studioSaveAsset(a.id);});
  $('#reviseManuscriptBtn').addEventListener('click',()=>{const a=studioSelectedAsset();if(a&&studioSafeToGenerate())novelNavigate('chapter',a.id,undefined,undefined,STATE.chapterEngine==='writing'?'revise':undefined);});
  $('#rewriteManuscriptBtn').addEventListener('click',()=>{const a=studioSelectedAsset();if(a&&STATE.chapterEngine==='writing'&&studioSafeToGenerate())novelNavigate('chapter',a.id,undefined,undefined,'rewrite');});
  $('#chapterHistoryBtn').addEventListener('click',()=>studioHistory(studioSelectedAsset()));
  $('#discardManuscriptBtn').addEventListener('click',()=>{const a=studioSelectedAsset();if(!a||STATE.busy)return;Studio.buffers.delete(studioKey('asset',a.id));studioSync();});
  $('#startStepBtn').addEventListener('click',()=>{if(!STATE.project?.idea){$('#chatInput').focus();$('#chatInput').scrollIntoView({block:'center',behavior:'smooth'});}else if(studioSafeToGenerate()){if(Studio.view.kind==='plan')novelNavigate('chapter');else triggerGenerate();}});
  $$('[data-reference]').forEach(b=>b.addEventListener('click',()=>{Studio.reference=b.dataset.reference;studioRenderReference();}));
  $$('[data-resource]').forEach(b=>b.addEventListener('click',async()=>{if(STATE.busy)return;const type=b.dataset.resource,asset=STATE.assets.find(a=>a.type===type);if(asset)studioOpenAsset(asset);else{await focusStep(STEPS.findIndex(s=>s.id===type));studioSetView({kind:'empty'});}}));
  $('#bookAreaBtn').addEventListener('click',()=>{const a=STATE.assets.filter(a=>a.type==='chapter').at(-1);studioSetView(a?{kind:'asset',id:a.id}:{kind:'empty'});});
  $('#settingAreaBtn').addEventListener('click',()=>{const a=STATE.assets.find(a=>a.type==='world');if(a)studioOpenAsset(a);else focusStep(1);});
  $('#filmAreaBtn').addEventListener('click',()=>{if(STATE.busy)return;$('#workflowPanel').open=true;studioSetView({kind:'film'});});
  $('#assetCloseBtn').addEventListener('click',()=>{$('#assetTrayPanel').classList.remove('open');STATE.trayOpen=false;});
  $('#mobileAssetsBtn').addEventListener('click',()=>{STATE.trayOpen=!STATE.trayOpen;$('#assetTrayPanel').classList.toggle('open',STATE.trayOpen);});
  $('#historyBtn').addEventListener('click',studioOperationHistory);
  window.addEventListener('beforeunload',e=>{if([...Studio.buffers.values()].some(b=>b.dirty)){e.preventDefault();e.returnValue='';}});
}
document.addEventListener('DOMContentLoaded',studioInit);

async function studioLocalRepair(draft,buffer,scope,note){
  if(STATE.busy)return;if(buffer.dirty){toast('请先保存草稿修改。','warn');return;}
  const epoch=STATE.epoch,pid=STATE.project.id;setBusy(true);
  try{const result=await novelRun({step:'chapter',assetId:draft.targetId||undefined,repairDraftId:draft.id,repairScope:scope,note:note||''},pid);if(epoch!==STATE.epoch)return;await loadState();if(epoch!==STATE.epoch)return;Studio.view={kind:'draft',step:'chapter',id:result.drafts[0].id};renderAll();toast('局部核对与修复已保存为新待审稿，正文保持不变。');}
  catch(e){if(epoch===STATE.epoch)toast(e.message,'err');}finally{if(epoch===STATE.epoch)setBusy(false);}
}
