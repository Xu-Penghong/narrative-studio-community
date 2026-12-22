const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

async function saveMediaResponse(response, type, directory) {
  if (!response.ok) throw new Error(`Media provider returned HTTP ${response.status}`);
  let bytes, extension, mime;
  if (type === 'audio') {
    mime = (response.headers.get('content-type') || '').split(';')[0];
    if (!['audio/mpeg', 'audio/mp3', 'application/octet-stream'].includes(mime)) throw new Error('Expected MP3 audio response');
    bytes = Buffer.from(await response.arrayBuffer());
    extension = 'mp3'; mime = 'audio/mpeg';
  } else {
    const result = await response.json();
    const item = result.data?.[0];
    if (!item?.b64_json) {
      const url = new URL(item?.url || result.url);
      if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid image URL');
      return {url: url.href, type: 'image', remote: true};
    }
    bytes = Buffer.from(item.b64_json, 'base64');
    if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {extension='png'; mime='image/png';}
    else if (bytes[0] === 255 && bytes[1] === 216) {extension='jpg'; mime='image/jpeg';}
    else if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') {extension='webp'; mime='image/webp';}
    else throw new Error('Unrecognized image bytes');
  }
  if (!bytes.length || bytes.length > 64 * 1024 * 1024) throw new Error('Invalid media size');
  const filename = `${randomUUID()}.${extension}`;
  await fs.mkdir(directory, {recursive:true});
  await fs.writeFile(path.join(directory, filename), bytes, {flag:'wx'});
  return {type, path:`outputs/media/${filename}`, url:`/media/${filename}`, mime, bytes:bytes.length};
}
module.exports = {saveMediaResponse};
