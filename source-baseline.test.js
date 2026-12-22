const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const baseline=require('./scripts/freeze-baseline.cjs');
test('runnable source baselines exclude private/runtime data and reject changed or overwritten sources',t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'source-baseline-'));
 t.after(()=>{const resolved=path.resolve(directory);if(path.dirname(resolved)===path.resolve(os.tmpdir())&&path.basename(resolved).startsWith('source-baseline-'))fs.rmSync(resolved,{recursive:true,force:true});});
 const root=path.join(directory,'fixture'),output=path.join(directory,'baseline');fs.mkdirSync(root);
 for(const [name,value] of Object.entries({'server.js':'// synthetic server','workspace.html':'synthetic page','package.json':'{"scripts":{"start":"node server.js"}}','server-contract.json':'{}','.env':'SYNTHETIC_ONLY=never-copy','.runtime-config.json':'{"synthetic":true}','project.json':'{"synthetic":true}'}))fs.writeFileSync(path.join(root,name),value);
 fs.mkdirSync(path.join(root,'data'));fs.writeFileSync(path.join(root,'data','projects.json'),'{}');
 const result=baseline.freeze(root,output);assert.equal(result.status,'source-verified');assert.equal(result.quality,'unverified');
 const source=path.join(output,'source');assert.ok(fs.existsSync(path.join(source,'workspace.html')));assert.ok(fs.existsSync(path.join(source,'package.json')));
 for(const privateFile of ['.env','.runtime-config.json','project.json','data'])assert.equal(fs.existsSync(path.join(source,privateFile)),false);
 assert.deepEqual(baseline.verify(output),{releaseId:result.releaseId,files:4,status:'source-verified',quality:'unverified'});
 assert.throws(()=>baseline.freeze(root,output),/已存在/);
 const manifest=JSON.parse(fs.readFileSync(path.join(output,'manifest.json')));assert.equal(manifest.verification.software,'not-run');assert.equal(manifest.verification.literature,'ungraded');
 fs.appendFileSync(path.join(source,'server.js'),'\n// changed');assert.throws(()=>baseline.verify(output),/已经变化/);
});
test('source identity uses bytes and detects added runtime source without reading project data',t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'source-baseline-'));
 t.after(()=>{if(path.dirname(path.resolve(directory))===path.resolve(os.tmpdir())&&path.basename(directory).startsWith('source-baseline-'))fs.rmSync(directory,{recursive:true,force:true});});
 fs.writeFileSync(path.join(directory,'server.js'),'line\n');const first=baseline.identity(directory);
 fs.writeFileSync(path.join(directory,'server.js'),'line\r\n');assert.notEqual(baseline.identity(directory).releaseId,first.releaseId);
 fs.writeFileSync(path.join(directory,'server.js'),'line\n');fs.writeFileSync(path.join(directory,'extra.js'),'// new module');assert.notEqual(baseline.identity(directory).releaseId,first.releaseId);
});
