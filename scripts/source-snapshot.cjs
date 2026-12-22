// Source-only discovery shared by code fingerprints and manual evaluation.
// Never traverse data/, runtime configuration, credentials or generated output.
const fs=require('node:fs'),path=require('node:path');
function filesIn(root,directory,extension,recursive=false){const relative=[];if(!fs.existsSync(path.join(root,directory)))return relative;for(const item of fs.readdirSync(path.join(root,directory),{withFileTypes:true})){const file=(directory+'/'+item.name).replace(/^\//,'');if(item.isFile()&&item.name.endsWith(extension))relative.push(file);else if(recursive&&item.isDirectory())relative.push(...filesIn(root,file,extension,true));}return relative.sort();}
const layerDirectories=['story-domain','application','legacy','infrastructure','model-adapters'];
const domainSourceFiles=root=>layerDirectories.flatMap(directory=>filesIn(root,directory,'.js',true)).sort();
function evaluationSourceFiles(root){return [...filesIn(root,'','.js'),...domainSourceFiles(root),...filesIn(root,'evaluation','.js',true),...filesIn(root,'novel_engine','.py'),...filesIn(root,'scripts','.cjs')].sort();}
function snapshot(root,destination,files){for(const file of files){const target=path.join(destination,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,file),target);}}
module.exports={domainSourceFiles,evaluationSourceFiles,snapshot};
