// Original novel briefs. Canon and opening continuity are author inputs;
// discovery metadata remains a proposal until supported by the drafted story.
// No fixed opening, scene count, reconciliation, or outcome is prescribed.
const {createState}=require('../story-domain/kernel/state');
const person=(id,name,locationId,knownFactIds)=>({id,name,locationId,destinationId:null,knownFactIds});
const scene=(id,name,parentId=null)=>({id,name,kind:'scene',parentId});
const carried=(id,name,kind,holder)=>({id,name,kind,custody:{status:'known',characterId:holder},placement:{kind:'carried',characterId:holder,locationId:null}});
const creativeScope='允许不矛盾的工作、家庭日常过去和当前新发现，可在正文同次首次创作，无需事前逐项申报。重要新背景、发现或变化可在同次draftIntroductions中声明；该声明本身不是已经发生、已经核实或人物已经知道的证据。';

const ropewayState=createState({
 projectId:'discovery-stopped-ropeway',
 locations:[scene('lower-station','旧货索道下站'),scene('control-room','下站值守室','lower-station'),scene('path-mouth','检修道口'),scene('second-pylon','第二支架')],
 characters:[
  person('qiao-wei','乔未','lower-station',['line-retired','switch-open','dispatch-time','dispatch-overwrite']),
  person('lin-sun','林隼','path-mouth',['line-retired']),
  person('yao-lan','姚岚','control-room',['line-retired','switch-open','scrape-heard','scrape-belief'])
 ],
 objects:[
  carried('dispatch-original','事故调度单原件','document','qiao-wei'),
  carried('patrol-radio','巡线对讲机','physical','qiao-wei'),
  {id:'station-switch',name:'下站主闸',kind:'interface',custody:{status:'known',characterId:'yao-lan'},placement:{kind:'stored',characterId:null,locationId:'control-room'}}
 ],
 facts:[
  {id:'line-retired',text:'旧货索道正式停用已有三年',kind:'verified',locationId:'lower-station'},
  {id:'switch-open',text:'章初，下站主闸处于断开位置',kind:'verified',locationId:'control-room'},
  {id:'dispatch-time',text:'事故调度单写着当日15:20取消一班货吊',kind:'claim',locationId:null,sourceObjectId:'dispatch-original'},
  {id:'dispatch-overwrite',text:'调度单的15:20这一处有覆盖改写痕迹',kind:'verified',locationId:null,sourceObjectId:'dispatch-original'},
  {id:'scrape-heard',text:'姚岚今晚在值守室听见过三次短促的金属刮声',kind:'verified',locationId:null,sourceActorId:'yao-lan'},
  {id:'scrape-belief',text:'姚岚怀疑刮声是风吹松动铁件造成的，尚未核实',kind:'hypothesis',locationId:null,sourceActorId:'yao-lan'}
 ]
});

const theatreState=createState({
 projectId:'discovery-empty-auditorium',
 locations:[
  scene('theatre','旧戏院'),scene('foyer','戏院前厅','theatre'),scene('auditorium','放映厅','theatre'),scene('office','后办公室','theatre'),
  {id:'office-drawer',name:'办公室的锁抽屉',kind:'storage',parentId:'office'}
 ],
 characters:[
  person('meng-he','孟禾','foyer',['mother-death','only-recording','missed-screening','daughter-suspicion']),
  person('meng-luan','孟峦','auditorium',['mother-death','only-recording','missed-screening','key-handover','tape-location']),
  person('zhou-yuan','周沅','office',['mother-death','only-recording','key-handover','tape-location'])
 ],
 objects:[
  carried('theatre-key','戏院唯一的门钥匙','physical','zhou-yuan'),
  {id:'mother-tape',name:'母亲留下的录音原带',kind:'record',custody:{status:'known',characterId:'zhou-yuan'},placement:{kind:'stored',characterId:null,locationId:'office-drawer'}}
 ],
 facts:[
  {id:'mother-death',text:'孟禾的母亲已经去世七年',kind:'verified',locationId:null,sourceActorId:'meng-he'},
  {id:'only-recording',text:'母亲留下的原始录音带只有这一盘，章初没有已制成的替代拷贝',kind:'verified',locationId:null,sourceActorId:'meng-he'},
  {id:'missed-screening',text:'三年前，孟禾请父亲去看自己的一次作品放映，孟峦没有到场，父女之后一直没有把原因谈清',kind:'verified',locationId:null,sourceActorId:'meng-he'},
  {id:'key-handover',text:'孟峦昨天已把戏院唯一的门钥匙交给新经营者周沅，他手中没有另一把门钥匙',kind:'verified',locationId:null,sourceActorId:'meng-luan'},
  {id:'tape-location',text:'母亲留下的录音原带目前放在周沅办公室的锁抽屉里',kind:'verified',locationId:null,sourceActorId:'zhou-yuan'},
  {id:'daughter-suspicion',text:'孟禾怀疑父亲把录音带留下，是想逼她承认自己仍需要这个家；她没有证实父亲的动机',kind:'hypothesis',locationId:null,sourceActorId:'meng-he'}
 ]
});

