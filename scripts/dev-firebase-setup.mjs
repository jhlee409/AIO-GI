import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { constants } from 'node:fs';
import { createRequire } from 'node:module';
import { createPrivateKey } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const clientKeys = ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'STORAGE_BUCKET', 'MESSAGING_SENDER_ID', 'APP_ID']
  .map(name => 'NEXT_PUBLIC_FIREBASE_' + name);
const serverKeys = ['FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY'];
const inspectedKeys = [...clientKeys, ...serverKeys, 'GOOGLE_APPLICATION_CREDENTIALS', 'APPDATA', 'HOME', 'USERPROFILE'];
const placeholder = value => /^(?:your[_ -]|replace[_ -]|change[_ -]|example(?:$|[_ .-])|<)|your private key here|your_project_id/i.test(value);
const usable = value => typeof value === 'string' && !!value.trim() && !placeholder(value.trim());
const validPrivateKey = value => {
  try { createPrivateKey(value.replace(/\\n/g, '\n')); return true; } catch { return false; }
};

// Resolve exactly as Next development does, in a disposable process: no dotenv cache
// or private values escape into terminal output, diagnostics, or the parent environment.
export function readDevelopmentEnvironment(directory, env = process.env) {
  const code = `require(process.argv[1]).loadEnvConfig(process.cwd(),true,{info(){},error(){}});` +
    `process.stdout.write(JSON.stringify(Object.fromEntries(${JSON.stringify(inspectedKeys)}.map(k=>[k,process.env[k]]))));`;
  try {
    return JSON.parse(execFileSync(process.execPath, ['-e', code, require.resolve('@next/env')], {
      cwd: directory, env, encoding: 'utf8', windowsHide: true, timeout: 15000,
      stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 2 * 1024 * 1024,
    }));
  } catch { throw new Error('개발 환경 파일을 읽을 수 없습니다. 파일 접근 권한과 형식을 확인하세요.'); }
}

export async function inspectDevelopmentFirebase({ directory = process.cwd(), env = process.env } = {}) {
  const values = readDevelopmentEnvironment(directory, env);
  const issues = [];
  const issue = (key, reason) => issues.push({ key, reason });
  for (const key of clientKeys) {
    if (!usable(values[key])) issue(key, values[key]?.trim() ? '예시값을 실제 설정으로 변경하세요' : '값이 없습니다');
  }
  const check = (key, pattern) => {
    if (usable(values[key]) && !pattern.test(values[key])) issue(key, '설정 형식을 확인하세요');
  };
  check(clientKeys[0], /^AIza[A-Za-z0-9_-]{35}$/);
  check(clientKeys[1], /^(?:localhost|(?:[a-z0-9-]+\.)+[a-z0-9-]+)(?::\d+)?$/i);
  check(clientKeys[2], /^[a-z][a-z0-9-]{4,61}[a-z0-9]$/);
  check(clientKeys[3], /^[a-z0-9][a-z0-9._-]+[a-z0-9]$/);
  check(clientKeys[4], /^\d+$/);
  check(clientKeys[5], /^\d+:\d+:web:[a-z0-9]+$/i);
  if (values.FIREBASE_PROJECT_ID && values.FIREBASE_PROJECT_ID !== values.NEXT_PUBLIC_FIREBASE_PROJECT_ID) {
    issue('FIREBASE_PROJECT_ID', '웹 설정의 프로젝트 ID와 일치해야 합니다');
  }

  let credentialMode = 'missing';
  if (values.FIREBASE_CLIENT_EMAIL || values.FIREBASE_PRIVATE_KEY) {
    credentialMode = 'environment';
    for (const key of serverKeys) if (!usable(values[key])) issue(key, '서버 인증 설정을 완성하거나 ADC 사용 시 인증 예시값을 제거하세요');
    if (usable(values.FIREBASE_CLIENT_EMAIL) && !/^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/.test(values.FIREBASE_CLIENT_EMAIL)) {
      issue('FIREBASE_CLIENT_EMAIL', '서비스 계정 이메일 형식을 확인하세요');
    }
    if (usable(values.FIREBASE_PRIVATE_KEY) && !validPrivateKey(values.FIREBASE_PRIVATE_KEY)) issue('FIREBASE_PRIVATE_KEY', '서버 비공개 키 형식을 확인하세요');
  } else {
    const home = values.USERPROFILE || values.HOME || os.homedir();
    const defaultFile = process.platform === 'win32'
      ? (values.APPDATA ? path.join(values.APPDATA, 'gcloud/application_default_credentials.json') : null)
      : path.join(home, '.config/gcloud/application_default_credentials.json');
    const file = values.GOOGLE_APPLICATION_CREDENTIALS
      ? path.resolve(directory, values.GOOGLE_APPLICATION_CREDENTIALS) : defaultFile;
    try {
      const adc = JSON.parse(await fs.readFile(file, 'utf8'));
      if (!adc || typeof adc !== 'object' || !usable(adc.type)) throw new Error();
      if (adc.type === 'service_account') {
        if (!usable(adc.client_email) || !usable(adc.project_id) || !usable(adc.private_key) || !validPrivateKey(adc.private_key)) throw new Error();
      } else if (adc.type === 'authorized_user') {
        if (![adc.client_id, adc.client_secret, adc.refresh_token].every(usable)) throw new Error();
      } else if (!['external_account', 'external_account_authorized_user', 'impersonated_service_account'].includes(adc.type)) throw new Error();
      credentialMode = 'adc';
    } catch { issue('서버 인증', '서비스 계정 환경값 또는 이 PC의 ADC 인증 파일이 필요합니다'); }
  }
  return { ready: issues.length === 0, issues, credentialMode };
}

