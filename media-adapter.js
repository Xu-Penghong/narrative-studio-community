async function generateMedia({type, prompt, project, scene, duration = 0, endpoint}) {
  if (!endpoint) throw new Error('未配置媒体供应商 endpoint');
  const response = await fetch(endpoint, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({type,prompt,project,scene,duration})});
  if (!response.ok) throw new Error(`媒体服务错误: ${response.status}`);
  const result = await response.json();
  if (!result.path && !result.url) throw new Error('媒体服务未返回 path 或 url');
  return {...result, type, prompt, project, scene, duration};
}

async function registerMediaAsset(asset, baseUrl = '') {
  const response = await fetch(`${baseUrl}/api/assets`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(asset)});
  if (!response.ok) throw new Error(`资产登记失败: ${response.status}`);
  return response.json();
}

module.exports = {generateMedia, registerMediaAsset};
