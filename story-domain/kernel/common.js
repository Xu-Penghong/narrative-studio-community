const {createHash}=require('node:crypto');
const V=require('./vocabulary'),entityPattern=new RegExp(V.identifiers.entity.pattern);
const clone=value=>structuredClone(value);
function check(ok,message,code='invalid_domain_value',details={}){if(!ok)throw Object.assign(new Error(message),{storyStateValidation:true,domainIssue:{code,message,details}});}
function plain(value,label){check(value&&typeof value==='object'&&!Array.isArray(value),label+'必须为对象');}
function keys(value,required,optional=[],label='对象'){plain(value,label);check(required.every(k=>Object.hasOwn(value,k))&&Object.keys(value).every(k=>required.includes(k)||optional.includes(k)),label+'字段不完整或越界');}
function id(value,label){check(typeof value==='string'&&entityPattern.test(value),label+'编号无效');}
function text(value,label){check(typeof value==='string'&&value.trim()&&value.length<=10000,label+'须为非空文字');}
function sourceProse(value){check(typeof value==='string'&&value.trim()&&value.length<=120000,'事件来源正文须为完整非空文本，最多120000字符');}
function rows(value,label){check(Array.isArray(value)&&value.length<=2000,label+'须为最多2000项数组');}
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));return value;}
const digest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
function entityId(projectId,kind,creationKey){id(projectId,'项目');check(['object','fact','location'].includes(kind),'实体类型无效');id(creationKey,'创建');return kind+'-'+digest([1,projectId,kind,creationKey]).slice(0,32);}
function indexes(state){return Object.fromEntries(['characters','locations','objects','facts'].map(key=>[key,new Map(state[key].map(row=>[row.id,row]))]));}
function sceneOf(locationId,locations){
  if(locationId===null)return null;const seen=new Set();let location=locations.get(locationId);
  while(location){check(!seen.has(location.id),'地点层级不能循环');seen.add(location.id);if(location.kind==='scene')return location.id;location=locations.get(location.parentId);}
  throw Object.assign(new Error('存放地点缺少有效场景'),{storyStateValidation:true});
}

module.exports={clone,check,plain,keys,id,text,sourceProse,rows,canonical,digest,entityId,indexes,sceneOf};