function printGuidance(output, state, directory) {
  output.write('\nAIO-GI Firebase 개발 설정을 준비해야 합니다.\n');
  for (const { key, reason } of state.issues) output.write(`  - ${key}: ${reason}\n`);
  output.write(`\n설정 파일: ${path.join(directory, '.env.local')}\n`);
  output.write('기존 관리자에게 받은 설정 파일을 가져오거나 Firebase Console의 프로젝트 설정 > 일반 > 웹 앱 설정값을 입력하세요.\n');
  output.write('서버는 서비스 계정 환경값 3개 또는 Application Default Credentials(ADC)가 필요합니다.\n');
  output.write('ADC 사용 시 예시의 FIREBASE_CLIENT_EMAIL/PRIVATE_KEY를 제거하세요. Firebase CLI 배포 로그인과 ADC는 별개입니다.\n');
  output.write('터미널 환경변수가 파일보다 우선합니다. 같은 변수의 오래된 값도 확인하세요.\n');
  output.write('설정값·비공개 키는 채팅/GitHub에 올리지 마세요. 로그인·권한 부여는 담당자가 직접 진행합니다.\n');
  output.write('상세 안내: docs/MULTI_PC_WORKFLOW.md (npm run dev의 Firebase 준비 안내)\n');
}

export async function copyEnvironmentFile(source, target) {
  // COPYFILE_EXCL also protects a destination created concurrently or a linked target.
  const stat = await fs.stat(source);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error('환경 설정 파일을 선택하세요 (1MB 이하).');
  await fs.copyFile(source, target, constants.COPYFILE_EXCL);
}

function openLocalEditor(file) {
  if (process.platform !== 'win32') return;
  const child = spawn('notepad.exe', [file], { stdio: 'ignore', windowsHide: false });
  child.on('error', () => {}); // The complete manual-edit path is already printed.
  child.unref();
}

export async function ensureDevelopmentFirebase({ directory = process.cwd(), env = process.env,
  input = process.stdin, output = process.stdout, interactive = !!input.isTTY,
  ask, openEditor = openLocalEditor, inspect = inspectDevelopmentFirebase } = {}) {
  let state = await inspect({ directory, env });
  if (state.ready) return state;
  printGuidance(output, state, directory);
  if (!interactive) throw new Error('Firebase 설정이 미완료되어 서버를 시작하지 않았습니다. 대화형 터미널에서 npm run dev를 실행해 준비 안내를 따르세요.');
  const terminal = ask ? null : createInterface({ input, output });
  const question = ask || (message => terminal.question(message));
  const target = path.join(directory, '.env.local');
  try {
    while (!state.ready) {
      output.write('\n1: 전달받은 환경 파일 가져오기  2: 예시 생성/기존 파일 편집  3: 다시 검사  0: 종료\n');
      const choice = (await question('선택: ')).trim();
      if (choice === '0') throw new Error('Firebase 준비를 중단했습니다. 준비 후 npm run dev를 다시 실행하세요.');
      if (choice === '1') {
        const source = (await question('전달받은 환경 파일의 전체 경로 (내용/비밀번호 입력 금지): ')).trim().replace(/^(?:"(.*)"|'(.*)')$/, '$1$2');
        try {
          await copyEnvironmentFile(path.resolve(directory, source), target);
          output.write('설정 파일을 가져왔습니다. 기존 원본은 그대로 유지합니다.\n');
        } catch (error) {
          output.write(error.code === 'EEXIST' ? '기존 .env.local을 보호하여 가져오지 않았습니다. 2번으로 필요한 항목만 편집하세요.\n' : '파일을 가져오지 못했습니다. 경로·크기·접근 권한을 확인하세요.\n');
        }
      } else if (choice === '2') {
        try { await copyEnvironmentFile(path.join(directory, '.env.example'), target); }
        catch (error) { if (error.code !== 'EEXIST') throw new Error('예시 파일을 준비할 수 없습니다. .env.example과 폴더 권한을 확인하세요.'); }
        output.write(`기존 값을 보존하며 필요한 항목만 편집/저장하세요: ${target}\n`);
        openEditor(target);
        await question('편집을 저장한 뒤 Enter를 누르세요: ');
      } else if (choice !== '3') {
        output.write('0~3 중 하나를 선택하세요.\n');
        continue;
      }
      state = await inspect({ directory, env });
      if (!state.ready) printGuidance(output, state, directory);
    }
    output.write('Firebase 필수값과 로컬 인증 파일 형식을 확인했습니다. 개발 서버를 이어서 실행합니다. 실제 접속·권한은 로그인 후 확인하세요.\n');
    return state;
  } catch (error) {
    if (error.code === 'ERR_USE_AFTER_CLOSE' || error.code === 'ABORT_ERR') throw new Error('설정 입력이 종료됐습니다. 대화형 터미널에서 npm run dev를 다시 실행하세요.');
    throw error;
  } finally { terminal?.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  inspectDevelopmentFirebase().then(state => {
    console.log(JSON.stringify(state, null, 2));
    if (!state.ready) process.exitCode = 1;
  }).catch(() => { console.error('Firebase 개발 설정을 확인할 수 없습니다. 파일 접근 권한과 형식을 확인하세요.'); process.exitCode = 1; });
}
