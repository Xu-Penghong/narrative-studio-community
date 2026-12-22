// Pin this page to its originating project, even if another tab changes selection.
const TIMELINE_PROJECT = new URLSearchParams(window.location.search).get('projectId') || sessionStorage.getItem('ns-project-id');
const tq = id => document.getElementById(id);
function timelineUrl(route) { if(!TIMELINE_PROJECT)throw new Error('请先选择项目。');return route + '?projectId=' + encodeURIComponent(TIMELINE_PROJECT); }
async function timelineRequest(route, body) {
  if (!TIMELINE_PROJECT) throw new Error('请从书写工作台选择项目后再打开时间线。');
  const response = await fetch(timelineUrl(route), { method: body ? 'POST' : 'GET', headers: { 'X-Project-Id': TIMELINE_PROJECT, ...(body ? { 'Content-Type':'application/json' } : {}) }, ...(body ? { body:JSON.stringify(body) } : {}) });
  if (!response.ok) { let message='时间线请求失败：'+response.status; try { message=(await response.json()).error||message; } catch {} throw new Error(message); }
  return response.json();
}
function timelineClip(clip) {
  const node=document.createElement('div');node.className='clip';node.style.left=(90+Number(clip.start||0)*20)+'px';node.style.width=Math.max(90,Number(clip.duration||3)*20)+'px';
  node.textContent=(clip.scene||clip.assetId||'片段')+' · '+Number(clip.start||0)+' 秒 / '+Number(clip.duration||0)+' 秒';return node;
}
async function loadTimeline() {
  try {
    const [clips,state]=await Promise.all([timelineRequest('/api/timeline'),timelineRequest('/api/wizard/state')]);
    tq('projectName').textContent=state.project.name||'未命名故事';tq('board').replaceChildren();
    for(const [track,label] of [['video','画面'],['audio','音频'],['subtitle','字幕']]) { const row=document.createElement('div');row.className='track '+track;const title=document.createElement('div');title.className='track-label';title.textContent=label;row.appendChild(title);for(const clip of clips.filter(c=>c.track===track))row.appendChild(timelineClip(clip));tq('board').appendChild(row); }
    tq('timelineStatus').textContent=clips.length?'已加载当前项目的 '+clips.length+' 个片段。':'当前项目尚无片段。';
  } catch(error) { tq('timelineStatus').textContent=error.message; }
}
async function addTimelineClip() {
  const start=Number(tq('start').value),duration=Number(tq('duration').value),assetId=tq('assetId').value.trim();
  if(!assetId||!Number.isFinite(start)||start<0||!Number.isFinite(duration)||duration<=0){tq('timelineStatus').textContent='请填写素材 ID、非负开始时间和大于 0 的时长。';return;}
  tq('add').disabled=true;
  try { await timelineRequest('/api/timeline',{assetId,start,duration,track:tq('track').value,scene:'新镜头'});await loadTimeline(); }
  catch(error){tq('timelineStatus').textContent=error.message;}finally{tq('add').disabled=false;}
}
document.addEventListener('DOMContentLoaded',()=>{if(TIMELINE_PROJECT){tq('exportTimeline').href=timelineUrl('/api/export/timeline');tq('backToWorkbench').onclick=()=>sessionStorage.setItem('ns-project-id',TIMELINE_PROJECT);}else{tq('exportTimeline').setAttribute('aria-disabled','true');tq('add').disabled=true;}tq('reload').onclick=loadTimeline;tq('add').onclick=addTimelineClip;loadTimeline();});
