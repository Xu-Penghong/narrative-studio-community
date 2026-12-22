const {spawnSync}=require('node:child_process'),path=require('node:path');
const {domainSourceFiles}=require('./source-snapshot.cjs'),root=path.resolve(__dirname,'..');
for(const name of domainSourceFiles(root)){const run=spawnSync(process.execPath,['--check',path.join(root,name)],{stdio:'inherit'});if(run.status!==0)process.exit(run.status||1);}
