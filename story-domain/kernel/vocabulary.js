// Public domain vocabulary. Persistence, schemas and tasks import these values.
function freeze(value){if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;}
const vocabulary=freeze({
 version:1,
 identifiers:{entity:{pattern:'^[A-Za-z0-9][A-Za-z0-9:_-]{0,159}$',maxLength:160}},
 coverage:{objects:'tracked-only',knowledge:'recorded-only'},
 custody:{known:'保管人已知，由characterId指明；后续有效事件可以改变。',unknown:'目前不知道谁保管；不等于明确无人保管，保持未知本身是合法状态。',unassigned:'明确没有指定保管人，实际拿取可以建立保管。',lost:'已经确认遗失或失去控制，去向未知；不要求知道新保管人或下落。'},
 locationKinds:['scene','storage'],objectKinds:['physical','document','record','interface','unspecified'],
 portableKinds:['physical','document','record'],readableKinds:['document','record','interface'],
 factKinds:['verified','claim','hypothesis'],placementKinds:['carried','stored','unknown'],
 channels:['direct','radio','document'],useModes:['read','operate'],
 threadActions:['plant','develop','resolve'],threadStatus:['open','resolved'],
 entities:{characters:{required:['id','name','locationId','destinationId','knownFactIds'],optional:[]},locations:{required:['id','name','kind','parentId'],optional:[]},objects:{required:['id','name','kind','custody','placement'],optional:[]},facts:{required:['id','text','kind','locationId'],optional:['sourceActorId','sourceObjectId']}}
});
module.exports={...vocabulary,freeze};
