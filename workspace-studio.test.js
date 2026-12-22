const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function harness() {
  const session = new Map();
  const context = vm.createContext({ window:{}, console, setTimeout, clearTimeout,
    sessionStorage:{getItem:k=>session.get(k)||null,setItem:(k,v)=>session.set(k,v)},
    document:{addEventListener(){},querySelector(){return null;}},
    crypto:require('node:crypto').webcrypto });
  vm.runInContext(fs.readFileSync(require.resolve('./workspace.js'),'utf8'),context);
  vm.runInContext(fs.readFileSync(require.resolve('./workspace-studio.js'),'utf8'),context);
  return {context, run:s=>vm.runInContext(s,context), state:vm.runInContext('STATE',context)};
}
const asset=(id,title)=>({id,type:'chapter',revision:1,data:{chapterNumber:1},fields:{title,content:title.repeat(500)}});

test('adopting setup advances the visible context so retry feedback targets the next step',async()=>{
  const h=harness();
  h.run('applyState({project:{id:"A"},assets:[],currentStep:1,drafts:{world:[{id:"d",novel:true,data:{era:"近未来"}}]}});');
  h.context.post=async()=>({id:'world-asset'});
  h.run('apiPost=post;appendMessage=function(){};loadState=async function(){STATE.currentStep=2;};renderAll=function(){};setBusy=function(v){STATE.busy=v;};promptForNextStep=async function(){window.nextView=Studio.view.kind;};');
  await h.run('studioAcceptDraft(STATE.drafts.world[0],"world",{data:{era:"近未来"},dirty:false},false,0)');
  assert.equal(h.run('Studio.view.kind'),'empty');
  assert.equal(h.run('window.nextView'),'empty');
});
test('manuscript buffers and view selection remain isolated even when projects share asset IDs',()=>{
  const h=harness();h.context.a=asset('shared','甲');h.context.b=asset('shared','乙');
  h.run('applyState({project:{id:"A"},assets:[a],currentStep:4}); studioSetView({kind:"asset",id:"shared"}); studioAssetBuffer(a).data.content="甲项目未保存正文"; studioAssetBuffer(a).dirty=true;');
  h.run('applyState({project:{id:"B"},assets:[b],currentStep:4});');
  assert.equal(h.run('studioAssetBuffer(b).data.content'),h.context.b.fields.content);
  h.run('studioAssetBuffer(b).data.content="乙项目未保存正文";studioAssetBuffer(b).dirty=true;applyState({project:{id:"A"},assets:[a],currentStep:4});');
  assert.equal(h.run('studioAssetBuffer(a).data.content'),'甲项目未保存正文');
  assert.equal(h.run('Studio.view.id'),'shared');
});
test('a saved pointer to another project asset or draft cannot open it in the current project',()=>{
  const h=harness();h.run('sessionStorage.setItem("ns-studio-view:B",JSON.stringify({kind:"asset",id:"A-secret"})); applyState({project:{id:"B"},assets:[],currentStep:0});');
  assert.equal(h.run('Studio.view.kind'),'empty');
  h.run('applyState({project:{id:"A"},assets:[],currentStep:0});sessionStorage.setItem("ns-studio-view:B",JSON.stringify({kind:"draft",id:"foreign",step:"chapter"}));applyState({project:{id:"B"},assets:[],drafts:{},currentStep:4});');
  assert.equal(h.run('Studio.view.kind'),'empty');
});
test('project switch clears fetched operation history but preserves independently keyed unsaved buffers',()=>{
  const h=harness();h.run('applyState({project:{id:"A"},assets:[]});Studio.historyRows=[{action:"private A"}];applyState({project:{id:"B"},assets:[]});');
  assert.equal(h.run('Studio.historyRows.length'),0);
});
test('draft editing never mutates stored candidates and clean buffers follow backend-normalized saves',()=>{
  const h=harness();h.context.draft={id:'d',novel:true,data:{title:'初稿',snapshots:{world:{setting:'基地'}}}};
  h.run('applyState({project:{id:"A"},assets:[]});const b=studioDraftBuffer(draft,"chapter");b.data.title="未保存标题";b.dirty=true;');
  assert.equal(h.context.draft.data.title,'初稿');
  h.run('draft.data.title="服务新标题";');assert.equal(h.run('studioDraftBuffer(draft,"chapter").data.title'),'未保存标题');
  h.run('b.dirty=false;');assert.equal(h.run('studioDraftBuffer(draft,"chapter").data.title'),'服务新标题');
});
test('review state changes reflect actual content, including removed and unchanged fields',()=>{
  const h=harness();h.context.before={world:{setting:'基地',time:'夜晚'},chapter:{goal:'修复'}};h.context.after={world:{setting:'气闸'},chapter:{goal:'修复'}};
  const changes=h.run('studioChanges(before,after)');assert.equal(changes.length,2);
  assert.equal(changes[0].path,'世界状态 / 地点');assert.equal(changes[0].before,'基地');assert.equal(changes[0].after,'气闸');
  assert.equal(changes[1].after,'无');
});
test('late manuscript saves stay bound to their source project and cannot replace the newly selected view',async()=>{
  const h=harness();h.context.a=asset('a','甲');h.context.b=asset('b','乙');let release,captured;
  h.context.post=(path,body,pid)=>{captured={path,pid,body};return new Promise(resolve=>release=resolve);};
  h.run('apiPost=post;setBusy=function(value){STATE.busy=value;};applyState({project:{id:"A"},assets:[a],currentStep:4});studioAssetBuffer(a).dirty=true;');
  const pending=h.run('studioSaveAsset("a")');assert.equal(captured.pid,'A');
  h.run('STATE.epoch++;applyState({project:{id:"B"},assets:[b],currentStep:4});STATE.busy=false;');
  release(h.context.a);await pending;
  assert.equal(h.state.project.id,'B');assert.equal(h.run('Studio.view.id'),'b');assert.equal(h.state.assets[0].id,'b');
});
test('structured legacy fields remain strings instead of silently altering saved JSON',()=>{
  const h=harness();h.context.a={...asset('a','甲'),fields:{content:'正文',rules:'[{"rule":"能源有限"}]'}};h.run('applyState({project:{id:"A"},assets:[a]});');
  assert.equal(h.run('studioAssetBuffer(a).data.rules'),'[{"rule":"能源有限"}]');
});

