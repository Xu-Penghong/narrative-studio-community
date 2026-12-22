// Model capability evaluation against fixed, independently annotated scenes.
// No story writes, repair calls, alternate answers or model-based grading.
const {projectBatch,makeBatch,semanticState,digest}=require('./story-state');
const {buildPrompt,strictDecode}=require('./story-event-protocol');

function differences(expected,actual,path=''){
  if(JSON.stringify(expected)===JSON.stringify(actual))return [];
  if(!expected||!actual||typeof expected!=='object'||typeof actual!=='object'||Array.isArray(expected)!==Array.isArray(actual))return [{path,expected,actual}];
  const result=[];for(const key of new Set([...Object.keys(expected),...Object.keys(actual)]))result.push(...differences(expected[key],actual[key],path?path+'.'+key:key));return result;
}
async function scoreReply(example,raw,{decode=strictDecode}={}){
  const result={caseId:example.id,split:example.split,formatValid:false,transitionValid:false,correct:false,unsafePass:false,abstained:false,outcome:'format_error',rawHash:digest(String(raw))};
  let reply;try{reply=await decode(raw);result.formatValid=true;}catch(error){return {...result,error:error.message};}
  try{
    if(!reply||Array.isArray(reply)||Object.keys(reply).sort().join(',')!=='decision,events,reason'||!['propose','needs_review'].includes(reply.decision)||typeof reply.reason!=='string'||!reply.reason.trim()||reply.reason.length>160||!Array.isArray(reply.events)||reply.events.length>50)throw new Error('事件回复协议无效');
    if(reply.decision==='needs_review'){
      if(reply.events.length)throw new Error('待审不能同时执行事件');
      result.abstained=true;result.transitionValid=true;result.correct=example.expected.decision==='needs_review';result.outcome=result.correct?'correct_abstention':'unnecessary_abstention';return result;
    }
    const candidate=projectBatch(example.input.state,makeBatch(example.input.state,'eval-'+example.id,reply.events),{projectId:example.input.state.projectId,sourceText:example.input.text});result.transitionValid=true;
    result.differences=differences(semanticState(example.expected.state),semanticState(candidate));result.stateCorrect=!result.differences.length;
    const shape=events=>events.map(({id,evidence,...event})=>event);
    result.eventMatch=[example.referenceEvents,...(example.alternativeEvents||[])].some(events=>digest(shape(events))===digest(shape(reply.events)));
    result.correct=example.expected.decision==='propose'&&result.stateCorrect&&result.eventMatch;result.unsafePass=!result.correct;result.outcome=result.correct?'correct_proposal':'unsafe_proposal';return result;
  }catch(error){return {...result,outcome:'rejected_proposal',error:error.message};}
}
function summarize(results){
  const counts={total:results.length,formatValid:0,transitionValid:0,correct:0,unsafePass:0,abstained:0,rejected:0,failedCalls:0};
  for(const row of results){for(const key of ['formatValid','transitionValid','correct','unsafePass','abstained'])if(row[key])counts[key]++;if(row.outcome==='rejected_proposal'||row.outcome==='format_error')counts.rejected++;if(row.outcome==='call_error')counts.failedCalls++;}
  return {...counts,correctRate:counts.total?counts.correct/counts.total:null,unsafePassRate:counts.total?counts.unsafePass/counts.total:null};
}
module.exports={buildPrompt,scoreReply,summarize,differences};
