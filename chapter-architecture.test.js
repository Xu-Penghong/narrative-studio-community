const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {fingerprint}=require('./application/source-identity');
test('source identity extraction retains the previously stored fingerprints',()=>{
 // Frozen from the pre-refactor implementation using synthetic inputs only.
 assert.equal(fingerprint({project:{id:'one',idea:'合成灵感'},assets:[]}),'e58a1e33cd27f918af352365bcc402d0a03fe93181b1bbd7b6895b8fad2ab6d4');
 assert.equal(fingerprint({project:{id:'two',idea:'合成灵感'},chapterEngine:'writing',novelSettings:{totalChapters:3,wordsPerChapter:800},assets:[{id:'world',type:'world',fields:{era:'当代'},data:{era:'当代'},revision:2,stale:false}]}),'2b08e8d548d816c5305bc58ae07a6878ac9ecbd34ddd2690afe5d2c0e62209b7');
});
test('project chapter composition has no local dependency cycle and project context belongs to the application',()=>{
 const done=new Set(),active=[];
 function visit(file){const absolute=path.resolve(__dirname,file);if(active.includes(absolute))assert.fail('Dependency cycle: '+active.concat(absolute).map(f=>path.relative(__dirname,f)).join(' -> '));if(done.has(absolute))return;
  active.push(absolute);const source=fs.readFileSync(absolute,'utf8');for(const [,dependency]of source.matchAll(/require\(['"]([^'"]+)['"]\)/g)){if(!dependency.startsWith('.'))continue;const bare=path.resolve(path.dirname(absolute),dependency),target=[bare,bare+'.js',path.join(bare,'index.js')].find(f=>fs.existsSync(f)&&fs.statSync(f).isFile());if(target&&target.endsWith('.js'))visit(path.relative(__dirname,target));}active.pop();done.add(absolute);
 }
 visit('application/chapter-service.js');assert.ok(done.has(path.join(__dirname,'application/chapter-context.js')));assert.ok(!fs.existsSync(path.join(__dirname,'story-domain/model/manuscript-context.js')));
 const identity=fs.readFileSync(path.join(__dirname,'application/source-identity.js'),'utf8');assert.deepEqual([...identity.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map(m=>m[1]),['node:crypto']);
});
