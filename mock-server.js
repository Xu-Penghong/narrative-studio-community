const http = require('http');
const fs = require('fs');
const PORT = parseInt(process.env.MOCK_PORT || '19888', 10);
const log = (...a) => { try { fs.appendFileSync('mock.log', '[' + new Date().toISOString() + '] ' + a.join(' ') + '\n'); } catch (_) {} };
const MODELS = {
  'gpt-4o-mini': { caps: ['t','f','fn'], desc: 'OpenAI GPT-4o mini' },
  'gpt-4o': { caps: ['v','t','fn'], desc: 'OpenAI GPT-4o' },
  'claude-3-5-sonnet-latest': { caps: ['v','t','r','fn'], desc: 'Anthropic Claude 3.5 Sonnet' },
  'deepseek-chat': { caps: ['t','f'], desc: 'DeepSeek-V3' },
  'deepseek-reasoner': { caps: ['t','r'], desc: 'DeepSeek-R1' },
  'qwen-max': { caps: ['t','r'], desc: 'Qwen Max' },
  'qwen-plus': { caps: ['t','f'], desc: 'Qwen Plus' },
  'glm-4-flash': { caps: ['t','f'], desc: 'GLM-4 Flash' },
  'moonshot-v1-8k': { caps: ['t','f'], desc: 'Kimi 8k' },
  'MiniMax-Text-01': { caps: ['t','r'], desc: 'MiniMax Text' }
};
const requestCount = {};
const server = http.createServer((req, res) => {
  log(req.method, req.url);
  requestCount[req.url.split('?')[0]] = (requestCount[req.url.split('?')[0]] || 0) + 1;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (req.method === 'GET' && req.url === '/_health') { res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify({ok:true, count: requestCount})); return; }
  if (req.method === 'GET' && (req.url === '/v1/models' || req.url === '/models')) {
    const data = { object: 'list', data: Object.keys(MODELS).map(id => ({ id, object: 'model', created: 0, owned_by: 'mock', desc: MODELS[id].desc, caps: MODELS[id].caps })) };
    res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify(data)); return;
  }
  if (req.method === 'POST' && (req.url.endsWith('/chat/completions') || req.url.endsWith('/v1/chat/completions'))) {
    let raw=''; req.on('data', c=>raw+=c); req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const sys = body.messages && body.messages.find(m=>m.role==='system');
        const usr = body.messages && body.messages.find(m=>m.role==='user');
        const userText = (usr && usr.content) || '';
        let stepKey = 'idea';
        const fieldsBlock = userText.match(/\u5b57\u6bb5\u8981\u6c42\uff1a\[[^\]]*\]/);
        if (fieldsBlock) {
          const f = fieldsBlock[0];
          if (f.indexOf('"era"') >= 0 && f.indexOf('"geography"') >= 0) stepKey = 'world';
          else if (f.indexOf('"basics"') >= 0 && f.indexOf('"appearance"') >= 0) stepKey = 'character';
          else if (f.indexOf('"structure"') >= 0 && f.indexOf('"characterArcs"') >= 0) stepKey = 'outline';
          else if (f.indexOf('"scenes"') >= 0 && f.indexOf('"plotBeats"') >= 0) stepKey = 'chapter';
          else if (f.indexOf('"pacing"') >= 0 && f.indexOf('"atmosphere"') >= 0) stepKey = 'polish';
          else if (f.indexOf('"sceneId"') >= 0 && f.indexOf('"subtext"') >= 0) stepKey = 'screenplay';
          else if (f.indexOf('"shotNumber"') >= 0 && f.indexOf('"cameraMovement"') >= 0) stepKey = 'storyboard';
          else if (f.indexOf('"aspectRatio"') >= 0 && f.indexOf('"moodBoard"') >= 0) stepKey = 'visual';
          else if (f.indexOf('"characterId"') >= 0 && f.indexOf('"breathCues"') >= 0) stepKey = 'audio';
        } else {
          if (/\u4e16\u754c\u89c2|world/i.test(userText)) stepKey = 'world';
          else if (/\u4eba\u7269|character/i.test(userText)) stepKey = 'character';
          else if (/\u5927\u7eb2|outline/i.test(userText)) stepKey = 'outline';
          else if (/\u7ae0\u8282|chapter/i.test(userText)) stepKey = 'chapter';
          else if (/\u7cbe\u4fee|polish/i.test(userText)) stepKey = 'polish';
          else if (/\u5267\u672c|screenplay/i.test(userText)) stepKey = 'screenplay';
          else if (/\u5206\u955c|storyboard/i.test(userText)) stepKey = 'storyboard';
          else if (/\u89c6\u89c9|visual/i.test(userText)) stepKey = 'visual';
          else if (/\u914d\u97f3|audio/i.test(userText)) stepKey = 'audio';
        }
        let label = '\u9ed8\u8ba4\u65b9\u6848', content = '';
        if (stepKey === 'world') {
          label = '\u96fe\u6e2f\u65e7\u57ce';
          content = JSON.stringify([{label, fields:{era:'\u8fd1\u672a\u6765 2087', geography:'\u88ab\u6f6e\u6c50\u73af\u7ed5\u7684\u6e2f\u53e3\u65e7\u57ce', rules:'\u8bb0\u5fc6\u4ee5\u96fe\u7684\u5f62\u5f0f\u51dd\u7ed3', conflict:'\u8bb0\u5fc6\u5784\u65ad\u4e0e\u9057\u5fd8\u6743', tone:'\u6f6e\u6e7f\u6c89\u9759\u514b\u5236', themes:'\u8bb0\u5fc6\u4e0e\u9057\u5fd8', motifs:'\u76d0\u96fe/\u6f6e\u6c50\u58f0/\u65e7\u8868', culturalNotes:'\u5c45\u6c11\u6572\u51fb\u76d0\u7f50\u4ea4\u6362\u4fe1\u606f', foreshadowingSeeds:'\u65e0\u6307\u9488\u65e7\u8868', keyLocations:'\u6f6e\u6c50\u591c\u5e02/\u706f\u5854\u9876'}}]);
        } else if (stepKey === 'character') {
          label = '\u6797\u6816';
          content = JSON.stringify([{label, fields:{name:'\u6797\u6816', basics:'27\u5c81\u96fe\u5df7\u5de1\u903b\u5458', appearance:'\u9ed1\u77ed\u53d1\u3001\u5de6\u7709\u65ad\u7eb9', defaultCostume:'\u65e7\u98ce\u8863+\u94dc\u6263', voice:'\u4f4e\u6c89\u504f\u51b7', personality:'\u6c89\u9ed8/\u9510\u654f', backstory:'\u5e7c\u5e74\u76ee\u7779\u5bb6\u4eba\u6d88\u5931', motivation:'\u627e\u56de\u8bb0\u5fc6', arc:'\u4ece\u9003\u907f\u5230\u76f4\u9762', stageEarly:'\u8b66\u89c9\u3001\u98ce\u8863\u7d27\u675f', stageMiddle:'\u773c\u4e2d\u6709\u88c2\u7eb9', stageLate:'\u5e73\u9759\u3001\u8863\u9886\u677e\u5f00', voiceVariants:'\u5e73\u9759:\u4f4e; \u6124\u6012:\u6c89; \u60b2\u4f24:\u54d1', relationships:'\u5916\u5a46\uff08\u5df2\u6545\uff09', abilities:'\u8fa8\u96fe\u3001\u8bb0\u97f3', weaknesses:'\u8fd1\u96fe\u5373\u5934\u5267\u75db', secrets:'\u5916\u5a46\u5bb6\u7eb9\u4e0e\u5b88\u5fc6\u9986\u4e00\u81f4'}}]);
        } else if (stepKey === 'outline') {
          label = '\u96fe\u4e2d\u5f52\u6765';
          content = JSON.stringify([{label, fields:{title:'\u96fe\u4e2d\u5f52\u6765', structure:'\u4e09\u5e55', summary:'\u4e00\u4e2a\u5931\u53bb\u8bb0\u5fc6\u7684\u5de1\u903b\u5458\u5728\u96fe\u6e2f\u627e\u56de\u771f\u76f8', chapters:'\u5e8f\u7ae0\uff1a\u96fe\u5df7\u591c\u5de1\n\u7b2c1\u7ae0\uff1a\u7a7a\u74f6\u5b50\n\u7b2c2\u7ae0\uff1a\u5b88\u5fc6\u9986', characterArcs:'\u6797\u6816\uff1a\u4ece\u9003\u907f\u5230\u76f4\u9762', foreshadowingPlan:'\u7b2c2\u7ae0\u63ed\u793a\u65e7\u8868\u771f\u76f8', keyBeats:'\u53d1\u73b0\u5916\u5a46\u5bb6\u7eb9/\u96fe\u591c\u771f\u76f8'}}]);
        } else if (stepKey === 'chapter') {
          label = '\u7b2c1\u7ae0 \u7a7a\u74f6\u5b50';
          content = JSON.stringify([{label, fields:{title:'\u7b2c1\u7ae0 \u7a7a\u74f6\u5b50', content:'\u96fe\u6e2f\u7684\u6f6e\u6c50\u591c\u5e02\u4e0a\uff0c\u6797\u6816\u5728\u65e7\u8d27\u644a\u4e0a\u53d1\u73b0\u4e00\u53ea\u8d34\u7740\u964c\u751f\u6807\u7b7e\u7684\u7a7a\u73bb\u7483\u74f6\u3002\u74f6\u8eab\u6709\u4e00\u9053\u7ec6\u7ec6\u7684\u523b\u75d5\u2014\u2014\u548c\u5979\u5916\u5a46\u7684\u5fbd\u8bb0\u4e00\u81f4\u3002', scenes:'\u591c\u5e02/\u65e7\u8d27\u644a/\u96fe\u5df7', plotBeats:'\u53d1\u73b0\u74f6\u5b50/\u9047\u89c1\u5b88\u5fc6\u9986\u8001\u677f', foreshadowingPlanted:'\u74f6\u5b50\u4e0a\u7684\u5fbd\u8bb0', characterDevelopment:'\u6797\u6816\u8b66\u89c9\u6027\u63d0\u5347'}}]);
        } else if (stepKey === 'polish') {
          label = '\u98ce\u683c\u7edf\u4e00';
          content = JSON.stringify([{label, fields:{chapterId:'ch-1', notes:'\u52a0\u5165\u66f4\u591a\u73af\u5883\u611f\u5b98\u7ec6\u8282', pacing:'\u653e\u6162\u5f00\u7aef', consistency:'\u4fdd\u6301\u96fe\u6e2f\u8bed\u611f', style:'\u77ed\u53e5+\u73af\u5883\u767d\u63cf', dialogue:'\u51cf\u5c11\u76f4\u767d\u5bf9\u767d', atmosphere:'\u6f6e\u6c50\u58f0\u59cb\u7ec8\u5728\u80cc\u666f'}}]);
        } else if (stepKey === 'screenplay') {
          label = '\u591c\u5e02\u5267\u672c';
          content = JSON.stringify([{label, fields:{chapterId:'ch-1', sceneId:'s-1', location:'\u6f6e\u6c50\u591c\u5e02/\u65e7\u8d27\u644a', timeOfDay:'\u591c', charactersInScene:'\u6797\u6816\uff08\u7d27\u675f\u98ce\u8863\uff09/\u5b88\u5fc6\u9986\u8001\u677f', action:'\u6797\u6816\u9760\u8fd1\u65e7\u8d27\u644a\uff0c\u4f38\u624b\u62ff\u8d77\u7a7a\u74f6\u3002\u8001\u677f\u62e6\u4e0b\uff0c\u5979\u8f7b\u6643\u74f6\u5b50\u3002', dialogue:'-\u6797\u6816\uff1a\u8fd9\u53ea\u74f6\u5b50\uff0c\u8c01\u9001\u6765\u7684\uff1f\n-\u8001\u677f\uff1a\u4e0d\u77e5\u9053\u3002\u96fe\u81ea\u5df1\u9001\u6765\u7684\u3002', subtext:'\u6797\u6816\u5728\u6d4b\u8bd5\u5bf9\u65b9\u662f\u5426\u8bc6\u5f97\u5fbd\u8bb0', cameraNotes:'\u7279\u5199\u74f6\u5b50\u2192\u6797\u6816\u7684\u773c\u795e\u2192\u8001\u677f\u7684\u624b', transitions:'\u6de1\u5165\u96fe', emotionalTone:'\u514b\u5236\u3001\u8bd5\u63a2'}}]);
        } else if (stepKey === 'storyboard') {
          label = '5\u955c\u5206\u955c';
          content = JSON.stringify([{label, fields:{chapterId:'ch-1', sceneId:'s-1', shotNumber:'1-5', shotType:'\u7279\u5199/\u4e2d\u666f/\u5168\u666f', cameraMovement:'\u7f13\u63a8/\u8ddf\u62cd/\u56fa\u5b9a', duration:'18\u79d2', charactersInShot:'\u6797\u6816\uff08\u7d27\u675f\u98ce\u8863\uff09/\u8001\u677f', visualPrompt:'\u96fe\u8272\u6e2f\u53e3\u591c\u5e02\uff0c\u65e7\u8d27\u644a\u4e0a\u73bb\u7483\u74f6\u53cd\u5c04\u706f\u5854\u5149\uff0c\u6797\u6816\u6307\u5c16\u629a\u8fc7\u523b\u75d5', lighting:'\u4f4e\u89d2\u5ea6\u6696\u8272\u96fe\u706f', colorPalette:'\u51b7\u84dd+\u743a\u739b', composition:'\u8fd1\u2192\u8fdc\u2192\u7a7a\u955c', audio:'\u6f6e\u6c50\u58f0/\u811a\u6b65/\u4f4e\u58f0\u5bf9\u767d'}}]);
        } else if (stepKey === 'visual') {
          label = '\u591c\u5e02\u6982\u5ff5\u56fe';
          content = JSON.stringify([{label, fields:{storyboardId:'sb-1', sceneId:'s-1', prompt:'\u96fe\u8272\u6e2f\u53e3\u591c\u5e02\uff0c\u65e7\u8d27\u644a\u73bb\u7483\u74f6\u7279\u5199\uff0c\u6797\u6816\uff08\u7d27\u675f\u65e7\u98ce\u8863\uff09\u6307\u5c16\u629a\u8fc7\u74f6\u8eab\u523b\u75d5', characterRefs:'\u6797\u6816-\u65e9\u671f-\u7d27\u675f\u98ce\u8863', costumeRefs:'\u65e7\u98ce\u8863+\u94dc\u6263', lighting:'\u4f4e\u89d2\u5ea6\u6696\u8272\u96fe\u706f', composition:'\u7279\u5199\u74f6\u8eab\u4e0e\u6797\u6816\u6307\u5c16', colorPalette:'\u51b7\u84dd+\u743a\u739b', aspectRatio:'16:9', moodBoard:'\u6f6e\u6e7f\u3001\u514b\u5236\u3001\u56de\u5fc6'}}]);
        } else if (stepKey === 'audio') {
          label = '\u6797\u6816\u5bf9\u767d';
          content = JSON.stringify([{label, fields:{storyboardId:'sb-1', sceneId:'s-1', characterId:'\u6797\u6816', text:'\u8fd9\u53ea\u74f6\u5b50\uff0c\u8c01\u9001\u6765\u7684\uff1f', emotion:'\u8bd5\u63a2/\u514b\u5236', voice:'\u4f4e\u6c89\u504f\u51b7', delivery:'\u5e73\u9759:\u4f4e\u8bed\u901f\uff0c\u7559\u505c\u987f', duration:'3\u79d2', context:'\u591c\u5e02\u8bd5\u63a2\u5b88\u5fc6\u9986\u8001\u677f', breathCues:'\u53e5\u672b\u7559\u534a\u62cd'}}]);
        } else {
          label = '\u9ed8\u8ba4\u65b9\u6848';
          content = JSON.stringify([{label, fields:{note:'\u793a\u4f8b\u5185\u5bb9', base:'\u8bf7\u57fa\u4e8e\u7075\u611f\u4e0e\u4e0a\u4e0b\u6587\u5c55\u5f00'}}]);
        }
        const data = { id: 'chatcmpl-mock-' + Date.now(), object: 'chat.completion', created: Math.floor(Date.now()/1000), model: body.model || 'mock-model', choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 200, total_tokens: 300 } };
        res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify(data));
      } catch (e) { res.writeHead(400, {'Content-Type':'application/json'}); res.end(JSON.stringify({error:{message: e.message}})); }
    });
    return;
  }
  if (req.method === 'POST' && (req.url.endsWith('/v1/messages') || req.url.endsWith('/messages'))) {
    let raw=''; req.on('data', c=>raw+=c); req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const userText = (body.system || '') + ' ' + ((body.messages && body.messages[0] && body.messages[0].content) || '');
        let label = 'Anthropic\u9ed8\u8ba4', content = '';
        if (/\u4e16\u754c\u89c2|world/i.test(userText)) {
          label = '\u96fe\u6e2f\u65e7\u57ce';
          content = JSON.stringify([{label, fields:{era:'\u8fd1\u672a\u6765 2087', geography:'\u88ab\u6f6e\u6c50\u73af\u7ed5\u7684\u6e2f\u53e3\u65e7\u57ce', rules:'\u8bb0\u5fc6\u4ee5\u96fe\u7684\u5f62\u5f0f\u51dd\u7ed3', conflict:'\u8bb0\u5fc6\u5784\u65ad\u4e0e\u9057\u5fd8\u6743', tone:'\u6f6e\u6e7f\u6c89\u9759\u514b\u5236', themes:'\u8bb0\u5fc6\u4e0e\u9057\u5fd8', motifs:'\u76d0\u96fe/\u6f6e\u6c50\u58f0/\u65e7\u8868', culturalNotes:'\u5c45\u6c11\u6572\u51fb\u76d0\u7f50\u4ea4\u6362\u4fe1\u606f', foreshadowingSeeds:'\u65e0\u6307\u9488\u65e7\u8868', keyLocations:'\u6f6e\u6c50\u591c\u5e02/\u706f\u5854\u9876'}}]);
        } else {
          content = JSON.stringify([{label, fields:{note:'Anthropic mock', base:'anthropic response'}}]);
        }
        const data = { id: 'msg-mock-' + Date.now(), type: 'message', role: 'assistant', content: [{ type: 'text', text: content }], model: body.model || 'claude-mock', stop_reason: 'end_turn', usage: { input_tokens: 50, output_tokens: 100 } };
        res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify(data));
      } catch (e) { res.writeHead(400, {'Content-Type':'application/json'}); res.end(JSON.stringify({error:{message: e.message}})); }
    });
    return;
  }
  if (req.method === 'POST' && (req.url.endsWith('/v1/images/generations') || req.url.endsWith('/images/generations'))) {
    let raw=''; req.on('data', c=>raw+=c); req.on('end', () => {
      const data = { created: Math.floor(Date.now()/1000), data: [{ url: 'mock://image/' + Date.now(), revised_prompt: 'mock image' }] };
      res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify(data));
    });
    return;
  }
  res.writeHead(404, {'Content-Type':'application/json'}); res.end(JSON.stringify({error:{message:'mock: not found ' + req.url}}));
});
if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => log('mock listening on', PORT));
}
module.exports = { server, MODELS };
