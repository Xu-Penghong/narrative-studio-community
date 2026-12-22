const {test}=require('node:test'),assert=require('node:assert/strict');
const C=require('./story-domain/model/scene-continuity');
const p={material:{setting:'三天后交还。',canon:{characters:[{ref:'a',name:'林川'}]},authorContext:{world:[],acceptedChapters:[{assetId:'one',number:1,content:'第二天傍晚，原件封在蓝袋。\n\n林川说：“明日交还。”周禾听到了，尚未打开蓝袋。'}]}}};
function seed(){const units=C.units(p);return C.parseSeed({anchors:[{kind:'deadline',knowerId:null,status:'reported',value:'第二天说次日交还，不是每场开始后再过一天',unitId:units.at(-1).id},{kind:'knowledge',knowerId:'a',status:'reported',value:'林川提出明日交还，尚未完成交还',unitId:units.at(-1).id}]},p);}
test('opening reading binds actual source and deadline origin without inventing the starting date',()=>{
 const rows=seed();assert.equal(rows[0].origin.sourceId,'chapter:one');assert.equal(rows[0].origin.quote,p.material.authorContext.acceptedChapters[0].content.split('\n\n')[1]);
 const initial=C.project(rows,p);assert.equal(initial.startingEvidence.asOf,'chapter:one');assert.equal(initial.history.sources.length,0);assert.ok(initial.startingEvidence.passages.some(s=>s.sourceId==='chapter:one'));assert.equal(initial.startingEvidence.passages.find(p=>p.sourceId==='chapter:one').chapterNumber,1);
 assert.throws(()=>C.parseSeed({anchors:[{kind:'object',knowerId:null,status:'observed',value:'假信息',unitId:'foreign#1'}]},p));
 assert.throws(()=>C.parseSeed({anchors:[{kind:'knowledge',knowerId:'foreign',status:'reported',value:'假信息',unitId:C.units(p).at(-1).id}]},p));
});
test('every prose action is handed off automatically, while old readings cannot remain current',()=>{
 const anchors=seed();const raw={content:'第三天早晨，周禾把蓝袋交给林川。\n\n林川拆开袋口，看了原件。',chapterComplete:false};
 const scene=C.compileScene(raw,'scene:1');assert.equal(scene.handoff.content,raw.content);
 const next=C.project(anchors,p,[scene]);assert.equal(next.chapterOpening,undefined);assert.equal(next.liveScene.content,scene.content);assert.ok(!next.history.sources.some(s=>s.id==='scene:1'));
 assert.deepEqual(next.startingEvidence,C.project(anchors,p).startingEvidence);
 const second=C.compileScene({content:'林川收起原件，走到院子里。',chapterComplete:true},'scene:2');
 const third=C.project(anchors,p,[scene,second]);assert.equal(third.liveScene.content,second.content);assert.equal(third.history.sources.find(s=>s.id==='scene:1').content,scene.content);assert.equal(third.chapterOpening,undefined);
 assert.equal(anchors[0].origin.sourceId,'chapter:one');
});
test('the scene protocol cannot reintroduce a second mutable state mirror',()=>{
 const good={content:'他把蓝袋放到桌上。',chapterComplete:true};assert.equal(C.compileScene(good,'scene:1').content,good.content);
 assert.throws(()=>C.compileScene({...good,retainedIds:[]},'scene:1'));
 assert.throws(()=>C.compileScene({...good,passages:[{text:'他把蓝袋放到桌上。',changes:[]}]},'scene:1'));
});

