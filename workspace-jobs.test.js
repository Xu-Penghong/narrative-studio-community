const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');

class Element{
  classList={add:name=>{this.className=[this.className,name].filter(Boolean).join(' ');}};
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.listeners={};this.attributes={};this._text='';}
  appendChild(child){this.children.push(child);return child;}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;this._text='';}
  contains(node){return node===this||this.children.some(child=>child.contains(node));}
  querySelectorAll(){return this.children.flatMap(child=>[...(child.tagName==='DETAILS'&&child.open&&child.dataset.jobDetail?[child]:[]),...child.querySelectorAll()]);}
  setAttribute(name,value){this.attributes[name]=value;}
  addEventListener(name,fn){this.listeners[name]=fn;}
  set textContent(value){this._text=String(value);this.children=[];}
  get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
}
function descendants(node){return [node,...node.children.flatMap(descendants)];}
function harness(){
  const host=new Element('section'),session=new Map();
  const document={activeElement:null,visibilityState:'visible',addEventListener(){},getElementById:id=>id==='generationJobs'?host:null,querySelector:()=>null,createElement:tag=>new Element(tag)};
  const context=vm.createContext({window:{},console,document,setTimeout,clearTimeout,setInterval(){},sessionStorage:{getItem:key=>session.get(key)||null,setItem:(key,value)=>session.set(key,value),removeItem:key=>session.delete(key)}});
  vm.runInContext(fs.readFileSync(require.resolve('./workspace.js'),'utf8'),context);
  vm.runInContext(fs.readFileSync(require.resolve('./workspace-jobs.js'),'utf8'),context);
  return {context,host,document,run:code=>vm.runInContext(code,context),state:vm.runInContext('STATE',context),ui:vm.runInContext('NovelJobsUI',context)};
}
function job(projectId){return {id:projectId+'-job',projectId,step:'chapter',operation:projectId+'专属生成记录',status:'paused',stage:'chapter-plan',calls:[],maxCalls:4,completedSteps:1,activeMs:1000,usage:{input:123,output:45,unknown:0},costNote:'模拟用量'};}
function apply(h,id){h.context.next={project:{id},assets:[],drafts:{}};h.state.epoch++;h.run('applyState(next)');}
function seed(h,id,jobs=[job(id)]){apply(h,id);h.ui.projectId=id;h.ui.jobs=jobs;h.run('novelRenderJobs()');}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('detached jobs keep creation mode, restore classic planning on rollback and resume by original id only',async()=>{
  const h=harness(), requests=[];
  seed(h,'A',[{...job('A'),writingMode:'choice'}]);
  h.state.chapterEngine='writing';
  h.state.novelCapabilities={features:{characterChoice:true}};
  h.context.save=async (route,body,pid)=>{
    requests.push({route,body,pid});
    if(route==='/api/novel/jobs')throw new Error('stop after capture');
  };
  h.run('apiPost=save;novelRefreshJobs=async()=>{};changeWritingMode({currentTarget:{value:"choice"}})');
  await assert.rejects(h.run('generateStep("chapter")'),/stop after capture/);
  assert.equal(requests[0].body.writingMode,'choice');
  assert.equal(requests[0].pid,'A');
  assert.ok(!Object.hasOwn(requests[0].body,'planning'));
  h.run('changeWritingMode({currentTarget:{value:"classic"}})');
  await assert.rejects(h.run('generateStep("chapter")'),/stop after capture/);
  assert.equal(requests[1].body.writingMode,'classic');
  assert.equal(requests[1].body.planning,true);
  assert.match(h.host.textContent,/人物选择驱动/);
  const resume=descendants(h.host).find(node=>node.tagName==='BUTTON'&&node.textContent==='继续这个任务');
  await resume.listeners.click();
  assert.equal(requests[2].route,'/api/novel/jobs/resume');
  assert.deepEqual({...requests[2].body},{id:'A-job',maxCalls:4});
});

test('review displays a collapsed choice trail as text only and hides stale excerpts while editing',()=>{
  const h=harness(), review=new Element('section'), parts={};
  h.document.querySelector=key=>key==='#reviewView'?review:null;
  h.document.createTextNode=text=>{const node=new Element('text');node.textContent=text;return node;};
  review.querySelector=key=>parts[key]??=new Element('div');
  vm.runInContext(fs.readFileSync(require.resolve('./workspace-studio.js'),'utf8'),h.context);
  const decision='<img src=x onerror=alert(1)>',consequence='空位留给了学生。';
  h.context.draft={id:'candidate',targetId:'adopted',novel:true,data:{schemaVersion:3,title:'合成示例',content:decision+consequence},
    generation:{pipeline:'chapter-writing',operation:'rewrite',writingMode:'choice',sceneCount:2,modelCalls:3,choiceTrail:[
      {decision,consequence,nextScene:'谁来接手？'},{decision:'她点头。',consequence:'灯亮了。',nextScene:null}
    ]}};
  h.run('applyState({project:{id:"A"},assets:[{type:"chapter",id:"adopted",fields:{content:"原稿"}}]});studioRenderReview(draft,"chapter")');
  const fields=parts['#reviewFields'], children=descendants(fields), trail=children.find(node=>node.className==='review-details choice-trail');
  assert.equal(trail.tagName,'DETAILS');
  assert.ok(!trail.open&&!trail.hidden);
  assert.match(fields.textContent,/人物选择驱动/);
  assert.match(fields.textContent,/重写稿 · 可编辑/);
  assert.deepEqual(descendants(trail).filter(n=>n.tagName==='DD').map(n=>n.textContent),[decision,consequence,'谁来接手？','她点头。','灯亮了。','本章收束']);
  assert.ok(descendants(trail).every(n=>!n.innerHTML));
  const text=children.find(n=>n.tagName==='TEXTAREA');
  text.value='修改正文';text.listeners.input();
  assert.equal(trail.hidden,true);
  assert.equal(h.context.draft.data.content,decision+consequence);
  text.value=decision+consequence;text.listeners.input();
  assert.equal(trail.hidden,false);
  assert.equal(h.run('studioChoiceTrail({writingMode:"choice"},null)'),null);
  assert.match(h.run('studioWritingDescription({modelCalls:1})'),/经典/);
  fields.replaceChildren();
  h.run('studioRenderReview({...draft,id:"new",targetId:null,generation:{...draft.generation,operation:"create"}},"chapter")');
  assert.match(fields.textContent,/新章草稿 · 可编辑/);
  assert.doesNotMatch(fields.textContent,/修订稿 · 可编辑/);
});

