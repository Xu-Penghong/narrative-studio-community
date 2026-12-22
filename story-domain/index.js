// Pure public API. No model client, repository, file I/O or application import.
const state=require('./state'),actions=require('./actions'),events=require('./events');
function inspectAction(value,event){return events.inspectSequence(value,[event]);}
module.exports={version:require('./vocabulary').version,vocabulary:require('./vocabulary'),state,actions:actions.definitions,events,alignment:require('./alignment'),references:require('./references'),context:require('./context'),declarations:require('./declarations'),threads:require('./threads'),characters:require('./characters'),tasks:require('./tasks'),inspectAction,inspectSequence:events.inspectSequence};
