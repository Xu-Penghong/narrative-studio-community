const {test}=require('node:test');
const assert=require('node:assert/strict');
const novel=require('./novel-domain');
const {evidenceUnits}=require('./novel-evidence');

const prose='何岚把总控钥匙交给沈砚。沈砚接过总控钥匙，又拿起手电筒和对讲机。陆芃在检修记录上写下时间。差异仍待核查。'.repeat(20);
const characters=[{assetId:'a',name:'何岚'},{assetId:'b',name:'沈砚'},{assetId:'c',name:'陆芃'}];
const previousSnapshots={characters:[{characterId:'a',possessions:['总控钥匙']},{characterId:'b',possessions:['工具包']},{characterId:'c',possessions:['检修记录']}]};
function inventories(){return [
  {characterId:'a',inventoryDecisions:[{itemId:'a:1',custody:'transferred',evidenceId:'s1'}],newPossessions:[]},
  {characterId:'b',inventoryDecisions:[{itemId:'b:1',custody:'kept',evidenceId:null}],newPossessions:[{name:'总控钥匙',evidenceId:'s2'},{name:'手电筒',evidenceId:'s2'},{name:'对讲机',evidenceId:'s2'}]},
  {characterId:'c',inventoryDecisions:[{itemId:'c:1',custody:'kept',evidenceId:'s3'}],newPossessions:[]}
];}
function payload(inventory=inventories()[1],extra={}){return {action:'inventory',inventory,characterId:inventory.characterId,characterIds:characters.map(c=>c.assetId),previousSnapshots,prose,evidenceUnits:evidenceUnits(prose),raw:JSON.stringify(inventory),...extra};}
function chapter(rows=inventories()){return {chapterNumber:2,title:'交接记录',summary:'交接钥匙后继续核对记录',scenes:['调度室'],plotBeats:['交接','记下时间'],snapshots:{world:{setting:'调度室',time:'夜间',facts:['记录差异待核查']},chapter:{majorEvents:['交接钥匙'],openQuestions:['时间差异来源']},characters:rows.map(row=>({...structuredClone(row),emotion:'谨慎',goal:'核查',knownFacts:['差异待核查'],relationships:{}}))},threadUpdates:[],newThreads:[]};}
function full(rows=inventories()){return novel.worker({action:'parse',step:'chapter',raw:JSON.stringify({candidates:[{label:'虚构编译夹具',data:chapter(rows)}]}),characterIds:characters.map(c=>c.assetId),characters,previousSnapshots,previousThreads:[],chapterNumber:2,settings:{totalChapters:3,wordsPerChapter:400},prose,evidenceUnits:evidenceUnits(prose)});}

test('one-person inventory worker returns exactly the same fields as full chapter compilation without changing inputs',async()=>{
  const rows=inventories(),before=structuredClone(rows),all=(await full(rows)).candidates[0].data;
  for(const row of rows){
    const input=payload(row),original=structuredClone(input),out=await novel.worker(input),person=all.snapshots.characters.find(c=>c.characterId===row.characterId);
    assert.deepEqual(Object.keys(out).sort(),['characterId','custodyChanges','possessions']);
    assert.deepEqual(out,{characterId:person.characterId,possessions:person.possessions,custodyChanges:person.custodyChanges});assert.deepEqual(input,original);
  }
  assert.deepEqual(rows,before);assert.equal(all.content,prose);assert.deepEqual(all.snapshots.characters[1].possessions,['工具包','总控钥匙','手电筒','对讲机']);
});

test('inventory targets must be registered exact owners and must judge every prior item once',async()=>{
  const foreign={characterId:'foreign',inventoryDecisions:[],newPossessions:[]};await assert.rejects(novel.worker(payload(foreign)),/属于当前项目/);
  await assert.rejects(novel.worker(payload(inventories()[1],{characterId:'a'})),/模型人物一致/);
  await assert.rejects(novel.worker(payload(inventories()[1],{characterIds:'a,b,c'})),/人物ID数组/);
  const crossed=inventories()[1];crossed.inventoryDecisions[0].itemId='a:1';await assert.rejects(novel.worker(payload(crossed)),/物品编号未知/);
  const missing=inventories()[1];missing.inventoryDecisions=[];await assert.rejects(novel.worker(payload(missing)),/全部前章持有物/);
  const repeated=inventories()[1];repeated.inventoryDecisions.push(structuredClone(repeated.inventoryDecisions[0]));await assert.rejects(novel.worker(payload(repeated)),/重复/);
  const extra=inventories()[1];extra.summary='不得构造摘要';await assert.rejects(novel.worker(payload(extra)),/仅包含characterId/);
});

test('inventory compilation rejects forged evidence, unknown IDs and ungrounded outgoing actions',async()=>{
  const forged=evidenceUnits(prose);forged[0].text='正文从未出现的交接';await assert.rejects(novel.worker(payload(inventories()[1],{evidenceUnits:forged})),/逐字来自固定正文/);
  const unknown=inventories()[1];unknown.newPossessions[0].evidenceId='not-in-body';await assert.rejects(novel.worker(payload(unknown)),/证据编号不属于/);
  const duplicate=evidenceUnits(prose);duplicate.push(duplicate[0]);await assert.rejects(novel.worker(payload(inventories()[1],{evidenceUnits:duplicate})),/编号不能重复/);
  for(const custody of ['transferred','lost','used_up']){
    const noProof=inventories()[0];noProof.inventoryDecisions[0]={itemId:'a:1',custody,evidenceId:null};await assert.rejects(novel.worker(payload(noProof)),/必须选择本章证据/);
  }
  const inventedAction=inventories()[0];inventedAction.inventoryDecisions[0].custody='assumed_kept';await assert.rejects(novel.worker(payload(inventedAction)),/物品去向无效/);
  for(const text of ['何岚展开总控钥匙供人查看。','何岚把总控钥匙锁入自己的抽屉。'])await assert.rejects(novel.worker(payload(inventories()[0],{prose:text,evidenceUnits:evidenceUnits(text)})),/不等于物品已移交|本身不证明已移交/);
});

test('new inventory names must occur literally in current prose while unchanged old names and original selected quotes remain intact',async()=>{
  assert.equal(prose.includes('工具包'),false);const kept=await novel.worker(payload());assert.equal(kept.possessions[0],'工具包');assert.equal(kept.custodyChanges[0].evidence,'');
  const invented=inventories()[1];invented.newPossessions=[{name:'无线耳麦',evidenceId:'s2'}];await assert.rejects(novel.worker(payload(invented)),/名称必须逐字/);
  const content='沈砚拿起手电筒。随后，他把它握在手中。',row={characterId:'b',inventoryDecisions:[{itemId:'b:1',custody:'kept',evidenceId:null}],newPossessions:[{name:'手电筒',evidenceId:'s2'}]};
  const out=await novel.worker(payload(row,{prose:content,evidenceUnits:evidenceUnits(content),raw:'仅作为日志来源，不能在此重新解析成章节'}));
  assert.deepEqual(out.possessions,['工具包','手电筒']);assert.equal(out.custodyChanges[1].evidence,'随后，他把它握在手中。');
});

test('legacy whole-chapter normalized inventory names retain their behavior while the targeted action requires literal names',async()=>{
  const rows=inventories();rows[1].newPossessions[1].name='随身照明工具';
  assert.equal(prose.includes('随身照明工具'),false);assert.ok((await full(rows)).candidates[0].data.snapshots.characters[1].possessions.includes('随身照明工具'));
  await assert.rejects(novel.worker(payload(rows[1])),/名称必须逐字/);
});
