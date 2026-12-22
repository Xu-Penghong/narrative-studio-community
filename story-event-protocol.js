// Decode provider text at the application boundary; domain tasks are pure.
const {proposalSchema}=require('./story-domain/events');
const {extractionPrompt:buildPrompt,modelState}=require('./story-domain/tasks');
const {strictDecode}=require('./application/story-codec');
module.exports={buildPrompt,strictDecode,proposalSchema,modelState};