test('switching projects clears focused old job cards synchronously while same-project editing keeps its input',()=>{
  const h=harness();seed(h,'A');assert.match(h.host.textContent,/A专属生成记录/);
  const input=descendants(h.host).find(node=>node.attributes['aria-label']==='新任务调用上限');
  h.document.activeElement=input;input.value='9';input.listeners.input();
  h.ui.jobs=[{...job('A'),usage:{input:999,output:45,unknown:0}}];h.run('novelRenderJobs()');
  assert.ok(h.host.contains(input));assert.equal(input.value,'9');assert.doesNotMatch(h.host.textContent,/999/);
  apply(h,'B');assert.equal(h.host.children.length,0);assert.doesNotMatch(h.host.textContent,/A专属|123|999/);
  h.ui.projectId='B';h.ui.jobs=[];h.run('novelRenderJobs()');assert.match(h.host.textContent,/生成会自动保存进度/);
  assert.equal(descendants(h.host).find(node=>node.tagName==='INPUT').value,60);
  seed(h,'A');assert.equal(descendants(h.host).find(node=>node.attributes['aria-label']==='新任务调用上限').value,'9');
});

test('job polling stays single-flight and discards late project responses before fetching the current project',async()=>{
  const h=harness();seed(h,'A');const requests=[];
  h.context.get=(route,pid)=>new Promise((resolve,reject)=>requests.push({pid,resolve,reject}));h.run('apiGet=get');
  const first=h.run('novelRefreshJobs()');assert.equal(requests.length,1);
  apply(h,'B');assert.equal(h.host.children.length,0);await h.run('novelRefreshJobs()');await h.run('novelRefreshJobs()');assert.equal(requests.length,1);
  requests[0].resolve({jobs:[job('A')]});await first;assert.deepEqual(requests.map(r=>r.pid),['A','B']);assert.equal(h.host.children.length,0);
  requests[1].resolve({jobs:[]});await tick();assert.equal(h.ui.projectId,'B');assert.match(h.host.textContent,/生成会自动保存进度/);assert.doesNotMatch(h.host.textContent,/A专属/);
});

test('late failures cannot mark a different project offline or restore its old task cards',async()=>{
  const h=harness();seed(h,'A');const requests=[];
  h.context.get=(route,pid)=>new Promise((resolve,reject)=>requests.push({pid,resolve,reject}));h.run('apiGet=get');
  const first=h.run('novelRefreshJobs()');apply(h,'B');await h.run('novelRefreshJobs()');requests[0].reject(Error('A only outage'));await first;
  assert.equal(h.host.dataset.connection,undefined);assert.equal(requests[1].pid,'B');
  apply(h,'A');await h.run('novelRefreshJobs()');requests[1].resolve({jobs:[job('B')]});await tick();assert.equal(requests[2].pid,'A');assert.doesNotMatch(h.host.textContent,/B专属/);
  requests[2].resolve({jobs:[]});await tick();assert.equal(h.ui.projectId,'A');assert.match(h.host.textContent,/生成会自动保存进度/);assert.doesNotMatch(h.host.textContent,/A专属|B专属/);
});

test('returning to a project ignores a response from its earlier selection epoch',async()=>{
  const h=harness();seed(h,'A');const requests=[];
  h.context.get=(route,pid)=>new Promise(resolve=>requests.push({pid,resolve}));h.run('apiGet=get');
  const first=h.run('novelRefreshJobs()');apply(h,'B');apply(h,'A');
  requests[0].resolve({jobs:[{...job('A'),operation:'迟到响应不得显示'}]});await first;
  assert.deepEqual(requests.map(r=>r.pid),['A','A']);assert.doesNotMatch(h.host.textContent,/迟到响应/);assert.equal(h.ui.jobs[0].operation,'A专属生成记录');
  requests[1].resolve({jobs:[]});await tick();assert.match(h.host.textContent,/生成会自动保存进度/);assert.doesNotMatch(h.host.textContent,/A专属|迟到响应/);
});
