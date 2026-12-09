/** Starts loopback services; --cloud opts into real account storage. Never deploys. */
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from 'node:process';
import { parseEnv } from 'node:util';
const website = fileURLToPath(new URL('..', import.meta.url));
const service = fileURLToPath(new URL('../resume-service/', import.meta.url));
const cloud = process.argv.includes('--cloud');
try {
  loadEnvFile(`${service}.env.local`);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (cloud) {
  Object.assign(
    process.env,
    parseEnv(await readFile(`${service}.env.cloud.local`, 'utf8')),
  );
  if (
    process.env.RESUME_MODE !== 'production' ||
    !process.env.RESUME_DATABASE_URL
  )
    throw new Error(
      'Cloud preview requires RESUME_MODE=production and RESUME_DATABASE_URL in resume-service/.env.cloud.local.',
    );
  process.env.RESUME_LOCAL_PROXY = '1';
  process.env.RESUME_DATA_DIR = `${service}.runtime/cloud`;
} else {
  if (
    process.env.RESUME_MODE === 'production' ||
    process.env.RESUME_DATABASE_URL
  )
    throw new Error(
      'Use npm run dev:resume:cloud for a production database. Local preview never silently connects to cloud storage.',
    );
  process.env.RESUME_MODE = 'local';
}
const proxyKeyFile = `${process.env.RESUME_DATA_DIR || `${service}.runtime`}/proxy-key`;
process.env.RESUME_PROXY_KEY_FILE = proxyKeyFile;
console.log(
  cloud
    ? 'Resume cloud preview: authenticated production storage, loopback website only.'
    : 'Resume local preview: SQLite storage.',
);
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 250);
}
function run(command, args, options = {}) {
  const child = spawn(command, args, { stdio: 'inherit', ...options });
  children.push(child);
  child.on('error', () => {
    console.error(`Could not start ${command}. Install uv and Node 24 first.`);
    stop(1);
  });
  child.on('exit', (code) => {
    if (!stopping) stop(code || 0);
  });
  return child;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
run(
  'uv',
  [
    'run',
    '--locked',
    'uvicorn',
    'app:app',
    '--host',
    '127.0.0.1',
    '--port',
    '8766',
  ],
  { cwd: service },
);
let ready = false;
for (let attempt = 0; attempt < 60 && !stopping; attempt++) {
  try {
    const key = (await readFile(proxyKeyFile, 'utf8')).trim();
    const r = await fetch('http://127.0.0.1:8766/api/resume/health', {
      headers: { 'x-resume-preview-key': key },
      signal: AbortSignal.timeout(1000),
    });
    if (r.ok) {
      ready = true;
      break;
    }
  } catch {
    /* Wait for the local service and dependency installation. */
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!ready) {
  console.error('Local resume service did not become ready.');
  stop(1);
} else
  run(
    process.execPath,
    [
      'node_modules/vinext/dist/cli.js',
      'dev',
      '--hostname',
      '127.0.0.1',
      '--port',
      '3100',
    ],
    { cwd: website, env: { ...process.env, RESUME_PREVIEW: '1' } },
  );
