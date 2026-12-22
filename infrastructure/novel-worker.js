const {spawn}=require('node:child_process');
const path=require('node:path');
function workerError(message, validation=false) { return Object.assign(new Error(message), validation?{workerValidation:true}:{workerFailure:true}); }
function runWorker(payload) {
  return new Promise((resolve, reject) => {
    // Only this stateless worker receives story text. No provider keys or old workspace config.
    const env = { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
    for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) if (process.env[key]) env[key] = process.env[key];
    const child = spawn(process.env.NARRATIVE_PYTHON || 'python', ['-B', path.join(__dirname, '..', 'novel_engine', 'worker.py')], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    let out = '', err = '', settled = false;
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value); };
    const timer = setTimeout(() => { child.kill(); finish(workerError('小说资料处理超时，请重试。')); }, 15000);
    child.on('error', () => finish(workerError('无法启动小说服务，请安装 Python 3.10+ 或设置 NARRATIVE_PYTHON。')));
    child.stdin.on('error', () => {});
    child.stdout.on('data', chunk => { out += chunk; if (out.length > 2000000) { child.kill(); finish(workerError('小说服务返回过大。')); } });
    child.stderr.on('data', chunk => { err += chunk; });
    child.on('close', code => {
      if (settled) return;
      try { const result = JSON.parse(out); if (code || result.error) return finish(workerError(result.error || '小说服务失败。',Boolean(result.error))); finish(null, result); }
      catch { finish(workerError('小说服务返回无效。' + (err ? '请检查 Python 环境。' : ''))); }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

module.exports={runWorker};
