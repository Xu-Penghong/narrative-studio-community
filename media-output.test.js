const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {saveMediaResponse} = require('./media-output');
test('binary audio is preserved on disk instead of parsed as JSON', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'narrative-audio-'));
  t.after(() => fs.rm(dir,{recursive:true,force:true}));
  const bytes = Buffer.from('ID3test-response');
  const asset = await saveMediaResponse(new Response(bytes,{headers:{'Content-Type':'audio/mpeg'}}),'audio',dir);
  assert.deepEqual(await fs.readFile(path.join(dir,path.basename(asset.path))),bytes);
  assert.equal(asset.mime,'audio/mpeg');
  assert.match(asset.url,/^\/media\/.+\.mp3$/);
});
test('base64 PNG is decoded and remote image URL is retained', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'narrative-image-'));
  t.after(() => fs.rm(dir,{recursive:true,force:true}));
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH1sAAAAASUVORK5CYII=','base64');
  const asset = await saveMediaResponse(Response.json({data:[{b64_json:bytes.toString('base64')}]}),'image',dir);
  assert.deepEqual(await fs.readFile(path.join(dir,path.basename(asset.path))),bytes);
  const remote = await saveMediaResponse(Response.json({data:[{url:'https://example.com/image.png'}]}),'image',dir);
  assert.equal(remote.remote,true);
});
test('rejects upstream failures, non-audio responses and unsafe image URLs', async () => {
  await assert.rejects(saveMediaResponse(new Response('error',{status:401}),'audio','unused'),/401/);
  await assert.rejects(saveMediaResponse(Response.json({error:'failed'}),'audio','unused'),/Expected MP3/);
  await assert.rejects(saveMediaResponse(Response.json({data:[{url:'javascript:alert(1)'}]}),'image','unused'),/Invalid image URL/);
});
