// Task scope and editorial policies. Executable action rules are in actions.js;
// these explain responsibilities, never infer story events from prose.
const {freeze}=require('./vocabulary');
module.exports=freeze({
 references:'引用复制本次资料的完整ref（编号:名称），不按数组位置配对、不猜别名；没有事件时保持既有状态，未知不自动改为没有。',
 opening:[
  '只安排本章需要的开场实体、来源和初次出场位置，尚未成为正式历史；采用前保留为候选。',
  '开场在本章动作之前。交出者须先持有，后来前往的地点不能提前当作章末位置；章内移动交给动作方案。',
  '既有实体按准确引用复用；修订按revisionEntityKeys保留仍使用实体的创建key和类型，不重建同名实体。新增key以小写字母开头，最多40字符，只含小写字母、数字、下划线、连字符，不能为unknown或unassigned；不添加人物。',
  'scene可独立或属于另一scene，storage必须有父地点。同一建筑不同房间仍是不同现场。',
  '保管和携带/存放分开。custodian为人物ref、unknown或unassigned；at为人物ref、地点ref或本次地点key、unknown。携带者必须为保管人，固定界面不能随身携带。',
  '命题source为现场地点、本人或可阅读文书/记录/界面。文书来源随该实物位置控制接触范围，阅读或登记本身不自动授予知情；取得知情须在行动方案明确选择来源、读者或接收者。现场认识和私人认识分开，claim/hypothesis不升级为verified。',
  '只追踪影响后续知情与线索的具体命题，动作过程、一般情绪和剧情概括不作不变事实登记；一般道具无需穷尽。'
 ],
 events:[
  '只设计影响已跟踪实体的关键动作，不另写剧情节拍或正文。普通对白、指令、气氛和契约之外的操作由正文结合章节目标创作，不强行编码成传递命题或操作另一个对象。',
  '事件逐项按本次eventContracts字段、类型、前置条件和效果填写；id为非空字符串，如e1。依次安排动作，先完成前置条件再使用后续动作。',
  '无状态变化可正常propose且events=[]。必要身份无法确定时才needs_review且title=null、events=[]；不假造引用，不把拦截错误作为成功。'
 ],
 threads:{plant:'埋设当前章需要后续解答的具体问题；新小写key，description为原始问题，development为本章呈现，resolution=null。',develop:'推进未解历史；threadRef精确复制注册ref，description=null，development记录进展，resolution=null。',resolve:'明确回答未解历史；threadRef复制注册ref，description=null，development记录揭示，resolution为答案；猜测或重提不等于解答。'},
 scopedThreads:{plant:'新小写key，description为新问题，sourceFacts只选本场视角在段末已明确获知的相关证据，resolution=null；问题不是角色已经获得的证据。',develop:'threadRef复制既有未解问题，description=null、resolution=null；只选择本场采用哪些sourceFacts，不另写一套自由进展说明。没有新证据不补造证据。',resolve:'threadRef复制既有未解问题，description=null，sourceFacts选择实际依据，resolution明确答案；怀疑不能自动当作回收。'},
 characters:'只安排正文实际展现的情绪、目标或单方关系变化；null或未列出表示保留前章，不使其他人自动知情。',
 evidenceDetail:{authority:'evidenceCatalog是本场可用证据的完整表达边界，只有列出的命题和真假类别可以写成证据。',precision:'记录未给出的数值、具体时间、设备编号、划痕尺寸/数量、已拍照/采样及既往检查结果保持未指明；不能为了具体感增造或改写证据属性。需要新的关键证据须回到创作方案明确选择，不在正文中临时补出。',freedom:'可展开不改变证据的环境、感官、动作方式、停顿、情绪与普通对白；未规划的证据与知情变化不属于自由装饰。'},
 future:'当前章、已确认历史和未来大纲分开。未来规划不代表已发生事实，也不授予人物知情。'
});