test('selected prose retains its original opening once, regardless of reader classification',()=>{
 const reading=seed().filter(r=>r.kind==='knowledge');const refs=C.project(reading,p).startingEvidence.passages.filter(s=>s.sourceId==='chapter:one');
 assert.equal(refs.length,2);assert.equal(refs[0].quote,'第二天傍晚，原件封在蓝袋。');assert.match(refs[1].quote,/明日/);assert.equal(refs[0].chapterNumber,1);
 const scene=C.compileScene({content:'第三天早晨，他进门了。',chapterComplete:true},'scene:1');
 assert.deepEqual(C.project(reading,p,[scene]).startingEvidence.passages,C.project(reading,p).startingEvidence.passages);
});
test('literal author evidence is preserved without repeating reader interpretations or losing world fields',()=>{
 const input=structuredClone(p);input.material.authorContext.world=[{assetId:'premise',data:{premise:input.material.setting,other:'其他世界资料'}}];
 const result=C.project(seed(),input);const serialized=JSON.stringify(result);
 assert.equal(result.chapterOpening,undefined);assert.equal(result.deadlineOrigins,undefined);assert.equal(result.temporalOrigins,undefined);
 assert.equal(result.startingEvidence.passages.filter(v=>v.sourceId==='brief').length,0);
 assert.equal(JSON.parse(result.world[0].content).other,'其他世界资料');assert.ok(!serialized.includes('不是每场开始后再过一天'));
 assert.equal(serialized.split('明日交还').length-1,1);
 const repeated=structuredClone(input);repeated.material.authorContext.acceptedChapters.push({...repeated.material.authorContext.acceptedChapters[0],assetId:'two',number:2});
 const unit=C.units(repeated).find(u=>u.sourceId==='chapter:two'&&u.text.includes('明日'));
 const other=C.parseSeed({anchors:[{kind:'deadline',knowerId:null,status:'reported',value:'再次约定',unitId:unit.id}]},repeated);
 assert.deepEqual([...new Set(C.project([...seed(),...other],repeated).startingEvidence.passages.filter(r=>r.kind==='prose').map(r=>r.sourceId))],['chapter:one','chapter:two']);
});

test('reader groups complete adjacent dialogue by source without repeating document metadata',()=>{
 const input=structuredClone(p),paragraphs=['当晚两人关好门。','甲问：“明天你什么时候来？”','“早上八点。”乙说。','“我七点半到。”甲把钥匙收好。'];
 input.material.authorContext.acceptedChapters=[{assetId:'one',number:1,content:paragraphs.join('\n\n')},{assetId:'two',number:2,content:'次日清晨。\n\n甲还在等乙。'}];
 const before=structuredClone(input),prompt=C.seedPrompt(input),body=JSON.parse(prompt.user);
 assert.deepEqual(body.documents.map(d=>d.sourceId),['brief','chapter:one','chapter:two']);
 assert.equal(body.units,undefined);assert.deepEqual(prompt.template,{id:'read',version:2});
 const chapter=body.documents[1];assert.equal(chapter.kind,'prose');assert.equal(chapter.chapterNumber,1);assert.equal(chapter.timeBasis,undefined);
 assert.deepEqual(chapter.passages.map(r=>r.text),paragraphs);
 assert.deepEqual(chapter.passages.map(r=>r.unitId),[1,2,3,4].map(n=>'chapter:one#'+n));
 for(const doc of body.documents)for(const row of doc.passages)assert.deepEqual(Object.keys(row),['unitId','text']);
 const catalog=C.units(input);assert.deepEqual(body.documents.flatMap(d=>d.passages),catalog.map(u=>({unitId:u.id,text:u.text})));
 assert.deepEqual(input,before);
});

test('world reading keeps field names and complete nested values as literal author references',()=>{
 const input=structuredClone(p),data={era:'当代',rules:[{id:'rule-1',rule:'唯一原件留在室内。',explanation:'借用者说“明日归还”，并不代表已经归还。'}],factions:[{name:'保管方',goal:'下周交接。'}],capacity:1,open:false,unknown:null};
 input.material.authorContext.world=[{assetId:'world',data}];
 const before=structuredClone(input),world=C.sources(input).find(s=>s.id==='world:world'),units=C.units(input).filter(u=>u.sourceId===world.id),body=JSON.parse(C.seedPrompt(input).user),doc=body.documents.find(d=>d.sourceId===world.id);
 assert.equal(units.length,Object.keys(data).length);
 assert.equal('{'+units.map(u=>u.text).join(',')+'}',world.content);
 assert.deepEqual(JSON.parse('{'+units[1].text+'}'),{rules:data.rules});
 assert.ok(!units.some(u=>u.text==='rule-1'));
 assert.equal(world.timeBasis,'author-reference');assert.equal(doc.timeBasis,'author-reference');
 assert.equal(body.documents[0].timeBasis,'author-reference');
 for(const unit of units)assert.ok(world.content.includes(unit.text));
 assert.deepEqual(doc.passages,units.map(u=>({unitId:u.id,text:u.text})));
 const selected=C.parseSeed({anchors:[{kind:'access',knowerId:null,status:'reported',value:'原件不能外带。',unitId:units[1].id}]},input);
 assert.equal(selected[0].quote,units[1].text);assert.equal(selected[0].sourceId,world.id);
 assert.deepEqual(JSON.parse(C.project(selected,input).world[0].content),data);
 assert.deepEqual(input,before);
});
