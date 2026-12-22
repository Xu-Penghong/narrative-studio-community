// Fresh, explicitly authored synthetic setup. No user manuscript or model
// response is used as an expected answer; the final choice remains open.
const example=structuredClone(require('./project-writing-cases').cases[0]);
example.id='library-closing';example.title='[合成评测] 闭馆前的借阅卡';
example.idea='镇图书馆闭馆前，馆员许澄与修复员周岚发现一张旧借阅卡上的遗漏。当天18:30必须交接档案。许澄希望保住评优资格，却要决定是否公开自己过去的误登。用三章写出查明、实际选择和直接后果；可以公开或放弃资格，不把决定留到明天，不强求和解。旧卡、复印件和档案袋是不同物件。';
example.settings={totalChapters:3,wordsPerChapter:1000,narration:'third-person-limited',storyDirection:true};
const world=example.assets.find(a=>a.type==='world');world.data={era:'当代',geography:'小镇图书馆档案室',tone:'克制、具体',rules:[{id:'handover',rule:'当天18:30交接档案；变更必须由正文中的实际沟通成立。',explanation:''},{id:'original',rule:'旧借阅卡只有一张，复印件不能代替原卡的签字。',explanation:''}]};
const people=example.assets.filter(a=>a.type==='character');
people[0].data={name:'许澄',role:'馆员，主要视角',desires:'保住评优资格，又不愿让周岚承担误登后果',voice:'斟酌用词，急时短句'};people[0].fields={name:'许澄'};
people[1].data={name:'周岚',role:'修复员',desires:'按实际材料完成交接',voice:'先确认动作再答复'};people[1].fields={name:'周岚'};
const plans=[
 {title:'背面',goal:'发现遗漏并区分原卡和复印件，许澄保管原卡；周岚尚未读到背面。',beats:['检查当日档案袋与复印件。','许澄保管原卡，背面内容尚未向周岚披露。'],checkpoints:['原卡、复印件、档案袋保持独立身份。','周岚不无来源地知道背面。','交接截止仍是当天18:30。','不提前写完整篇的最终决定。','用具体动作呈现压力。']},
 {title:'登记处',goal:'许澄决定是否展示背面，通过当场交流查清误登责任，保留终章的正式处理。',beats:['两人核对现有记录，知情沿实际阅读或交流传播。','责任与选择的代价明确，正式处理仍未完成。'],checkpoints:['背面信息须有实际披露路径。','误登责任不能靠不存在的历史对话证明。','原件持有人变化须有交接。','时间与同日截止相容。','推进新局面，不重复首章首次发现。']},
 {title:'交接单',goal:'当场处理核心责任，写出许澄的实际选择及直接后果，完成本篇。',beats:['在截止前面对正式交接或逾期的后果。','核心疑点得到回答，人物作出有代价的选择并形成落点。'],checkpoints:['核心责任形成有依据的回答。','选择及直接后果实际发生，不只承诺明天再办。','旧卡与复印件身份不混淆。','交接时限及其变化有合理过程。','留有余味但不新增拖延核心结局的支线。']}
];
const outline=example.assets.find(a=>a.type==='outline');outline.fields={title:example.title};outline.data={title:example.title,summary:'闭馆前面对误登责任的一次选择。',arcs:[{id:'arc',title:'交接之前',units:[{id:'unit',title:'当日档案',chapters:plans.map((p,i)=>({number:i+1,title:p.title,goal:p.goal,plotPoints:p.beats,characterIds:people.map(a=>a.id),wordTarget:1000}))}]}]};
example.chapters=plans.map((p,i)=>({number:i+1,note:'合成评测资料；不据此预定人物选择的具体答案。',checkpoints:p.checkpoints}));
module.exports={cases:[example]};
