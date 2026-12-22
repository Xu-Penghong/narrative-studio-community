const {test}=require('node:test'),assert=require('node:assert/strict');
const {cases}=require('./story-planning-cases'),{makeBatch,projectBatch,semanticState}=require('./story-state'),{planPrompt}=require('./story-workflow');
for(const example of cases)test('independent planning target '+example.id+' agrees with the reference transitions',()=>{
 assert.deepEqual(semanticState(projectBatch(example.input.state,makeBatch(example.input.state,'reference',example.referenceEvents))),semanticState(example.expected));
 const prompt=planPrompt(example.input.state,example.input.goal);assert.ok(!prompt.user.includes('requiredEvents'));assert.ok(!prompt.user.includes('referenceEvents'));assert.ok(!prompt.user.includes('"expected"'));assert.ok(!prompt.user.includes('"holdout"'));assert.ok(!prompt.user.includes('846e3201-65cc-4000'));assert.equal(example.input.state.revision,0);
});
