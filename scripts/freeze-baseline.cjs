// A runnable source snapshot, never a backup of projects or model settings.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {evaluationSourceFiles,snapshot}=require('./source-snapshot.cjs');
const hash=value=>createHash('sha256').update(value).digest('hex');
function files(root){
 const publicFiles=fs.readdirSync(root,{withFileTypes:true}).filter(item=>item.isFile()&&item.name.endsWith('.html')).map(item=>item.name);
 return [...new Set([...evaluationSourceFiles(root),...publicFiles,...['package.json','server-contract.json','AGENTS.md','README.md'].filter(file=>fs.existsSync(path.join(root,file)))])].sort();
}
function identity(root){
 const entries=files(root).map(file=>{const bytes=fs.readFileSync(path.join(root,file));return {path:file,bytes:bytes.length,sha256:hash(bytes)};});
 return {releaseId:'source-'+hash(JSON.stringify(entries)),files:entries};
}
function verify(directory){
 const manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json'),'utf8'));
 if(manifest.version!==1||!Array.isArray(manifest.files)||!/^source-[a-f0-9]{64}$/.test(manifest.releaseId))throw Error('基线清单无效。');
 const actual=identity(path.join(directory,'source'));
 if(actual.releaseId!==manifest.releaseId||JSON.stringify(actual.files)!==JSON.stringify(manifest.files))throw Error('基线源码已经变化；不能沿用原版本的验证结论。');
 return {releaseId:actual.releaseId,files:actual.files.length,status:'source-verified',quality:'unverified'};
}
function freeze(root,directory){
 if(!path.isAbsolute(directory))throw Error('基线输出须为绝对路径。');
 if(fs.existsSync(directory))throw Error('基线目录已存在；不覆盖既有源码或验证记录。');
 const manifest={version:1,...identity(root),createdAt:new Date().toISOString(),verification:{software:'not-run',protocol:'not-run',continuity:'ungraded',literature:'ungraded'},policy:'仅源码；不含项目、凭据、配置、媒体或日志。冻结不代表测试或成文质量通过。'};
 fs.mkdirSync(directory,{recursive:true});snapshot(root,path.join(directory,'source'),manifest.files.map(row=>row.path));
 if(identity(root).releaseId!==manifest.releaseId)throw Error('冻结期间源码变化，请使用新目录重新冻结。');
 fs.writeFileSync(path.join(directory,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx'});
 return {...verify(directory),directory,sourceDirectory:path.join(directory,'source')};
}
if(require.main===module){
 try{
  const [mode,directory,...extra]=process.argv.slice(2);
  if(!['--output','--verify'].includes(mode)||!directory||extra.length||!path.isAbsolute(directory))throw Error('使用 --output 或 --verify，并指定一个绝对目录。');
  console.log(JSON.stringify(mode==='--output'?freeze(path.resolve(__dirname,'..'),directory):verify(directory)));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports={files,identity,freeze,verify};
