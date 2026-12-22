// Request-local notation and output bounds are protocol, not story truths.
const kernel=require('../kernel/vocabulary'),prefixes={characters:'P',locations:'L',objects:'O',facts:'F'};
const wire=kernel.freeze({...kernel,identifiers:{...kernel.identifiers,creationKey:{pattern:'^[a-z][a-z0-9_-]{0,39}$',maxLength:40}},entities:Object.fromEntries(Object.entries(kernel.entities).map(([kind,fields])=>[kind,{...fields,prefix:prefixes[kind]}])),limits:{locations:4,positions:20,objects:8,facts:6,threads:6,characters:6,relationships:10,planEvents:40}});
module.exports=wire;
