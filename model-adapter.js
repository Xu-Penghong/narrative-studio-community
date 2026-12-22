/* 可替换的模型适配层：页面只需要调用 generateContent。 */
export async function generateContent({stage, project, context, endpoint = '/api/generate'}) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      stage,
      project,
      context,
      responseFormat: 'text',
      metadata: {client: 'narrative-studio', version: 1}
    })
  });
  if (!response.ok) throw new Error(`模型服务错误: ${response.status}`);
  const result = await response.json();
  if (!result.content) throw new Error('模型服务未返回 content');
  return result;
}

export function buildContext({idea, previousStages}) {
  return {idea, previousStages: Object.entries(previousStages || {}).map(([index, content]) => ({index, content}))};
}