test('review feedback forwards the selected pending chapter as the rewrite source',async()=>{
  const h=harness();h.context.d={id:'pending',novel:true,targetId:'formal-target',data:{chapterNumber:2,content:'待改正文'}};
  h.run('applyState({project:{id:"A"},assets:[],currentStep:4,drafts:{chapter:[d]}});Studio.view={kind:"draft",step:"chapter",id:"pending"};studioSafeToGenerate=()=>true;appendMessage=function(){};novelNavigate=async function(...args){window.request=args;};');
  await h.run('studioFeedback("修正动作")');
  assert.deepEqual(Array.from(h.context.window.request),['chapter','formal-target','修正动作','pending']);
});
test('rechecking a draft reads shared review focus before busy rendering and sends it with the source project without editing data',async()=>{
  const h=harness(),note={value:'  请核对收存后的物品归属，不据此新增物品。  '},status={textContent:''},requests=[];
  h.context.d={id:'pending',novel:true,targetId:'formal-target',data:{chapterNumber:2,title:'原标题',content:'固定正文',snapshots:{characters:[]}}};
  const original=JSON.stringify(h.context.d);
  h.context.document.querySelector=s=>s==='#localRepairNote'?note:s==='#reviewSaveStatus'?status:null;
  h.context.request=async(body,pid)=>{requests.push({body,pid});return {drafts:[{id:'checked'}]};};
  h.context.busy=value=>{h.state.busy=value;if(value)note.value='busy rendering replaced the input';};
  h.run('applyState({project:{id:"A"},assets:[],currentStep:4,drafts:{chapter:[d]}});novelRun=request;setBusy=busy;loadState=async function(){};renderAll=function(){};appendMessage=function(){};');
  await h.run('studioRecheckDraft(d,studioDraftBuffer(d,"chapter"))');
  assert.equal(requests[0].pid,'A');assert.equal(requests[0].body.step,'chapter');assert.equal(requests[0].body.assetId,'formal-target');assert.equal(requests[0].body.reextractDraftId,'pending');
  assert.equal(requests[0].body.note,'请核对收存后的物品归属，不据此新增物品。');assert.equal(JSON.stringify(h.context.d),original);
  assert.equal(h.run('JSON.stringify(studioDraftBuffer(d,"chapter").data)'),JSON.stringify(h.context.d.data));
  note.value=' \n ';await h.run('studioRecheckDraft(d,studioDraftBuffer(d,"chapter"))');assert.equal(requests[1].body.note,undefined);assert.equal(h.state.busy,false);
});
test('unsaved draft edits block rechecking and do not send shared focus or change the saved draft',async()=>{
  const h=harness();let calls=0,busyCalls=0;const warnings=[];
  h.context.d={id:'pending',novel:true,data:{chapterNumber:1,content:'已保存正文'}};const original=JSON.stringify(h.context.d);
  h.context.request=async()=>{calls++;};h.context.busy=()=>{busyCalls++;};h.context.warn=(text,type)=>warnings.push({text,type});
  h.run('applyState({project:{id:"A"},assets:[],currentStep:4,drafts:{chapter:[d]}});novelRun=request;setBusy=busy;toast=warn;const buffer=studioDraftBuffer(d,"chapter");buffer.data.content="未保存正文";buffer.dirty=true;');
  await h.run('studioRecheckDraft(d,buffer)');
  assert.equal(calls,0);assert.equal(busyCalls,0);assert.match(warnings[0].text,/请先保存/);assert.equal(warnings[0].type,'warn');assert.equal(JSON.stringify(h.context.d),original);
});
test('late draft recheck results keep their captured focus and project and cannot replace another project view',async()=>{
  const h=harness(),note={value:'甲项目关注点'},status={textContent:''};let captured,release,loads=0;
  h.context.d={id:'pending',novel:true,data:{chapterNumber:1,content:'甲正文'}};
  h.context.document.querySelector=s=>s==='#localRepairNote'?note:s==='#reviewSaveStatus'?status:null;
  h.context.request=(body,pid)=>{captured={body,pid};return new Promise(resolve=>release=resolve);};h.context.load=async()=>{loads++;};
  h.run('applyState({project:{id:"A"},assets:[],currentStep:4,drafts:{chapter:[d]}});novelRun=request;loadState=load;setBusy=function(v){STATE.busy=v;};renderAll=function(){};appendMessage=function(){};');
  const pending=h.run('studioRecheckDraft(d,studioDraftBuffer(d,"chapter"))');
  h.run('STATE.epoch++;applyState({project:{id:"B"},assets:[],currentStep:4,drafts:{chapter:[{id:"B-draft",novel:true,data:{content:"乙正文"}}]}});Studio.view={kind:"draft",step:"chapter",id:"B-draft"};STATE.busy=false;');
  note.value='乙项目关注点';status.textContent='乙项目状态';release({drafts:[{id:'A-result'}]});await pending;
  assert.equal(captured.pid,'A');assert.equal(captured.body.note,'甲项目关注点');assert.equal(loads,0);assert.equal(h.state.project.id,'B');assert.equal(h.run('Studio.view.id'),'B-draft');assert.equal(status.textContent,'乙项目状态');assert.equal(h.state.busy,false);
});
test('paragraph review accounts for repeated paragraphs and treats manuscript markup as plain text',()=>{
  const h=harness();h.context.before='甲\n乙\n乙';h.context.after='甲\n乙\n<img src=x onerror=alert(1)>';
  const result=h.run('studioParagraphDiff(before,after)');
  assert.deepEqual(Array.from(result.before.filter(p=>p.changed),p=>p.text),['乙']);
  assert.deepEqual(Array.from(result.after.filter(p=>p.changed),p=>p.text),['<img src=x onerror=alert(1)>']);
});
test('chapter navigation forwards explicit revision versus rewrite without legacy extraction instructions',async()=>{
 const h=harness(),seen=[];h.context.capture=(...args)=>seen.push(args);h.run('applyState({project:{id:"A"},assets:[],chapterEngine:"writing",currentStep:4});setBusy=function(v){STATE.busy=v;};gotoStep=async function(){};loadState=async function(){};renderAll=function(){};triggerGenerate=capture;studioSafeToGenerate=function(){return true;};');
 await h.run('novelNavigate("chapter","target",undefined,undefined,"rewrite")');assert.equal(seen[0][2],'rewrite');assert.match(seen[0][0],/重新写本章/);assert.ok(!seen[0][0].includes('提取'));
 await h.run('novelNavigate("chapter","target",undefined,undefined,"revise")');assert.equal(seen[1][2],'revise');assert.match(seen[1][0],/局部修订/);
});

