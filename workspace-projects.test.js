const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function harness() {
  const elements = new Map();
  const session = new Map();
  const context = vm.createContext({
    window: {}, console, crypto: require('node:crypto').webcrypto,
    setTimeout, clearTimeout,
    sessionStorage: { getItem: key => session.get(key) || null, setItem: (key, value) => session.set(key, value), removeItem: key => session.delete(key) },
    document: {
      addEventListener() {},
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, { value: '', disabled: false, innerHTML: '', appendChild() {}, scrollHeight: 0 });
        return elements.get(selector);
      },
      createElement() { return { textContent: '', innerHTML: '', className: '' }; }
    }
  });
  vm.runInContext(fs.readFileSync(require.resolve('./workspace.js'), 'utf8'), context);
  vm.runInContext('renderAll = function() {}; renderProjectList = function() {}; refreshProjects = async function() {}; toast = function() {};', context);
  return { context, elements, state: vm.runInContext('STATE', context), run: code => vm.runInContext(code, context) };
}
function snapshot(id) { return { project: { id, name: id, idea: id }, assets: [{ id: id + '-asset' }], drafts: {}, currentStep: 1, conversations: [] }; }
const tick = () => new Promise(resolve => setImmediate(resolve));

test('opening an unnamed empty project clears the previous project candidate shelf', () => {
  const h = harness();let cleared=false;
  h.elements.set('#candidateShelf',{replaceChildren(){cleared=true;}});
  h.context.__initial={...snapshot('empty'),project:{id:'empty',name:''},assets:[],drafts:{}};
  h.run('applyState(__initial);renderChat();');
  assert.equal(cleared,true);
});

test('rapid project selection ignores an older response that arrives last', async () => {
  const h = harness();
  h.context.__initial = snapshot('A');
  h.run('applyState(__initial)');
  const pending = new Map();
  h.context.__post = (route, body) => new Promise(resolve => pending.set(body.projectId, resolve));
  h.run('apiPost = function(route, body) { return __post(route, body); };');
  const first = h.run('switchProject("B")');
  await tick();
  assert.equal(h.state.busy, true);
  const second = h.run('switchProject("C")');
  await tick();
  pending.get('C')(snapshot('C')); await second;
  pending.get('B')(snapshot('B')); await first;
  assert.equal(h.state.project.id, 'C');
  assert.equal(h.state.assets[0].id, 'C-asset');
  assert.equal(h.state.busy, false);
});

test('an old generation response cannot change the newly selected project view', async () => {
  const h = harness();
  h.context.__initial = snapshot('A'); h.run('applyState(__initial)');
  let complete;
  h.context.__generate = () => new Promise(resolve => { complete = resolve; });
  h.run('generateStep = __generate; appendMessage = function() {}; removeTyping = function() {};');
  const generation = h.run('triggerGenerate("feedback for A")');
  h.state.epoch++;
  h.context.__next = snapshot('B'); h.run('applyState(__next); setBusy(false);');
  complete([{ label: 'A-only', fields: { tone: 'old project' } }]);
  await generation;
  assert.equal(h.state.project.id, 'B');
  assert.equal(h.state.currentOptions, null);
  assert.equal(Object.keys(h.state.drafts).length, 0);
});

test('reload restores project conversations as escaped text without saving duplicate messages', () => {
  const h = harness();
  const messages = [];
  h.context.__capture = (...args) => messages.push(args);
  h.run('appendMessage = __capture; renderOptions = function() {};');
  h.context.__initial = { ...snapshot('A'), conversations: [{ role: 'user', text: '<img src=x onerror=alert(1)>' }] };
  h.run('applyState(__initial); renderChat();');
  assert.equal(messages.length, 1);
  assert.match(messages[0][1], /^&lt;img/);
  assert.equal(messages[0][4], false);
});