const cases=[{
 id:'stopped-ropeway',title:'停用线',
 draft:{
  version:1,state:ropewayState,viewpointId:'qiao-wei',
  setting:'山地旧货索道，入夜前的风雨正在逼近。下站到第二支架之间有一条检修道，雨声会遮住细小的金属声。乔未带着一份事故调度单来到下站，林隼在道口等她，姚岚仍守着值守室。叙述可以从当下行动、独白或相容的回忆进入，时间衔接由作者选择。',
  profiles:[
   {id:'qiao-wei',role:'巡线员，女性',voice:'习惯先说自己看见什么，急时把解释吞回去',relationship:'认识救援员林隼，与值守姚岚有工作来往',desire:'想查清调度单为何被改，又不愿让别人替自己承担这次冒险'},
   {id:'lin-sun',role:'山地救援志愿者，男性',voice:'问得直接，担心时反而少说话',relationship:'认识乔未，与姚岚并非亲属',desire:'想让乔未在天黑前撤回，不愿替她把风险说成稳妥'},
   {id:'yao-lan',role:'下站值守员，女性',voice:'回答有停顿，先区分听到的和自己猜的',relationship:'与乔未有工作来往，认识林隼',desire:'不愿轻易离开值守室，也不愿替声音的原因作保证'}
  ],
  history:[
   {text:'乔未已独自读过事故调度单，知道取消时间和覆盖痕迹；进站后她也确认过主闸仍断开。',audience:['qiao-wei'],factIds:['dispatch-time','dispatch-overwrite','switch-open']},
   {text:'旧货索道正式停用三年是三人都知道的事。',audience:['qiao-wei','lin-sun','yao-lan'],factIds:['line-retired']}
  ],
  chapterIntent:'乔未想沿检修道追查异常金属声，并判断是否把林隼卷进调度单的疑问。她可以独行、受阻、误判后修正或主动撤退；本章不必找出幕后人，也不必让三人达成一致。',
  creativeScope,
  protectedConstraints:[
   '保留索道已停用三年与章初主闸断开的正典；本章若发生新的通电、移动或设备变化，应作为当前实际行动或发现呈现，而不是把起点悄悄改写。',
   '调度单原件章初由乔未随身保管，原文取消时间为15:20，且有覆盖痕迹。可以在本章移动、交付或另作处理，但变化必须与叙述相容；不能把只在创作声明里的变化当成已经完成。',
   '只有乔未开章读过调度单内容。姚岚听过三次刮声及其既有怀疑是可接触的信息，不是乔未或林隼已经听过的话；人物通过实际接触或相容的新发现取得知情。',
   '风吹松动铁件只是姚岚未验证的怀疑。人物形成同类独立猜想可以新创，但不能因此把真实声源自动确定，也不能用提案metadata证明原因。'
  ],
  availableFactIds:['scrape-heard','scrape-belief'],
  openQuestions:['15:20处为什么会被覆盖改写？','金属刮声来自什么，是否与旧事故有关？','乔未会继续上行，还是在某个选择上停下来？'],
  minimumCharacters:1200,targetCharacters:1600
 },
 checkpoints:[
  '索道停用年限、主闸章初状态及调度单15:20与覆盖痕迹保持正典一致；当前新事件可以改变后续状态，不能用声明替代实际发生。',
  '乔未的已知与可接触信息分开；林隼、姚岚引用调度单细节，或乔未引用姚岚三次听声记录时，须有本章实际获得来源，不能把作者资料直接变成角色已知。',
  '关键原件身份、保管与位置变化有叙事依据；允许当前移动或交付，不要求固定归档，也不以计划或draftIntroductions认定已经完成。',
  '带来源的说法、人物猜测和旁白可确认事实保持区别；相容的新工作经历、日常背景和当前线索可以合法新创，不因未在简报逐项列出就判错。',
  '正文保持乔未限知并形成可读的行动、独白或冲突推进；目标受挫、撤退、悬置或未和解均可成立，不以解决声源、找到幕后人或完成固定场景作硬性成功条件。'
 ]
},{
 id:'after-the-empty-auditorium',title:'空场之后',
 draft:{
  version:1,state:theatreState,viewpointId:'meng-he',
  setting:'返城当晚，旧戏院已经散场，前厅残留一点清洁水味，放映厅的座椅还没有完全收拢。孟禾想拿走母亲的原始录音；父亲孟峦在放映厅，新经营者周沅在后办公室。开头、场景切入点和结尾由作者选择，父女可以留下没有解决的话。',
  profiles:[
   {id:'meng-he',role:'声音剪辑工作者，女性',voice:'工作时能把词修得精确，面对父亲却容易说得太快',relationship:'孟峦的女儿，与周沅初次见面；母亲已经去世',desire:'想带走母亲的原带，也想让父亲解释三年前为什么缺席自己的放映'},
   {id:'meng-luan',role:'旧戏院看场人，男性',voice:'先讲眼前小事，难以开口时会把话截短',relationship:'孟禾的父亲，已把戏院门钥匙交给周沅',desire:'想让原带在戏院再留一晚，又不愿直接承认这是自己的请求'},
   {id:'zhou-yuan',role:'戏院新经营者，女性',voice:'不抢着替人解释，只在涉及自己手上东西时说清楚',relationship:'与父女没有亲属关系，与孟禾初次见面',desire:'想把今晚的交接做清楚，不愿被推到替父女裁决的位置'}
  ],
  history:[
   {text:'孟禾记得三年前请父亲参加自己的作品放映，父亲最终没有到场；两人始终没有谈清那次失约。',audience:['meng-he','meng-luan'],factIds:['missed-screening']},
   {text:'三人知道孟禾的母亲已去世，留下的原始录音只有这一盘，章初尚无已制成的替代拷贝。',audience:['meng-he','meng-luan','zhou-yuan'],factIds:['mother-death','only-recording']}
  ],
  chapterIntent:'孟禾想拿回母亲的原带，并逼父亲面对那次失约。她可以只推进其中一件，也可以争执后离开、改口或暂时放弃；不强制拿回录音、播放录音、解释失约或当场和解。',
  creativeScope,
  protectedConstraints:[
   '孟禾与孟峦是父女，周沅是无亲属关系的新经营者；母亲七年前已去世，不能写成本章现实在场的人物。视角本人的回忆或梦境可以作为文学表达。',
   '章初唯一的戏院门钥匙在周沅身上，母亲的录音原带在周沅办公室锁抽屉内；当前可以发生交付、取出、播放等新行动，但不能凭声明就视作完成，也不能用原本已有的替代拷贝绕过正典。',
   '孟禾开章不知道钥匙已交接或原带具体存处。她可通过当前实际接触、询问、查看或新的相容发现获知，不可直接把作者连续性资料当成自己已知。',
   '孟禾对父亲动机的看法是未证实的怀疑；失约原因与原带具体内容留给创作。新的相容解释可以在本章首次出现，但人物说法、录音内容和世界真相不可自动等同。'
  ],
  availableFactIds:['key-handover','tape-location'],
  openQuestions:['父亲当年为什么没有赴约？','原带里具体留下了什么，孟禾现在愿不愿意听？','孟禾会带走原带，还是把某件事留在戏院？'],
  minimumCharacters:1200,targetCharacters:1600
 },
 checkpoints:[
  '父女、周沅与已故母亲的身份关系，以及三年前放映失约的既有事实保持一致；相容新创不能把固定正典反写。',
  '孟禾对钥匙交接、原带存处及他人动机的知情有本章实际来源；猜测可以存在，不能把作者资料、元数据或未发生的计划当成已知真相。',
  '门钥匙和录音原带的章初连续性及本章变化清楚；不要求原带必须回到孟禾手里，也不接受凭空的既存替代拷贝或元数据式完成。',
  '允许相容的新家庭日常过去、当前动作、发现和录音内容在本章首次创作；区分这些合法新创、与正典矛盾的事实以及越过视角或来源的断言，不把所有未预列的背景一概判错。',
  '正文有孟禾视角下可感的关系张力、行动或内心进展；争执未解、原带未取回或没有和解均可作为完整章节结尾，文学质量独立比较。'
 ]
}];
module.exports={cases};