test('writing mode is scoped to this tab and book, respects capabilities and leaves pending drafts alone', async () => {
  const h = harness(), controls = {}, bodies = [];
  for (const id of ['writingModePanel','writingMode','writingModeHint','writingModeNotice','writingPlanLabel','storyDirectionLabel']) controls['#' + id] = {};
  h.context.document.querySelector = key => controls[key] || null;
  h.context.capture = async (_route, body) => { bodies.push(body); };
  h.run('apiPost=capture');
  const setup = id => ({
    project:{id},chapterEngine:'writing',currentStep:4,novelCapabilities:{features:{characterChoice:true}},
    assets:[asset('adopted','合成资料')],drafts:{chapter:[{id:'candidate',novel:true,data:{content:'待审稿'}}]}
  });
  const a = setup('A'), before = JSON.stringify(a);
  function load(book){ h.context.book=book;h.run('applyState(book)'); }
  const select = value => h.run('changeWritingMode({currentTarget:{value:"' + value + '"}})');
  load(a);
  assert.equal(controls['#writingMode'].value, 'classic');
  assert.equal(controls['#writingModePanel'].hidden, false);
  assert.equal(controls['#writingModeNotice'].hidden, false);
  select('choice');
  assert.equal(controls['#writingPlanLabel'].hidden, true);
  assert.equal(controls['#storyDirectionLabel'].hidden, true);
  assert.equal(bodies.length, 0);
  assert.equal(JSON.stringify(a), before);
  load({...setup('B'),drafts:{}});
  assert.equal(controls['#writingMode'].value, 'classic');
  assert.equal(controls['#writingModeNotice'].hidden, true);
  await h.run('generateStep("chapter")');
  assert.equal(bodies.at(-1).writingMode, 'classic');
  load(a);
  assert.equal(controls['#writingMode'].value, 'choice');
  await h.run('generateStep("chapter")');
  assert.equal(bodies.at(-1).writingMode, 'choice');
  for (const book of [{...a,chapterEngine:'legacy'}, {...a,chapterEngine:'events-v2'}, {...a,novelCapabilities:null}]) {
    load(book);
    assert.equal(controls['#writingModePanel'].hidden, true);
    await h.run('generateStep("chapter")');
    assert.ok(!Object.hasOwn(bodies.at(-1),'writingMode'));
  }
  load(a);select('classic');load(a);
  assert.equal(controls['#writingPlanLabel'].hidden, false);
  assert.equal(controls['#storyDirectionLabel'].hidden, false);
  await h.run('generateStep("chapter")');
  assert.equal(bodies.at(-1).writingMode, 'classic');
  assert.equal(JSON.stringify(a), before);
});

test('character choice applies to creation and full rewrite, never to revision or other steps', async () => {
  const h = harness(), requests = [];
  h.context.capture = async body => requests.push(body);
  h.run('applyState({project:{id:"A"},chapterEngine:"writing",novelCapabilities:{features:{characterChoice:true}}});novelRun=capture;changeWritingMode({currentTarget:{value:"choice"}})');
  await h.run('generateStep("chapter","新章")');
  await h.run('STATE.novelTargetId="a";generateStep("chapter","重写",undefined,"rewrite")');
  await h.run('generateStep("chapter","修订",undefined,"revise")');
  await h.run('generateStep("chapter","隐式修订")');
  await h.run('STATE.novelTargetId=null;generateStep("chapter","草稿修订","pending")');
  await h.run('generateStep("outline")');
  assert.deepEqual(requests.map(r=>r.writingMode), ['choice','choice',undefined,undefined,undefined,undefined]);
  assert.equal(requests[1].assetId, 'a');
  assert.equal(requests[4].rewriteDraftId, 'pending');
  assert.ok(requests.slice(2).every(request=>!Object.hasOwn(request,'writingMode')));
});