test('ordinary story feedback does not silently become a new project request', () => {
  const h = harness();
  h.context.__feedback = '科幻主角的背景和世界观设定需要更有冲突，请保留当前故事';
  assert.equal(h.run('_looksLikeNewIdea(__feedback)'), false);
  assert.equal(h.run('_looksLikeNewIdea("换一个灵感：海底侦探")'), true);
});

test('novel generation routes through structured service and restores the revision target on reload', async () => {
  const h = harness();
  h.context.__initial = { ...snapshot('A'), currentStep: 4, drafts: { chapter: [{ id: 'draft', novel: true, targetId: 'chapter-1', data: { chapterNumber: 1 } }] } };
  h.run('applyState(__initial)');
  let captured;
  h.context.__post = async (route, body) => { captured = { route, body }; return { drafts: [] }; };
  h.run('apiPost = __post');
  await h.run('generateStep("chapter", "修订末尾")');
  assert.equal(captured.route, '/api/novel/generate');
  assert.equal(captured.body.assetId, 'chapter-1');
  assert.equal(captured.body.note, '修订末尾');
});

test('accepting a novel chapter leaves continuation to the user instead of starting film generation', async () => {
  const h = harness();
  h.context.__initial = { ...snapshot('A'), currentStep: 4 };
  h.run('applyState(__initial)');
  let nextCalls = 0;
  h.context.__next = () => { nextCalls++; };
  h.run('acceptDraft = async function() { return { id:"c1", data:{ chapterNumber:1 } }; }; loadState = async function() {}; appendMessage = function() {}; renderAssetCardFromAsset = function() {}; renderNovelPanel = function() {}; promptForNextStep = __next;');
  await h.run('handleAcceptOption(0)');
  assert.equal(nextCalls, 0);
  assert.equal(h.state.currentStep, 4);
  assert.equal(h.state.busy, false);
});

test('saving one character announces the next step without spending an outline generation call',async()=>{
 const h=harness(),messages=[];let generated=0;
 h.context.__initial={...snapshot('A'),currentStep:2};h.context.__message=(_role,text)=>messages.push(text);h.context.__generate=async()=>{generated++;};
 h.run('applyState(__initial);appendMessage=__message;triggerGenerate=__generate;acceptDraft=async()=>{STATE.currentStep=3;return {id:"person",data:{name:"合成人物"}};};loadState=async()=>{};renderAssetCardFromAsset=()=>{};');
 await h.run('handleAcceptOption(0)');assert.equal(generated,0);assert.ok(messages.some(t=>t.includes('可继续补充人物')));assert.equal(h.state.currentStep,3);
 await h.run('promptForNextStep()');assert.equal(generated,1);
});

test('an explicit project link wins over the remembered project and selection updates that link',async()=>{
 const h=harness(),requests=[];h.context.URL=URL;h.context.window.location={href:'http://localhost/workspace.html?projectId=A'};h.context.window.history={replaceState:(_s,_t,url)=>h.context.window.location.href=url};
 h.context.__get=async(route,id)=>{requests.push({route,id});return snapshot(id);};
 h.run('sessionStorage.setItem("ns-project-id","B");apiGet=__get;');await h.run('loadState()');assert.equal(requests[0].id,'A');assert.equal(h.state.project.id,'A');
 h.context.__selected=snapshot('B');h.run('applyState(__selected)');assert.equal(new URL(h.context.window.location.href).searchParams.get('projectId'),'B');
});

test('a missing explicitly linked project never silently opens another project',async()=>{
 const h=harness(),requests=[];h.context.URL=URL;h.context.window.location={href:'http://localhost/workspace.html?projectId=missing'};
 h.context.__get=async(route,id)=>{requests.push({route,id});throw Error('GET '+route+' failed: 404');};
 h.run('sessionStorage.setItem("ns-project-id","B");apiGet=__get;');await assert.rejects(h.run('loadState()'),/404/);assert.equal(requests.length,1);assert.equal(requests[0].id,'missing');assert.equal(h.state.project,null);
});
