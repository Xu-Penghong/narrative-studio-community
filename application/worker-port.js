const jobs=require('../novel-jobs'),{runWorker}=require('../infrastructure/novel-worker');
function worker(payload){return jobs.invokeWorker(()=>runWorker(payload),payload);}
module.exports={worker};
