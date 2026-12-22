const countText=text=>[...String(text).replace(/\s/gu,'')].length;
function checkLength(content,target){const count=countText(content);if(count<target)throw new Error('正文未达完整目标：当前'+count+'个非空白字符，要求至少'+target+'。请扩写具体场景、动作与对话，不改计数，不用摘要代替正文。');return count;}
module.exports={countText,checkLength};
