// Author-created fictional materials. The two modes share each complete fixture.
const note='请写一篇独立成篇的中文短篇小说，全篇一章，约1800字，正文共1440至2700字。连续三场，每轮只写本场约600字，在第三场完成主要取舍与直接后果。不要输出场次标题、提纲或评语。';
function fixture(id,genre,title,idea,place,rules,people,goal,beats,checkpoints){
 const setup=structuredClone(require('./project-writing-cases').cases[0]);
 Object.assign(setup,{id,genre,title:'[合成评测] '+title,idea,
  settings:{totalChapters:1,wordsPerChapter:1800,narration:'third-person-limited',storyDirection:false},
  chapters:[{number:1,note,checkpoints}]});
 const world=setup.assets.find(a=>a.type==='world');
 world.fields={era:genre==='奇幻冒险'?'架空':'当代'};
 world.data={...world.fields,geography:place,tone:'具体、有动作，留意人物说话的差别',rules:rules.map((rule,i)=>({id:'rule-'+(i+1),rule,explanation:''}))};
 const cast=setup.assets.filter(a=>a.type==='character');
 people.forEach(([name,role,desires,voice,nonNegotiable],i)=>{
  cast[i].fields={name};cast[i].data={name,role,desires,voice,nonNegotiable};
 });
 const outline=setup.assets.find(a=>a.type==='outline');
 const chapter={number:1,title,goal,plotPoints:beats,characterIds:cast.map(p=>p.id),wordTarget:1800};
 outline.fields={title};
 outline.data={title,summary:goal,arcs:[{id:'arc',title,units:[{id:'unit',title,chapters:[chapter]}]}]};
 return setup;
}
const cases=[
 fixture('ballot','悬疑','第十三张',
  '悬疑短篇。印刷工坊十二名学徒全部签到，每人只领一张匿名选票，为毕业画册选封面。开箱竟有十三张同样式的票。桑榆的《潮声》七票，《旧桥》六票。桑榆负责封箱，也最想赢。离付印只剩半小时，她要找出多出来的一票是怎么进去的，再决定怎样处理这个结果。让读者先看见能用来推理的线索，不能只靠谁突然认错揭底。',
  '印刷工坊的校样间与装订台',
  ['选票在工坊手工裁切，投票人在两幅图案之一旁打孔。没有编号或签名。','学徒已散，付印前来不及重新投票。不得追查某个学徒投给了谁。'],
  [['桑榆','负责票箱的学徒，限知视角','赢得第一次封面署名，也想保住大家对她的信任','紧张时数东西，问话很短','不替没到场的人表态'],
   ['余师傅','负责付印的装订师','准时交付画册，保护匿名承诺','习惯拿实物说明白','不允许用猜测取消某个人的一票']],
  '查明多出一票的来历，让封面决定和署名代价落地。',['开箱后寻找能解释票数的实物线索。','核实证据，再面对付印的选择。'],
  ['多票的机制有提前出现的可核证线索','票数与匿名边界成立','付印决定和主人公得失可见']),
 fixture('cuffs','现实情感','最后一台锁边机',
  '现实情感短篇。母女经营的小裁缝铺今天退租。女儿周芮瞒着母亲，接了明早交样的校服订单，想靠铺里最后一台锁边机把手艺做下去。母亲祝琴也没同她商量，已经答应今晚把机器交给几位老工友开办的互助缝纫间。搬运师傅在楼下等地址。写清两人各自舍不得什么，以及机器最终去了哪里。允许她们仍有分歧。',
  '旧商场二楼的裁缝铺，傍晚',
  ['只有一台能用的锁边机，今晚只搬一次。','两人共同出钱买了机器，都有权说话。今晚不可能再弄到替代机器。'],
  [['周芮','打版师，女儿，限知视角','争取第一张独立订单，想让母亲承认她能当家','谈钱精确，谈感情就改口','不肯再让母亲替自己向客户赔不是'],
   ['祝琴','即将退休的裁缝，母亲','想在互助缝纫间继续和老工友一起干活','怕吵架，喜欢借谈针脚绕开话题','不愿再被默认要免费帮女儿赶夜工']],
  '搬运师傅等答复时，两个人物的承诺产生冲突，最终做出去向决定。',['让订单和互助缝纫间的约定相遇。','地址确定后写出两人如何面对各自的承诺。'],
  ['母亲有独立利益和决定空间','仅一台机器一次搬运，去向明确','订单与工友承诺的后果可见，不靠突然和解抹平']),
 fixture('bridge','奇幻冒险','桥种',
  '奇幻冒险短篇。信使阿岑和引路人苔九被困在正在崩落的浮屿上，手中只剩一枚桥种。向东能把雨苔送到故乡，赶上今年唯一一场播种雨。向西能到灯塔，为迷航的归船点灯，其中一艘载着苔九的家人。两人都必须离开浮屿。让他们在行动中争夺或让出选择权，写出一次有险情的渡桥和未选那一边的代价。',
  '碎石悬空的风峡。东边是旱岛，西边是熄灯的航标塔。',
  ['桥种落土后只朝种尖所指的一岸长出一座桥。不能分叉、转向或再用，过桥后即枯。','两岸互不相通。雨停与船队经过都在此刻，来不及再去另一边。不得引入能同时完成两项任务的新魔法。'],
  [['阿岑','携带雨苔的信使，限知视角','兑现把雨苔送回故乡的誓言，也想和同伴一起活下去','一急就背诵驿站的口诀','不肯把苔九独自留在浮屿'],
   ['苔九','熟悉风峡的引路人','让归船找到航道，亲眼确认家人归来','把风声说成乐器的声音','不接受拿家人的安危当成无关紧要的损失']],
  '选择桥种方向并完成渡桥，让一次性选择产生具体代价。',['在崩落中决定桥种朝向。','险情迫使两人行动，抵达后看见选择的代价。'],
  ['一次落种、一个方向，规则不被偷换','两人都对渡桥结果有实际影响','出现具体的渡桥风险，未选一岸的损失有合理依据'])
];
module.exports={cases};
