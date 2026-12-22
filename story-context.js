// Compatibility entry point; contracts and execution share the domain library.
module.exports={...require('./story-domain/context'),...require('./story-domain/references'),...require('./story-domain/events')};
