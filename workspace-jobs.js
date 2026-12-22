// Detached requests keep running through refresh; every read/action carries the
// project that owns the job, including while another book is selected.
const NovelJobsUI={jobs:[],projectId:null,fetching:false,budgets:new Map()};
// State registration follows the saved prose and has its own resumable step.
const JOB_STAGES={'worker-prepare':'整理本项目资料','worker-parse':'校验并保存故事结构','worker-decode':'校验局部修复格式','worker-inventory':'检查本人物品去向',prose:'写正文','body-review':'核对正文','consequence-review':'核对代价规则',metadata:'提取故事状态','state-discovery':'核对持有物与新线索','inventory-discovery':'逐人整理随身、保管物与文件','new-thread-discovery':'提取新的未解线索','inventory-review':'逐人复核控制物完整性','inventory-verification':'复核物品遗漏指控','local-inventory-repair':'局部修复人物持有物','state-verdicts':'逐项核对事实与最终持有物','thread-selection':'选择伏笔证据','new-thread-selection':'核对新增伏笔','state-review':'核对人物与物品','consequence-state-review':'核对代价状态','payoff-review':'核对伏笔回收','audit-verification':'复核问题','local-summary-repair':'局部修复摘要','local-state-repair':'局部修复故事状态','local-thread-repair':'局部修复伏笔',complete:'待你审阅'};
Object.assign(JOB_STAGES,{'inventory-event-review':'逐句核对物品取得与保管','state-verdict-verification':'复核逐项状态指控'});
Object.assign(JOB_STAGES,{'chapter-state':'登记本章故事状态','worker-compile-writing-state':'绑定状态原文出处','worker-compile-writing-scene':'保存本场正文'});
Object.assign(JOB_STAGES,{'worker-decode':'核对生成结果格式','story-declarations':'设计本章场景与关键事件','story-declarations-revision':'修正本章创作安排','story-plan':'设计本章关键事件','story-prose':'写本章正文','story-prose-revision':'修订正文以保持事件一致','story-alignment':'核对事件是否写入正文','story-alignment-recheck':'保留正文核对事件'});
function jobStageLabel(stage){const plan=/^chapter-plan(?:-(\d+))?$/.exec(stage);if(plan)return '选择本轮写作任务与原文';const time=/^chapter-scene-time-(\d+)$/.exec(stage);if(time)return '确定第'+time[1]+'场的叙述时间';const written=/^chapter-scene-(\d+)$/.exec(stage);if(written)return '书写第'+written[1]+'段';const scene=/^story-prose-scene-([1-3])(-revision)?$/.exec(stage);return scene?(scene[2]?'修订':'书写')+'第'+scene[1]+'场正文':JOB_STAGES[stage]||'准备资料';}
Object.assign(JOB_STAGES,{'story-direction':'统筹故事进展与后续大纲','chapter-context':'读取前文交接资料','chapter-plan':'准备可调整的章节起点','chapter-draft':'写完整正文与本章记录'});
const JOB_STATUS={running:'正在创作',pausing:'正在暂停',paused:'已暂停',interrupted:'服务中断，可继续',failed:'遇到问题',cancelled:'已取消',completed:'已完成，尚未采用'};
async function novelRun(body,pid=STATE.project.id){
  if(body.step==='chapter'&&STATE.chapterEngine==='writing'&&body.writingMode!=='choice'&&(body.chapterOperation||!body.rewriteDraftId&&!body.assetId))body={planning:document.getElementById('writingPlan')?.value!=='false',...body};
  body={maxCalls:Number(NovelJobsUI.budgets.get('new:'+pid)||60),...body};
  const {job}=await apiPost('/api/novel/jobs',body,pid);await novelRefreshJobs();
  for(;;){await new Promise(r=>setTimeout(r,1200));const {jobs}=await apiGet('/api/novel/jobs',pid);const j=jobs.find(j=>j.id===job.id);if(!j)throw new Error('找不到生成任务，请打开任务记录。');
    if(STATE.project?.id===pid){NovelJobsUI.jobs=jobs;NovelJobsUI.projectId=pid;novelRenderJobs();}
    if(!['running','pausing'].includes(j.status)){
      if(j.status!=='completed')throw new Error((j.error||JOB_STATUS[j.status])+'；可在创作进度中查看和继续。');
      const state=await apiGet('/api/wizard/state',pid);return {source:'ai',drafts:(state.drafts[body.step]||[]).filter(d=>j.result.draftIds.includes(d.id))};
    }
  }
}
async function novelRefreshJobs(){
  novelRenderJobs();
  const pid=STATE.project?.id,epoch=STATE.epoch;if(!pid||NovelJobsUI.fetching)return;NovelJobsUI.fetching=true;
  const current=()=>STATE.project?.id===pid&&STATE.epoch===epoch;
  try{const {jobs}=await apiGet('/api/novel/jobs',pid);if(!current())return;NovelJobsUI.projectId=pid;NovelJobsUI.jobs=jobs;const host=document.getElementById('generationJobs');if(host)delete host.dataset.connection;novelRenderJobs();}
  catch(e){if(current()){const host=document.getElementById('generationJobs');if(host)host.dataset.connection='offline';}}
  finally{NovelJobsUI.fetching=false;if(!current())novelRefreshJobs();}
}
function novelRenderJobs(){
  const host=document.getElementById('generationJobs');if(!host)return;const pid=STATE.project?.id;
  if(NovelJobsUI.renderedProjectId!==pid||NovelJobsUI.projectId!==pid){host.replaceChildren();NovelJobsUI.renderKey=null;NovelJobsUI.renderedProjectId=null;delete host.dataset.connection;}
  if(!pid||NovelJobsUI.projectId!==pid)return;
  if(NovelJobsUI.renderedProjectId===pid&&host.contains(document.activeElement)&&document.activeElement.tagName==='INPUT')return;
  const signature=JSON.stringify({pid:STATE.project?.id,jobs:NovelJobsUI.jobs,adopted:STATE.assets.map(a=>a.generation?.jobId).filter(Boolean)});if(signature===NovelJobsUI.renderKey)return;NovelJobsUI.renderKey=signature;
  const open=new Set(Array.from(host.querySelectorAll('details[open][data-job-detail]')).map(x=>x.dataset.jobDetail));host.replaceChildren();
  NovelJobsUI.renderedProjectId=pid;
  const heading=document.createElement('div');heading.className='jobs-heading';heading.innerHTML='<h2>创作进度</h2><span class="hint">完成后由你审阅采用</span>';host.appendChild(heading);
  const limit=document.createElement('label');limit.className='hint';limit.textContent='新任务调用上限 ';const input=document.createElement('input');input.type='number';input.min=1;input.max=200;input.className='job-budget';input.setAttribute('aria-label','新任务调用上限');input.value=NovelJobsUI.budgets.get('new:'+STATE.project.id)||60;input.addEventListener('input',()=>NovelJobsUI.budgets.set('new:'+STATE.project.id,input.value));limit.appendChild(input);host.appendChild(limit);
  if(!NovelJobsUI.jobs.length){const p=document.createElement('p');p.className='hint';p.textContent='生成会自动保存进度。刷新后可在这里继续。';host.appendChild(p);return;}
  for(const[jobIndex,j]of NovelJobsUI.jobs.slice(0,5).entries()){
    const adopted=STATE.assets.find(a=>a.generation?.jobId===j.id);
    const card=document.createElement(jobIndex?'details':'article');card.className='generation-job';card.dataset.status=j.status;const title=document.createElement(jobIndex?'summary':'h3');
    const mode=j.writingMode==='choice'?' · 人物选择驱动':j.writingMode==='classic'?' · 经典':'';
    title.textContent=j.operation+' · '+(ASSET_LABELS[j.step]||j.step)+mode;card.appendChild(title);
    if(jobIndex){card.dataset.jobDetail=j.id;if(open.has(j.id))card.open=true;}
    const status=document.createElement('p');status.className='job-stage';status.textContent=(j.status==='completed'&&adopted?'已完成，已采用':JOB_STATUS[j.status]||j.status)+' · '+(j.status==='completed'&&adopted?'已进入书稿':jobStageLabel(j.stage));card.appendChild(status);
    const metrics=document.createElement('p');metrics.className='job-metrics';metrics.textContent=j.calls.length+' / '+j.maxCalls+' 次调用 · '+j.completedSteps+' 步已保存'+(j.completedScenes?' · '+j.completedScenes+' 段正文已保存':'')+(j.reused?' · 复用 '+j.reused+' 步':'')+' · '+Math.round(j.activeMs/1000)+' 秒运行';card.appendChild(metrics);
    const usage=document.createElement('p');usage.className='hint';usage.textContent='已报告用量 '+j.usage.input.toLocaleString()+' 输入 / '+j.usage.output.toLocaleString()+' 输出 tokens'+(j.usage.unknown?' · '+j.usage.unknown+' 次用量未知':'')+'；金额未估算';card.appendChild(usage);
    if(j.error){const p=document.createElement('p');p.className='job-error';p.textContent=j.error;card.appendChild(p);}
    const controls=document.createElement('div');controls.className='job-controls';
    function action(label,name){const b=document.createElement('button');b.className='b b-sm';b.textContent=label;b.addEventListener('click',async()=>{b.disabled=true;const pid=j.projectId;try{await apiPost('/api/novel/jobs/'+name,{id:j.id,maxCalls:Number(budget.value)},pid);await novelRefreshJobs();}catch(e){toast(e.message,'err');}finally{b.disabled=false;}});controls.appendChild(b);}
    const budget=document.createElement('input');budget.type='number';budget.min=Math.max(1,j.calls.length);budget.max=200;budget.value=j.maxCalls;budget.setAttribute('aria-label','任务调用上限');budget.className='job-budget';
    budget.value=NovelJobsUI.budgets.get(j.id)||j.maxCalls;budget.addEventListener('input',()=>NovelJobsUI.budgets.set(j.id,budget.value));
    if(j.status==='running')action('暂停','pause');
    if(['paused','interrupted','failed'].includes(j.status)){const label=document.createElement('label');label.className='hint';label.textContent='调用上限 ';label.appendChild(budget);controls.appendChild(label);action('继续这个任务','resume');action('取消任务','cancel');}
    if(j.status==='completed'){const b=document.createElement('button');b.className='b b-sm';b.textContent=adopted?'打开书稿':'打开待审稿';b.addEventListener('click',async()=>{if(STATE.busy)return;const pid=j.projectId;await loadState();if(STATE.project?.id!==pid)return;const d=(STATE.drafts[j.step]||[]).find(d=>j.result.draftIds.includes(d.id));if(d)studioSetView({kind:'draft',step:j.step,id:d.id});else if(adopted&&STATE.assets.some(a=>a.id===adopted.id))studioSetView({kind:'asset',id:adopted.id});else toast('该候选已采用或被后续候选替换，请查看书稿目录。');});controls.appendChild(b);}
    card.appendChild(controls);
    const details=document.createElement('details');details.className='job-ledger';const summary=document.createElement('summary');summary.textContent='调用明细与用量说明';details.appendChild(summary);
    details.dataset.jobDetail=j.id+'-ledger';if(open.has(details.dataset.jobDetail))details.open=true;
    const note=document.createElement('p');note.className='hint';note.textContent=j.costNote+' 暂停会尝试终止在途请求，供应商仍可能计费。';details.appendChild(note);
    for(const[cIndex,c]of j.calls.entries()){const p=document.createElement('p');p.className='hint';p.textContent=(cIndex+1)+'. '+(jobStageLabel(c.stage))+' · '+({completed:'完成',running:'进行中',interrupted:'已中断',failed:'失败'}[c.status]||c.status)+' · '+Math.round((c.durationMs||0)/1000)+'秒 · '+(c.usage?c.usage.input+' / '+c.usage.output+' tokens':'用量未知');details.appendChild(p);}card.appendChild(details);host.appendChild(card);
  }
}
document.getElementById('taskProgressBtn')?.addEventListener('click',()=>{if(document.body.classList.contains('focus-mode'))document.getElementById('focusBtn').click();const panel=document.getElementById('generationJobs');panel.tabIndex=-1;panel.scrollIntoView({block:'start',behavior:'smooth'});panel.focus({preventScroll:true});});
setInterval(()=>{if(document.visibilityState!=='hidden')novelRefreshJobs();},1800);
novelRefreshJobs();
