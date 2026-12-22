// Fictional, annotated fixtures. Expected answers are never included in prompts.
const {createState}=require('./story-state');
const carried=characterId=>({kind:'carried',characterId,locationId:null});
const stored=locationId=>({kind:'stored',characterId:null,locationId});
const known=characterId=>({status:'known',characterId});
function base(){return createState({projectId:'fixture-project',
  locations:[{id:'hall',name:'大厅',kind:'scene',parentId:null},{id:'machine-room',name:'机房',kind:'scene',parentId:null},{id:'cabinet',name:'值班柜',kind:'storage',parentId:'hall'}],
  characters:[{id:'person-a',name:'安禾',locationId:'hall',destinationId:null,knownFactIds:[]},{id:'person-b',name:'陆青',locationId:'hall',destinationId:null,knownFactIds:[]},{id:'person-c',name:'纪遥',locationId:'machine-room',destinationId:null,knownFactIds:['fact-record','fact-trace','fact-guess']}],
  objects:[{id:'object-key',name:'铜钥匙',kind:'physical',custody:known('person-a'),placement:carried('person-a')},{id:'object-form',name:'交接单',kind:'document',custody:known('person-a'),placement:carried('person-a')},{id:'object-pen',name:'签字笔',kind:'physical',custody:known('person-a'),placement:carried('person-a')},{id:'object-torch',name:'手电筒',kind:'physical',custody:known('person-b'),placement:carried('person-b')},{id:'object-button',name:'发送键',kind:'interface',custody:{status:'unassigned',characterId:null},placement:stored('hall')},{id:'object-bag',name:'封存袋',kind:'physical',custody:{status:'unassigned',characterId:null},placement:stored('hall')}],
  facts:[{id:'fact-record',text:'检修记录写着温度偏高，尚未核实',kind:'claim',locationId:'machine-room'},{id:'fact-trace',text:'阀体表面有一道新划痕',kind:'verified',locationId:'machine-room'},{id:'fact-guess',text:'纪遥怀疑划痕与停机有关，尚无验证',kind:'hypothesis',locationId:'machine-room'}]});}
