// Existing integration tests write beside server.js. Copy only source files so
// they cannot touch a user's project, credentials, or existing local service.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { freePort } = require('./test-helpers.cjs');
const source = path.resolve(__dirname, '..');

async function mockPortRange() {
  for (let attempt = 0; attempt < 20; attempt++) {
    const start = await freePort();
    if (start > 65531) continue;
    const servers = [];
    try {
      for (let offset = 0; offset < 4; offset++) {
        const server = net.createServer();
        servers.push(server);
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(start + offset, '127.0.0.1', resolve);
        });
      }
      return start;
    } catch {} finally {
      await Promise.all(servers.filter(s => s.listening).map(s => new Promise(r => s.close(r))));
    }
  }
  throw new Error('Cannot allocate mock provider ports');
}

async function run() {
  const mode = process.argv[2] || 'all';
  if (!['all', 'unit', 'e2e', 'smoke'].includes(mode)) throw new Error('Unknown test mode: ' + mode);
  const requested = process.argv.slice(3);
  if (requested.length && (mode !== 'unit' || requested.some(name => !/^[a-z0-9-]+\.test\.js$/.test(name) || !fs.existsSync(path.join(source, name))))) throw new Error('Only existing unit test basenames can be selected');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-studio-tests-'));
  const env = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'COMSPEC', 'PATHEXT', 'NARRATIVE_PYTHON']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  env.PORT = env.TEST_PORT = String(await freePort());
  env.TEST_MOCK_PORT = String(await mockPortRange());
  const children = new Set();
  let failed = false;
  const launch = (args, stdio = 'inherit') => {
    const child = spawn(process.execPath, args, { cwd: temp, env, stdio });
    children.add(child);
    child.once('exit', () => children.delete(child));
    return child;
  };
  const command = async args => {
    const child = launch(args);
    const [code] = await once(child, 'exit');
    if (code !== 0) throw new Error('Test process failed: ' + args.join(' ') + ' (exit ' + code + ')');
  };
  try {
    for (const item of fs.readdirSync(source, { withFileTypes: true })) {
      if (item.isFile() && (/\.(js|html)$/.test(item.name) || ['package.json', 'server-contract.json'].includes(item.name))) {
        fs.copyFileSync(path.join(source, item.name), path.join(temp, item.name));
      }
    }
    fs.cpSync(path.join(source, 'novel_engine'), path.join(temp, 'novel_engine'), { recursive: true });
    fs.cpSync(path.join(source, 'story-domain'), path.join(temp, 'story-domain'), { recursive: true });
    for(const directory of ['application','legacy','infrastructure','model-adapters','evaluation'])fs.cpSync(path.join(source,directory),path.join(temp,directory),{recursive:true});
    fs.cpSync(path.join(source, 'scripts'), path.join(temp, 'scripts'), { recursive: true });
    const server = launch(['server.js'], ['ignore', 'ignore', 'inherit']);
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode !== null) throw new Error('Test server exited during startup');
      try {
        const response = await fetch('http://127.0.0.1:' + env.PORT + '/api/health', { signal: AbortSignal.timeout(500) });
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (!ready) throw new Error('Test server startup timed out');
    if (mode === 'all' || mode === 'unit') {
      const tests = requested.length ? requested : fs.readdirSync(temp).filter(name => name.endsWith('.test.js')).sort();
      await command(['--test', '--test-concurrency=1', ...tests]);
    }
    if (mode === 'all' || mode === 'e2e') await command(['wizard-e2e.js']);
    if (mode === 'all' || mode === 'smoke') await command(['smoke-test.js']);
  } catch (error) {
    failed = true;
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await Promise.all([...children].map(async child => {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }));
    if (failed) console.error('Isolated test files retained for diagnosis: ' + temp);
    else fs.rmSync(temp, { recursive: true, force: true });
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
