const {test}=require('node:test'),assert=require('node:assert/strict');
const D=require('./story-domain/model/chapter-draft'),F=require('./story-domain/model/writing-focus'),{createState}=require('./story-domain/kernel/state');
function prepared(id='focus-test') {return D.prepare({version:1,state:createState({projectId:id,characters:[{id:'a',name:'甲',locationId:null,destinationId:null,knownFactIds:[]}],objects:[],locations:[],facts:[]}),viewpointId:'a',setting:'合成原文',chapterIntent:'取来软衬并实际试穿。是否保留旧袍由人物决定。',minimumCharacters:1,targetCharacters:100,authorContext:{world:[],acceptedChapters:[{assetId:id+'-one',number:1,revision:1,content:'那件软衬挂在门后的木钩上。\n\n乙还没有去取。'}]}});}
test('planning can select original requests and source identity but has no replacement text channel',()=>{
 const p=prepared(),c=F.catalog(p),selection={taskIds:[c.tasks[0].id],sourceIds:[c.sources.find(s=>s.text.includes('木钩')).id]},before=structuredClone(p);
 const plan=F.compile(selection,p),writer=JSON.parse(D.draftPrompt(p,selection).user);
 assert.equal(plan.tasks[0].text,'取来软衬并实际试穿。');assert.equal(plan.sources[0].text,'那件软衬挂在门后的木钩上。');assert.deepEqual(writer.tentativePlan,plan);assert.ok(writer.task.chapterRequest.includes('是否保留旧袍由人物决定。'));assert.deepEqual(p,before);
 for(const mutation of [{...selection,sceneTask:'改成决定是否试穿'},{...selection,sourceIds:['不存在的卷料']},{...selection,taskIds:[]},{...selection,taskIds:['request:1','request:1']}])assert.throws(()=>F.compile(mutation,p));
 assert.throws(()=>F.compile(selection,prepared('another-project')));
});
test('selection is not progress or a fabricated action and does not remove the full author request',()=>{
 const p=prepared(),selection={taskIds:['request:2'],sourceIds:[]},body=JSON.parse(D.draftPrompt(p,selection,{segments:[{content:'甲还没有拿到软衬。'}],index:2}).user);
 assert.equal(body.continuity.liveScene.content,'甲还没有拿到软衬。');assert.ok(body.task.chapterRequest.includes('实际试穿'));assert.equal(body.tentativePlan.completed,undefined);
 const schema=D.planPrompt(p).schema;assert.deepEqual(schema.required,['taskIds','sourceIds']);assert.equal(schema.additionalProperties,false);
});
