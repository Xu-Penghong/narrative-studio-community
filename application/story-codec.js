const jobs=require('./jobs'),{decodeObject}=require('../model-adapters/json');
async function strictDecode(raw){return jobs.invokeWorker(()=>{try{return decodeObject(raw);}catch(error){error.workerValidation=true;throw error;}},{action:'decode',raw});}
module.exports={strictDecode};
