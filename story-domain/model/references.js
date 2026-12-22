const V=require('./vocabulary');
const {validateState}=require('../kernel/state');
const {clone,check}=require('../kernel/common');
function references(state){
 validateState(state);const forward=new Map(),shortForward=new Map(),reverse=new Map();
 for(const [kind,{prefix}] of Object.entries(V.entities)){
   state[kind].slice().sort((a,b)=>a.id.localeCompare(b.id)).forEach((row,index)=>{const short=prefix+(index+1),label=[...(kind==='facts'?row.text:row.name).replace(/\s+/g,' ')].slice(0,48).join(''),ref=short+':'+label;forward.set(row.id,ref);shortForward.set(row.id,short);reverse.set(ref,{id:row.id,kind});reverse.set(short,{id:row.id,kind});});
 }
 return {forward,shortForward,reverse};
}
const referenceFields=Object.fromEntries(Object.entries(require('../kernel/actions').fields).filter(([,f])=>f.group).map(([name,f])=>[name,f.group]));
function decodeEvents(state,events,declared=new Map(),sourceState=state){
 check(Array.isArray(events),'事件须为数组');check(sourceState.projectId===state.projectId,'引用来源不属于当前项目');const {reverse}=references(sourceState);for(const [key,bound]of declared){check(!reverse.has(key)&&new RegExp(V.identifiers.creationKey.pattern).test(key)&&state[bound.kind]?.some(row=>row.id===bound.id),'新增引用须来自本次已编译实体','invalid_declared_reference',{key});reverse.set(key,bound);}
 const resolve=(value,kind)=>{const bound=reverse.get(value);if(bound){check(bound.kind===kind,'事件引用类型不符：'+value,'reference_type_mismatch',{value,expectedKind:kind,actualKind:bound.kind});return bound.id;}if(state[kind].some(row=>row.id===value))return value;check(false,'事件引用未在本次输入登记：'+value,'unknown_reference',{value,expectedKind:kind});};
 return events.map(event=>{check(event&&typeof event==='object'&&!Array.isArray(event),'事件须为对象');return Object.fromEntries(Object.entries(event).map(([key,value])=>[key,referenceFields[key]?(Array.isArray(value)?value.map(id=>resolve(id,referenceFields[key])):resolve(value,referenceFields[key])):clone(value)]));});
}

module.exports={references,decodeEvents};
