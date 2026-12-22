// Story time is an anchored coordinate, not chapter order or wall-clock time.
const {digest}=require('./state');
const fail=m=>{throw Error('故事时钟：'+m);};
const clone=x=>structuredClone(x),integer=(n,min=-1e8,max=1e8)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function point(p){if(!p||!(p.day===null||integer(p.day))||!(p.minute===null||integer(p.minute,0,1439)))fail('时刻坐标无效');return {day:p.day,minute:p.minute};}
function epoch(s){if(s===null)return null;if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))fail('日历起点格式无效');const d=new Date(s+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==s)fail('日历日期不存在');return s;}
function shift(p,{days=0,minutes=0,years=0}={},calendar=null){
 p=point(p);if(!integer(days)||!integer(minutes)||!integer(years,-9998,9998))fail('时间跨度须为整数');
 if(p.day===null){if(days||minutes||years)fail('未知时刻不能暗中推算，须明确选择已知锚点或未知跳时');return p;}
 if(minutes&&p.minute===null)fail('没有小时依据，不能推算分钟');
 let day=p.day;
 if(years){if(!calendar)fail('按年跨越需要日历起点；没有日历时可选择相对天数或未定年代锚点');const start=+new Date(calendar+'T00:00:00Z'),d=new Date(start+day*86400000),month=d.getUTCMonth(),date=d.getUTCDate(),year=d.getUTCFullYear()+years;if(year<1||year>9999)fail('日历跨度越界');d.setUTCDate(1);d.setUTCFullYear(year);d.setUTCMonth(month);const last=new Date(+d);last.setUTCMonth(month+1);last.setUTCDate(0);d.setUTCDate(Math.min(date,last.getUTCDate()));day=Math.round((+d-start)/86400000);}
 const minute=p.minute===null?null:p.minute+minutes;const result={day:day+days+(minute===null?0:Math.floor(minute/1440)),minute:minute===null?null:((minute%1440)+1440)%1440};return point(result);
}
function compare(a,b){if(a.day===null||b.day===null)return null;if(a.day!==b.day)return Math.sign(a.day-b.day);if(a.minute===null||b.minute===null)return null;return Math.sign(a.minute-b.minute);}
function calendarOffset(state,date,base=state.current){if(!state.epochDate||typeof date!=='string'||base.day===null)fail('日历跳转需要日历起点和已知参照日');return Math.round((+new Date(epoch(date)+'T00:00:00Z')-+new Date(state.epochDate+'T00:00:00Z'))/86400000)-base.day;}
function create({epochDate=null,anchors=[],currentId,commitments=[],background},projectId){
 if(!projectId||!Array.isArray(anchors)||anchors.length>100||!Array.isArray(commitments)||commitments.length>100)fail('初始化资料无效');
 const ids=new Set();for(const a of anchors){if(!a.id||ids.has(a.id)||typeof a.label!=='string'||!a.source)fail('时间锚点无效或重复');ids.add(a.id);point(a);}
 const at=anchors.find(a=>a.id===currentId);if(!at)fail('当前时间锚点不存在');
 const state={version:1,projectId,epochDate:epoch(epochDate),anchors:clone(anchors),current:{...point(at),label:at.label},commitments:[],stack:[],events:[],...(background===undefined?{}:{background:clone(background)})};
 validateBackground(state);
 for(const c of commitments)declare(state,c,c.source);return state;
}
// Background is an explicit reading selection, not inferred from a point's
// sign or precision. Several descriptions may share the same compiled point.
function validateBackground(state){
 if(!Object.hasOwn(state,'background'))return;
 if(!Array.isArray(state.background)||state.background.length>100)fail('背景时间记录无效');
 const ids=new Set(state.anchors.map(a=>a.id));
 for(const row of state.background){
  if(!row||Array.isArray(row)||Object.keys(row).sort().join(',')!=='anchorId,label'||typeof row.anchorId!=='string'||!ids.has(row.anchorId)||typeof row.label!=='string'||!row.label.trim())fail('背景时间出处或描述无效');
 }
}
function declare(state,c,source){
 const hasDeadline=Object.hasOwn(c,'deadline');
 if(!c.id||state.commitments.some(v=>v.id===c.id)||!['plan','promise','deadline'].includes(c.kind)||typeof c.label!=='string'||!c.label.trim()||typeof c.mutable!=='boolean'||(hasDeadline?Object.hasOwn(c,'afterDays'):!(c.afterDays===null||integer(c.afterDays,0))))fail('计划或约定格式无效');
 const origin=state.anchors.find(a=>a.id===c.originId);if(!origin)fail('约定缺少发生时刻');
 const record={id:c.id,kind:c.kind,label:c.label,mutable:c.mutable,origin:{id:origin.id,...point(origin),label:origin.label,source:clone(origin.source)},originalAfterDays:hasDeadline?null:c.afterDays,...(hasDeadline?{deadline:clone(c.deadline)}:{}),status:'open',revisions:[],source:clone(source)};
 record.due=originalDue(state,record);
 state.commitments.push(record);
}
// New readings separate the agreement's occurrence (origin) from the basis
// of its deadline. Older saved clocks keep their original duration contract.
function originalDue(state,c){
 if(!Object.hasOwn(c,'deadline'))return c.originalAfterDays===null||c.origin.day===null?{day:null,minute:null}:shift(c.origin,{days:c.originalAfterDays});
 const d=c.deadline,keys=d&&typeof d==='object'&&!Array.isArray(d)?Object.keys(d).sort().join(','):'';
 if(d?.kind==='unknown'&&keys==='kind')return {day:null,minute:null};
 let anchorId;
 if(d?.kind==='elapsed'&&keys==='days,fromId,kind'&&integer(d.days,0))anchorId=d.fromId;
 else if(d?.kind==='fixed'&&keys==='atId,kind')anchorId=d.atId;
 else fail('期限依据格式无效');
 if(typeof anchorId!=='string'||!anchorId)fail('期限依据缺少时间出处');
 const anchor=state.anchors.find(a=>a.id===anchorId);if(!anchor)fail('期限依据时刻不存在');
 const at=point(anchor);
 return d.kind==='fixed'||at.day===null?at:shift(at,{days:d.days});
}
// Both historical reading and legacy scene commits use this same operation.
// The occurrence time is evidence; only the previous due point is arithmetic input.
function postponeInPlace(state,{id,days,at,source,status='accepted'}){
 const c=state.commitments.find(c=>c.id===id);if(!c)fail('约定不存在');
 at=point(at);
 if(!['accepted','proposed'].includes(status)||status==='accepted'&&!c.mutable||c.status!=='open'||!integer(days,1)||!source?.sourceId||typeof source.quote!=='string'||!source.quote.trim())fail('不可延期、已完成或延期资料无效');
 const prior=[c.origin,...c.revisions.map(r=>r.at)];
 if(prior.some(p=>compare(at,p)===-1))fail('延期记录不能倒序或早于原约定');
 const previous=clone(c.due),due=previous.day===null?{day:null,minute:previous.minute}:shift(previous,{days});
 c.revisions.push({type:status==='accepted'?'postpone':'propose',days,previous,due:clone(due),at:clone(at),source:clone(source)});
 if(status==='accepted')c.due=due;
}
function postpone(input,change){const state=validate(input,input.projectId);postponeInPlace(state,change);return validate(state,input.projectId);}
function validate(state,projectId){
 if(!state||state.version!==1||state.projectId!==projectId||!Array.isArray(state.stack)||state.stack.length>16||!Array.isArray(state.events)||!Array.isArray(state.commitments)||!Array.isArray(state.anchors))fail('时钟不属于本项目或格式无效');epoch(state.epochDate);point(state.current);
 const ids=new Set();for(const a of state.anchors){if(!a.id||ids.has(a.id))fail('重复时间锚点');ids.add(a.id);point(a);}
 validateBackground(state);
 const cs=new Set();for(const c of state.commitments){if(!c.id||cs.has(c.id)||!ids.has(c.origin?.id)||!['plan','promise','deadline'].includes(c.kind)||!['open','fulfilled'].includes(c.status)||!Array.isArray(c.revisions))fail('约定记录无效');cs.add(c.id);point(c.origin);point(c.due);const origin=state.anchors.find(a=>a.id===c.origin.id);if(origin.day!==c.origin.day||origin.minute!==c.origin.minute)fail('约定发生时刻被改写');if(!(c.originalAfterDays===null||integer(c.originalAfterDays,0))||Object.hasOwn(c,'deadline')&&c.originalAfterDays!==null||typeof c.mutable!=='boolean')fail('期限跨度无效');let expected=originalDue(state,c),priorTimes=[c.origin];for(const r of c.revisions){point(r.at);if(priorTimes.some(p=>compare(r.at,p)===-1))fail('延期记录不能倒序或早于原约定');priorTimes.push(r.at);if(r.type==='postpone'||r.type==='propose'){point(r.previous);point(r.due);if(r.type==='postpone'&&!c.mutable||r.previous.day!==expected.day||r.previous.minute!==expected.minute)fail('延期轨迹无效');if(r.days!==undefined){if(!integer(r.days,1))fail('延期跨度无效');const next=expected.day===null?{day:null,minute:expected.minute}:shift(expected,{days:r.days});if(next.day!==r.due.day||next.minute!==r.due.minute)fail('延期必须从旧到期点计算');}else if(r.type==='propose'||compare(r.due,r.previous)!==1)fail('延期轨迹无效');if(r.type==='postpone')expected=point(r.due);}else if(r.type!=='fulfill')fail('未知期限修订');}if(expected.day!==c.due.day||expected.minute!==c.due.minute)fail('到期点不能绕过延期记录重置');}
 for(const frame of state.stack){point(frame.current);if(!Array.isArray(frame.commitments))fail('叙述返回点无效');}return clone(state);
}
function enter(input,directive,sceneId){
 const state=validate(input,input.projectId),d=directive;
 if(!d||!['continue','advance','cut','flashback','flashforward','return'].includes(d.mode)||!(d.anchorId===null||typeof d.anchorId==='string')||!integer(d.durationMinutes,0,10080)||typeof d.label!=='string'||!d.label.trim())fail('场景时间选择无效');
 if(!(d.atMinute===null||integer(d.atMinute,0,1439)))fail('指定场景钟点无效');
 for(const k of ['days','minutes','years'])if(!integer(d[k]))fail('场景跨度无效');
 if(d.mode==='continue'&&(d.days||d.minutes||d.years))fail('原时刻承接不能夹带跳时');
 if(d.mode==='return'){if(d.anchorId!==null||d.days||d.minutes||d.years||d.atMinute!==null||!state.stack.length)fail('返回必须有倒叙/预叙返回点');const frame=state.stack.pop();state.current=frame.current;state.commitments=frame.commitments;}
 else {
  const anchor=d.anchorId===null?state.current:state.anchors.find(a=>a.id===d.anchorId)||(()=>{const c=state.commitments.find(c=>'$due:'+c.id===d.anchorId);return c?{...c.due,label:c.label+'到期'}:null;})();if(!anchor)fail('跳转锚点不存在');
  let target=d.target?point(d.target):shift(anchor,{days:d.days,years:d.years},state.epochDate);if(d.atMinute!==null){if(target.day===null||d.minutes)fail('指定钟点须有日期，且不能同时推算分钟');target.minute=d.atMinute;}else target=shift(target,{minutes:d.minutes},state.epochDate);const order=compare(target,state.current);
  if(d.mode==='continue'&&(target.day!==state.current.day||target.minute!==state.current.minute))fail('承接只能引用当前同一时刻');
  if(['continue','advance','cut'].includes(d.mode)&&order===-1)fail('回到更早年代须明确使用倒叙，不改变主线时钟');
  if(d.mode==='flashback'&&order===1||d.mode==='flashforward'&&order===-1)fail('叙述方向与目标时刻相反');
  if(['flashback','flashforward'].includes(d.mode)){if(state.stack.length>=16)fail('嵌套叙述过深');state.stack.push({current:clone(state.current),commitments:clone(state.commitments)});}
  state.current={...target,label:d.label};
 }
 const start=clone(state.current),end={...shift(start,{minutes:d.durationMinutes},state.epochDate),label:d.mode==='return'?start.label:d.label};
 const anchorId=sceneId+':start';if(state.anchors.some(a=>a.id===anchorId))fail('场景时间编号重复');state.anchors.push({id:anchorId,...start,source:{pendingScene:sceneId}});
 return {beforeHash:digest(input),state,start,end,sceneId,directive:clone(d),view:{...describe(state,start,end),transition:d.mode}};
}
function displayPoint(state,p){const value={...p,storyDay:p.day===null?null:p.day+1};if(state.epochDate&&p.day!==null){const d=new Date(+new Date(state.epochDate+'T00:00:00Z')+p.day*86400000);value.date=d.toISOString().slice(0,10);}if(p.day===null&&p.minute!==null)value.label='日期未定 '+String(Math.floor(p.minute/60)).padStart(2,'0')+':'+String(p.minute%60).padStart(2,'0');if(p.day!==null)value.label=(value.date||'故事第'+(p.day+1)+'天')+(p.minute===null?'（未定具体钟点）':' '+String(Math.floor(p.minute/60)).padStart(2,'0')+':'+String(p.minute%60).padStart(2,'0'));return value;}
function describe(state,start=state.current,end=state.current){
 const display=p=>displayPoint(state,p);
 return {start:display(start),end:display(end),narration:state.stack.length?'非主线叙述，返回后恢复主线时钟':'主线',returnTo:state.stack.length?display(state.stack.at(-1).current):null,
 commitments:state.commitments.map(({source,revisions,...c})=>({...c,origin:display({id:c.origin.id,day:c.origin.day,minute:c.origin.minute}),revisions:revisions.map(({source,...r})=>r),due:display(c.due),remainingDays:c.due.day===null||start.day===null?null:c.due.day-start.day,expired:c.status!=='open'?false:compare(start,c.due)===null?null:compare(start,c.due)===1})),
 rule:'day是相对故事起点的坐标，storyDay=day+1，章号不是天数。到期不等于完成；计划和承诺保持其性质。倒叙/预叙不能自动让主线人物得知其中内容。'};
}
function commit(input,transition,passages){
 if(digest(input)!==transition.beforeHash)fail('场景期间时钟已变化');const state=clone(transition.state),content=passages.map(p=>p.text).join('\n\n');
 const source={sourceId:transition.sceneId,quote:content,contentHash:digest(content)};state.anchors.find(a=>a.id===transition.sceneId+':start').source=clone(source);
 let actionIndex=0;
 for(const p of passages)for(const a of p.timeActions||[]){if(!integer(a.elapsedMinutes,0,transition.directive.durationMinutes))fail('时间行动超出本场范围');const at={...shift(transition.start,{minutes:a.elapsedMinutes},state.epochDate),label:transition.directive.label};const evidence={sourceId:transition.sceneId,quote:p.text};
  if(a.type==='declare'){const originId=transition.sceneId+':action:'+(++actionIndex);state.anchors.push({id:originId,...at,source:clone(evidence)});declare(state,{id:a.id,kind:a.kind,label:a.label,mutable:a.mutable,originId,afterDays:a.days},evidence);}
  else {const c=state.commitments.find(c=>c.id===a.id);if(!c)fail('约定不存在');if(compare(at,c.origin)===-1)fail('不能在约定建立以前改变它');
   if(a.type==='postpone'){postponeInPlace(state,{id:a.id,days:a.days,at,source:evidence});}
   else if(a.type==='fulfill'){if(c.status!=='open')fail('不能重复完成约定');c.status='fulfilled';c.revisions.push({type:'fulfill',at:clone(at),source:evidence});}
   else fail('未知时间行动');
  }
  state.events.push({type:a.type,commitmentId:a.id,at:clone(at),narrativeDepth:state.stack.length,source:evidence});
 }
 state.current=clone(transition.end);state.events.push({type:'scene',mode:transition.directive.mode,at:clone(transition.start),end:clone(transition.end),narrativeDepth:state.stack.length,source});return state;
}
module.exports={create,validate,shift,compare,enter,commit,postpone,originalDue,describe,displayPoint,calendarOffset};
