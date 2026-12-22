// Pure source identity shared by use cases. No repository or engine imports.
const {createHash}=require('node:crypto');
function fingerprint(state){
 return createHash('sha256').update(JSON.stringify({idea:state.project.idea,settings:state.novelSettings,chapterEngine:state.chapterEngine,assets:state.assets.map(a=>({id:a.id,type:a.type,fields:a.fields,data:a.data,revision:a.revision,stale:a.stale}))})).digest('hex');
}
module.exports={fingerprint};
