// Strict wire decoder. No application, provider, worker or project dependency.
function decodeObject(raw){
 if(typeof raw!=='string'||raw.length>2000000)throw new Error('模型JSON文本无效或过大');
 const source=raw.trim();if(!source.startsWith('{')||!source.endsWith('}'))throw new Error('须为纯JSON对象，不接受代码块或说明包装');
 let index=0;const bad=message=>{throw new Error(message||'JSON格式无效');},space=()=>{while(/[\t\n\r ]/.test(source[index]||'x'))index++;};
 function string(){const start=index++;while(index<source.length){const c=source[index++];if(c==='"')return JSON.parse(source.slice(start,index));if(c==='\\')index++;}bad();}
 function value(depth){if(depth>128)bad('JSON嵌套过深');space();const c=source[index];
  if(c==='"'){string();return;}
  if(c==='{'){index++;space();const seen=new Set();if(source[index]==='}'){index++;return;}for(;;){space();if(source[index]!=='"')bad();const key=string();if(seen.has(key))bad('JSON字段重复：'+key);seen.add(key);space();if(source[index++]!==':')bad();value(depth+1);space();const next=source[index++];if(next==='}')return;if(next!==',')bad();}}
  if(c==='['){index++;space();if(source[index]===']'){index++;return;}for(;;){value(depth+1);space();const next=source[index++];if(next===']')return;if(next!==',')bad();}}
  const token=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(source.slice(index));if(!token)bad();if(/^-?\d/.test(token[0])&&!Number.isFinite(Number(token[0])))bad('JSON不允许非有限数值');index+=token[0].length;
 }
 value(0);space();if(index!==source.length)bad();return JSON.parse(source);
}
module.exports={decodeObject};
