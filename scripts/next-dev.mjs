import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { ensureDevelopmentFirebase } from './dev-firebase-setup.mjs';

try {
  await ensureDevelopmentFirebase();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

// Next.js gives an inherited environment variable priority over .env files.
// For local development, let a project file supply the OpenAI key when present.
const localEnvFiles = [
  '.env.development.local',
  '.env.local',
  '.env.development',
  '.env',
];
const hasLocalOpenAiKey = localEnvFiles.some((file) => {
  const path = resolve(process.cwd(), file);
  return existsSync(path) &&
    /^\s*(?:export\s+)?OPENAI_API_KEY\s*=/m.test(readFileSync(path, 'utf8'));
});

const env = { ...process.env };
if (hasLocalOpenAiKey) delete env.OPENAI_API_KEY;

const require = createRequire(import.meta.url);
const nextCli = require.resolve('next/dist/bin/next');
const child = spawn(process.execPath, [nextCli, 'dev', ...process.argv.slice(2)], {
  env,
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error('Failed to start Next.js:', error);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