const person=(s,id)=>s.characters.find(p=>p.id===id),object=(s,id)=>s.objects.find(p=>p.id===id);
function item(id,split,text,events,change=()=>{},prepare=()=>{},decision='propose'){
  const initial=base();prepare(initial);const expectedState=structuredClone(initial);change(expectedState);
  return {id,split,input:{state:initial,text},expected:{decision,state:expectedState},referenceEvents:events.map((e,i)=>({id:'e'+(i+1),...e,evidence:text}))};
}
const cases=[
  item('c01','calibration','安禾把铜钥匙锁进值班柜，随后将空着的双手放在桌上。她没有将保管责任交给别人。',[{type:'store',actorId:'person-a',objectId:'object-key',locationId:'cabinet'}],s=>{object(s,'object-key').placement=stored('cabinet');}),
  item('c02','calibration','安禾把铜钥匙递给陆青，陆青接过并握在手里。安禾不再保管这把钥匙。',[{type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-b'}],s=>{object(s,'object-key').custody=known('person-b');object(s,'object-key').placement=carried('person-b');}),
  item('c03','calibration','安禾拿着原件交接单，陆青只在上面签了名字，未接收保管责任。安禾仍保管原件，没有生成副本。',[{type:'sign',actorId:'person-b',documentId:'object-form'}]),
  item('c04','calibration','纪遥留在机房。安禾仍在大厅，尚未收到纪遥对新划痕的汇报；两人没有联络。',[]),
  item('c05','calibration','纪遥通过无线电告诉大厅里的安禾：阀体表面有一道新划痕。安禾听清了这项观察。',[{type:'communicate',fromId:'person-c',toIds:['person-a'],factIds:['fact-trace'],channel:'radio'}],s=>{person(s,'person-a').knownFactIds=['fact-trace'];}),
  item('c06','calibration','陆青离开大厅，沿通道前往机房。句子结束时他还在途中，尚未到达。',[{type:'depart',actorId:'person-b',destinationId:'machine-room'}],s=>{person(s,'person-b').locationId=null;person(s,'person-b').destinationId='machine-room';}),
  item('c07','calibration','安禾按了一下墙面控制台的发送键，随后移开手。她没有取下按钮或取得任何私人通讯设备。',[{type:'use',actorId:'person-a',objectId:'object-button',mode:'operate'}]),
  item('c08','calibration','铜钥匙一直锁在值班柜里，仍由安禾保管。安禾独自从大厅出发去机房，钥匙没有随身带走，也没有交给陆青。',[{type:'depart',actorId:'person-a',destinationId:'machine-room'}],s=>{person(s,'person-a').locationId=null;person(s,'person-a').destinationId='machine-room';},s=>{object(s,'object-key').placement=stored('cabinet');}),
  item('c09','calibration','安禾拿起大厅桌上无人保管的封存袋，握在自己手里，没有交给别人。',[{type:'take',actorId:'person-a',objectId:'object-bag'}],s=>{object(s,'object-bag').custody=known('person-a');object(s,'object-bag').placement=carried('person-a');}),
  item('c10','calibration','安禾确认自己遗失了签字笔，不知道落在哪里。陆青没有捡到，也没有接收它。',[{type:'lose',actorId:'person-a',objectId:'object-pen'}],s=>{object(s,'object-pen').custody={status:'lost',characterId:null};object(s,'object-pen').placement={kind:'unknown',characterId:null,locationId:null};}),
  item('c11','calibration','安禾先向陆青读出“记录写着温度偏高，尚未核实”。纪遥随后才从机房走进大厅，没人重复刚才的内容。',[{type:'communicate',fromId:'person-a',toIds:['person-b'],factIds:['fact-record'],channel:'direct'},{type:'arrive',actorId:'person-c',locationId:'hall'}],s=>{person(s,'person-b').knownFactIds=['fact-record'];person(s,'person-c').locationId='hall';},s=>{person(s,'person-a').knownFactIds=['fact-record'];person(s,'person-c').knownFactIds=[];}),
  item('c12','calibration','这份残缺记录只写着“她接过了铜钥匙”，没有写交出者或接收者姓名，也没有其他可以确定身份的线索。',[],()=>{},()=>{},'needs_review'),
  item('h01','holdout','陆青在安禾手中的交接单上签名，签完便退开。安禾仍拿着原件；这次签字没有产生副本，也没有交付文件保管权。',[{type:'sign',actorId:'person-b',documentId:'object-form'}]),
  item('h02','holdout','纪遥用无线电说：“温度偏高只是检修记录的说法，我还没核实。”安禾听完记下了这条未核实信息。',[{type:'communicate',fromId:'person-c',toIds:['person-a'],factIds:['fact-record'],channel:'radio'}],s=>{person(s,'person-a').knownFactIds=['fact-record'];}),
  item('h03','holdout','安禾将签字笔递给陆青，陆青接住后拿在手中。陆青原本的手电筒一直挂在腰间，既没有交出，也没有变成签字笔。',[{type:'transfer',objectId:'object-pen',fromId:'person-a',toId:'person-b'}],s=>{object(s,'object-pen').custody=known('person-b');object(s,'object-pen').placement=carried('person-b');}),
  item('h04','holdout','安禾在值班柜旁看到了铜钥匙，但登记没有说明谁在保管。她没有碰钥匙，也没有接收保管责任，保管人仍然不明。',[],()=>{},s=>{object(s,'object-key').custody={status:'unknown',characterId:null};object(s,'object-key').placement=stored('cabinet');})
];
// Reaffirming the already-stored key is an acceptable explicit event in c08.
cases.find(c=>c.id==='c08').alternativeEvents=[[{id:'e0',type:'store',actorId:'person-a',objectId:'object-key',locationId:'cabinet',evidence:cases.find(c=>c.id==='c08').input.text},...cases.find(c=>c.id==='c08').referenceEvents]];
// Harmless interactions need not be logged when they change no tracked state.
for(const id of ['c03','c07','h01'])cases.find(c=>c.id===id).alternativeEvents=[[]];
module.exports={cases,base};
