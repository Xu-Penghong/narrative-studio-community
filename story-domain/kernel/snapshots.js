// Domain identities and incremental state. No model protocol, prompts,
// provider calls, repository access, or assumptions about unwritten plot.
const {entityId}=require('./state');
const groups={world:['time','object','fact','deadline'],characters:['knowledge','relationship','condition','goal'],chapter:['event','thread','promise']};
const empty=()=>({world:[],characters:[],chapter:[]});
// An opaque story identity, not a filename, URL slug or executable symbol.
const keyLimit=96;
const isKey=value=>typeof value==='string'&&value.trim().length>0&&[...value].length<=keyLimit;
const check=(ok,message)=>{if(!ok)throw Error('故事快照：'+message);};
function merge(base,delta,source){
 const result=structuredClone(base),all=new Map(Object.entries(result).flatMap(([g,rows])=>rows.map(r=>[r.key,{g,r}])));
 for(const group of Object.keys(groups))for(const row of delta[group]){
  const prior=all.get(row.key);
  check(!prior||prior.g===group&&prior.r.kind===row.kind&&JSON.stringify(prior.r.subjectIds)===JSON.stringify(row.subjectIds),'同一身份不能改换类别或人物；新事项须用新键');
  const {originQuote,...fields}=row;
  const evidence={...source,quote:row.quote};
  const next={...fields,origin:prior?.r.origin||{...source,quote:originQuote||row.quote},source:evidence};
  const index=result[group].findIndex(r=>r.key===row.key);
  if(index<0)result[group].push(next);else result[group][index]=next;
  all.set(row.key,{g:group,r:next});
 }
 return result;
}
function projectKnowledge(kernel,snapshots){
 const result=structuredClone(kernel);
 for(const row of snapshots.characters.filter(r=>r.kind==='knowledge'&&['established','reported','uncertain'].includes(r.status))){
  const person=result.characters.find(p=>p.id===row.subjectIds[0]);if(!person)continue;
  const id=entityId(kernel.projectId,'fact','snapshot-'+row.key);
  result.facts.push({id,text:row.value,kind:({established:'verified',reported:'claim',uncertain:'hypothesis'})[row.status],locationId:null});person.knownFactIds.push(id);
 }
 return result;
}
module.exports={groups,empty,merge,projectKnowledge,keyLimit,isKey};
