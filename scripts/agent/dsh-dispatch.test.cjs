/**
 * `scripts/agent/lib/dsh-dispatch.cjs` 的单元测试（node:test，零依赖、不联网）。
 *
 * ## 为什么要有它
 *
 * 派活机制**从 pi 换成了 dsh**（issue #123）⇒ 这段代码决定：
 * - 起的是**哪个**运行时（dsh ⇒ 不是 pi）；
 * - 模型走**我们自己的 provider**（⇒ 不依赖 pi-ai）；
 * - 系统提示词是**我们的开发流程**（`docs/flow/研发循环.md` ⇒ 唯一事实源；
 *   旧的 `.pi/prompts/dev.md` 已随 issue #387 退役）。
 *
 * 这三件事一旦被改错 ⇒ 派活会「安静地跑偏」（用错提示词 / 用错模型）⇒ 必须有测试兜住。
 *
 * ## 跑法
 *
 * ```bash
 * node --test scripts/agent/*.test.cjs
 * ```
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  buildChildEnv,
  dispatchConfig,
  ensureDispatchProfile,
  globalNodeRoot,
  pluginFingerprint,
  profileManifest,
  profilePatch,
  resolveApiKey,
  resolveDshBin,
  startDispatchSession,
} = require('./lib/dsh-dispatch.cjs');

/** 仓根目录（脚本在仓里跑）。 */
const REPO_ROOT = path.resolve(__dirname, '..', '..');

test('dispatchConfig：缺省值（**我们自己的 provider** ⇒ 不是 pi 的 provider/model）', () => {
  const config = dispatchConfig(REPO_ROOT, {});
  // ⚠️ **手里没 key 时**的缺省：DeepSeek 官方（与服务本体一致 ⇒ 一把 key 两处用）。
  assert.strictEqual(config.provider, 'deepseek-direct');
  assert.strictEqual(config.model, 'deepseek-chat');
  assert.strictEqual(config.profile, 'dispatch');
  assert.strictEqual(config.baseURL, 'https://api.deepseek.com/v1');
  // ⚠️ dsh 的 home 在 `.scratch` 下 ⇒ 不进 git
  assert.ok(config.dshHome.includes(path.join('.scratch', 'dispatch')));
  // ⚠️ 系统提示词还是**我们的开发流程**（issue #387 ⇒ 指向唯一事实源）
  assert.strictEqual(
    config.promptPath,
    path.join(REPO_ROOT, 'docs', 'flow', '研发循环.md'),
  );
  // ⚠️ **指向的文件必须真的在**（⇒ 别让派活器带着一条死路径上线）
  assert.ok(fs.existsSync(config.promptPath));
});

test('dispatchConfig：**按手里有什么 key 选路由**（只有 MiniMax ⇒ minimax）', () => {
  const config = dispatchConfig(REPO_ROOT, { MINIMAX_CN_API_KEY: 'mm' });
  assert.strictEqual(config.provider, 'minimax');
  assert.strictEqual(config.model, 'MiniMax-M3');
  assert.strictEqual(config.baseURL, 'https://api.minimaxi.com/v1');
});

test('dispatchConfig：有 DeepSeek key ⇒ 官方路由（两个 key 都在也优先它）', () => {
  const config = dispatchConfig(REPO_ROOT, {
    DEEPSEEK_API_KEY: 'ds',
    MINIMAX_CN_API_KEY: 'mm',
  });
  assert.strictEqual(config.provider, 'deepseek-direct');
  assert.strictEqual(config.model, 'deepseek-chat');
  assert.strictEqual(config.baseURL, 'https://api.deepseek.com/v1');
});

test('dispatchConfig：显式 provider ⇒ **模型与地址跟着换**（不许配错）', () => {
  const config = dispatchConfig(REPO_ROOT, {
    DEEPSEEK_API_KEY: 'ds',
    DISPATCH_PROVIDER: 'minimax',
  });
  assert.strictEqual(config.provider, 'minimax');
  assert.strictEqual(config.model, 'MiniMax-M3');
  assert.strictEqual(config.baseURL, 'https://api.minimaxi.com/v1');
});

test('dispatchConfig：环境变量覆盖（换厂商只改配置）', () => {
  const config = dispatchConfig(REPO_ROOT, {
    DISPATCH_PROVIDER: 'deepseek',
    DISPATCH_MODEL: 'deepseek-chat',
    DISPATCH_BASE_URL: 'https://api.deepseek.com/v1',
    DISPATCH_DSH_PROFILE: 'other',
  });
  assert.strictEqual(config.provider, 'deepseek');
  assert.strictEqual(config.model, 'deepseek-chat');
  assert.strictEqual(config.baseURL, 'https://api.deepseek.com/v1');
  assert.strictEqual(config.profile, 'other');
});

test('resolveDshBin：`DISPATCH_DSH_BIN` 优先', () => {
  assert.strictEqual(
    resolveDshBin(REPO_ROOT, { DISPATCH_DSH_BIN: '/tmp/dsh.js' }),
    '/tmp/dsh.js',
  );
});

/* ------------------------------------------------------------------ *
 * issue #411：dsh 运行时**搬出本仓** ⇒ 候选从「仓里那套 `dsh/` 的 `node_modules`」
 * 改成「**全局安装**（`npm root -g`）」⇒ `DISPATCH_DSH_BIN` 仍是最高优先级。
 * ------------------------------------------------------------------ */

/**
 * 造一份「假的 dsh 运行时」（**只是让 `fs.existsSync` 命中** ⇒ 不需要真装 dsh）。
 *
 * @param {string} nodeModulesDir 运行时所在的**那个 `node_modules` 目录**。
 * @returns {string} 造出来的 `lib/bin.js` 路径。
 */
function makeFakeDshIn(nodeModulesDir) {
  const bin = path.join(nodeModulesDir, '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.writeFileSync(bin, '// fake dsh\n', 'utf8');
  return bin;
}

/** 造一个**空的**全局 root（⇒ 「全局也没装 dsh」那个现场）。 */
function emptyGlobalRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-empty-global-'));
}

test('resolveDshBin：**全局安装**那份会被找到（dsh 已搬出本仓 ⇒ 靠 `npm root -g`）', () => {
  const globalRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-global-root-'));
  try {
    const bin = makeFakeDshIn(globalRoot);
    assert.strictEqual(
      resolveDshBin(REPO_ROOT, { DISPATCH_DSH_GLOBAL_ROOT: globalRoot }),
      bin,
    );
  } finally {
    fs.rmSync(globalRoot, { recursive: true, force: true });
  }
});

test('resolveDshBin：**不再**用仓里那套 `dsh/` 的 `node_modules`（issue #411 ⇒ 那个候选已删）', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-legacy-dsh-dir-'));
  const globalRoot = emptyGlobalRoot();
  try {
    // ⚠️ **旧候选的位置**（本地装过）⇒ 现在**不该**被选中。
    const legacy = makeFakeDshIn(path.join(repo, 'dsh', 'node_modules'));
    assert.strictEqual(resolveDshBin(repo, { DISPATCH_DSH_GLOBAL_ROOT: globalRoot }), '');
    // ✅ 那份还在，但**没人用它**了。
    assert.ok(fs.existsSync(legacy));
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(globalRoot, { recursive: true, force: true });
  }
});

test('resolveDshBin：仓根 `node_modules` 里那份仍然算数（**本地的优先于全局的**）', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-local-dsh-'));
  const globalRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-global-root-'));
  try {
    const local = makeFakeDshIn(path.join(repo, 'node_modules'));
    makeFakeDshIn(globalRoot);
    assert.strictEqual(
      resolveDshBin(repo, { DISPATCH_DSH_GLOBAL_ROOT: globalRoot }),
      local,
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(globalRoot, { recursive: true, force: true });
  }
});

test('resolveDshBin：哪儿都没有 ⇒ 空串（⇒ 派活时报「怎么装」）', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-no-dsh-'));
  const globalRoot = emptyGlobalRoot();
  try {
    assert.strictEqual(
      resolveDshBin(repo, { DISPATCH_DSH_GLOBAL_ROOT: globalRoot }),
      '',
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(globalRoot, { recursive: true, force: true });
  }
});

test('globalNodeRoot：`DISPATCH_DSH_GLOBAL_ROOT` 指路 ⇒ 原样返回（不查 npm）', () => {
  assert.strictEqual(globalNodeRoot({ DISPATCH_DSH_GLOBAL_ROOT: '/tmp/dsh-root' }), '/tmp/dsh-root');
});

test('startDispatchSession：找不到 dsh ⇒ **友好报错并说清怎么装**（不许静默跳过）', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-no-dsh-'));
  const globalRoot = emptyGlobalRoot();
  try {
    assert.throws(
      () =>
        startDispatchSession({
          repoRoot: repo,
          worktreePath: repo,
          message: '做点事',
          logPath: path.join(repo, 'out.log'),
          env: { DISPATCH_DSH_GLOBAL_ROOT: globalRoot },
        }),
      (error) => {
        // ⚠️ **不许**静默跳过派活 ⇒ 必须**报错**。
        assert.match(error.message, /找不到 dsh 运行时/);
        // ⚠️ **说清怎么装**（人不用自己去翻文档）。
        assert.match(error.message, /npm i -g @deepseek-ai\/dsh/);
        // ⚠️ 也给出「指路」的办法（`DISPATCH_DSH_BIN` 仍是最高优先级）。
        assert.match(error.message, /DISPATCH_DSH_BIN/);
        return true;
      },
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(globalRoot, { recursive: true, force: true });
  }
});

test('profileManifest：bundle 里有 dsh-base 与 headless（**一次性任务模式**）', () => {
  const manifest = profileManifest('dispatch');
  assert.deepStrictEqual(manifest.dsh.profile.bundles, [
    '@deepseek-ai/dsh-base',
    '@deepseek-ai/dsh-headless',
  ]);
  assert.strictEqual(manifest.name, 'dsh-profile-dispatch');
});

test('profilePatch：插我们的插件 + **声明模型路由**（provider 归位给 dsh 自带的适配器）', () => {
  const config = dispatchConfig(REPO_ROOT, { DISPATCH_PROVIDER: 'minimax' });
  const patch = profilePatch(config);
  assert.ok(patch.includes("name: '@ai-admin/dsh-plugin'"));
  assert.ok(patch.includes('provider: minimax'));
  assert.ok(patch.includes('model: MiniMax-M3'));
  // ⚠️ issue #168：路由写在 **dsh 自带的 pi-ai 适配器**那一段里（不是自己写 provider）。
  assert.ok(patch.includes('- id: llm-pi-ai'));
  assert.ok(patch.includes('api: openai-completions'));
  assert.ok(patch.includes('baseURL: "https://api.minimaxi.com/v1"'));
  // ⚠️ **凭据只写变量名** ⇒ 补丁里没有密钥。
  assert.ok(patch.includes('apiKeyEnv: "DISPATCH_API_KEY"'));
  assert.ok(!patch.includes('secret'));
  // ⚠️ **不声明思考档位** ⇒ 与旧的自研适配器一致（不发思考参数 ⇒ 不挤占 max_tokens）。
  assert.ok(patch.includes('reasoningEfforts: false'));
});

test('buildChildEnv：系统提示词是 base64 的**开发流程** + 权限是「不等人」', () => {
  const config = dispatchConfig(REPO_ROOT, {});
  const env = buildChildEnv(config, { systemPrompt: '你是开发 agent', apiKey: 'k' }, {});
  assert.strictEqual(
    Buffer.from(env.AI_DSH_SYSTEM_PROMPT, 'base64').toString('utf8'),
    '你是开发 agent',
  );
  // ⚠️ 派活的子代理**没人点同意** ⇒ 不能停在等人批准上
  assert.strictEqual(env.DSH_PERMISSION_MODE, 'danger-full-access');
  assert.strictEqual(env.AI_DSH_PROVIDER, 'deepseek-direct');
  assert.strictEqual(env.DSH_HOME, config.dshHome);
});

test('buildChildEnv：凭据**只**进 apiKeyEnv 那个变量（不许漏到别的变量里）', () => {
  const config = dispatchConfig(REPO_ROOT, {});
  const env = buildChildEnv(config, { systemPrompt: 'p', apiKey: 'secret-key' }, {});
  // ⚠️ issue #168：dsh 自带的适配器按补丁里的 `apiKeyEnv` 去环境变量里取 key
  //    ⇒ 密钥必须落在**那个名字**的变量里（且只有那儿）。
  assert.strictEqual(env[config.apiKeyEnv], 'secret-key');
  const leaks = Object.entries(env).filter(
    ([name, value]) => name !== config.apiKeyEnv && String(value).includes('secret-key'),
  );
  assert.deepStrictEqual(leaks, []);
});

test('resolveApiKey：环境变量优先', () => {
  const config = dispatchConfig(REPO_ROOT, { DISPATCH_API_KEY: 'from-env' });
  assert.strictEqual(resolveApiKey(config, { DISPATCH_API_KEY: 'from-env' }), 'from-env');
});

test('resolveApiKey：**不再**借 pi 的 auth.json（派活彻底不碰 pi 的任何东西）', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-home-'));
  fs.mkdirSync(path.join(home, '.pi', 'agent'), { recursive: true });
  fs.writeFileSync(
    path.join(home, '.pi', 'agent', 'auth.json'),
    JSON.stringify({ 'minimax-cn': { type: 'api_key', key: 'borrowed' } }),
    'utf8',
  );
  const config = dispatchConfig(REPO_ROOT, {});
  const key = resolveApiKey(config, { HOME: home, USERPROFILE: home });
  // ⚠️ issue #123 收尾：连**凭据文件**也不借 ⇒ 「不要 pi」更彻底。
  assert.strictEqual(key, '');
});

test('resolveApiKey：什么都没有 ⇒ 空串（**不猜**）', () => {
  const config = dispatchConfig(REPO_ROOT, {});
  const key = resolveApiKey(config, { HOME: path.join(os.tmpdir(), 'nope-not-here') });
  assert.strictEqual(key, '');
});

/* ------------------------------------------------------------------ *
 * issue #158：profile 里那份插件拷贝**要跟着插件变**。
 *
 * 旧判据是「**依赖已经是这个路径 ⇒ 直接跳过**」⇒ `pnpm add file:` 拷进去的
 * 永远是旧拷贝 ⇒ 我们把 `DSH_AI_*` 改名成 `AI_DSH_*` ⇒ dsh 报
 * `NO_ADAPTER: no adapter registered for provider "minimax"` ⇒ 派活瘫。
 * ------------------------------------------------------------------ */

/**
 * 假 pnpm 的源码（**模仿 pnpm 的 `file:` 拷贝** ⇒ 不联网、不装真依赖）。
 *
 * ⚠️ **还模仿了真 pnpm 的一个关键行为**（issue #255）：
 *    `package.json` / `pnpm-lock.yaml` 里若记着**指向已不存在目录**的 `file:` 依赖
 *    ⇒ 真 pnpm 解析它就去 scandir 那个目录 ⇒ **ENOENT** ⇒ 派活卡死
 *    ⇒ 假 pnpm 也照做（否则测不出「自愈」到底生效没有）。
 */
const FAKE_PNPM = `
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);

/**
 * 找一条**指向已不存在目录**的 file: 依赖（**跟真 pnpm 一样会 ENOENT**）。
 */
function findStaleFileDep(skipSpec) {
  const specs = new Set();
  const manifestPath = path.join(process.cwd(), 'package.json');
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    for (const value of Object.values(manifest.dependencies || {})) {
      if (typeof value === 'string' && value.startsWith('file:')) specs.add(value);
    }
  } catch {}
  // ⚠️ **三处**都记着 file: 依赖（**真 pnpm 三处都会读**）：
  //    工作区的 lockfile · **虚拟仓库里的「当前 lockfile」**（真正报 ENOENT 的那个）· 清单。
  for (const lockPath of [
    path.join(process.cwd(), 'pnpm-lock.yaml'),
    path.join(process.cwd(), 'node_modules', '.pnpm', 'lock.yaml'),
  ]) {
    try {
      const text = fs.readFileSync(lockPath, 'utf8');
      const re = /file:([^\\s'"\\n]+)/g;
      let match;
      while ((match = re.exec(text)) !== null) specs.add('file:' + match[1]);
    } catch {}
  }
  for (const candidate of specs) {
    if (candidate === skipSpec) continue;
    const target = candidate.slice('file:'.length);
    if (!target) continue;
    if (!fs.existsSync(target)) return target;
  }
  return '';
}

// ⚠️ **--version**：真 pnpm 有这个子命令（派活器拿它探测 pnpm 在不在）⇒ 这里要答得上。
if (args.includes('--version')) {
  process.stdout.write('9.0.0\\n');
  process.exit(0);
}

// ⚠️ **模拟失败**（测「pnpm 跑了但失败」那条报错路径 ⇒ issue #255 · F2）。
if (process.env.FAKE_PNPM_FAIL) {
  process.stderr.write(process.env.FAKE_PNPM_FAIL + '\\n');
  process.exit(1);
}

const arg = args.find((a) => a.includes('@file:')) || '';
const at = arg.indexOf('@file:');
const spec = at >= 0 ? arg.slice(at + 1) : '';
const source = spec.startsWith('file:') ? spec.slice('file:'.length) : '';

// ⚠️ **真 pnpm 的行为**：先解析 lockfile ⇒ 旧 file: 依赖指向已不存在目录 ⇒ ENOENT。
const stale = findStaleFileDep(spec);
if (stale) {
  process.stderr.write("ENOENT: no such file or directory, scandir '" + stale + "'\\n");
  process.exit(1);
}

const target = path.join(process.cwd(), 'node_modules', '@ai-admin', 'dsh-plugin');
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(path.dirname(target), { recursive: true });
if (source) {
  fs.cpSync(source, target, { recursive: true });
}
const manifestPath = path.join(process.cwd(), 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.dependencies = manifest.dependencies || {};
manifest.dependencies['@ai-admin/dsh-plugin'] = spec;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\\n');
if (process.env.FAKE_PNPM_LOG) {
  fs.appendFileSync(process.env.FAKE_PNPM_LOG, spec + '\\n');
}
`;

/** 装「假 pnpm」并把它放到 PATH 前面（**我们的代码起的就是它**）。 */
function installFakePnpm(binDir) {
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(path.join(binDir, 'fake-pnpm.cjs'), FAKE_PNPM);
  if (process.platform === 'win32') {
    // ⚠️ Windows 上 `.cmd` 才能被 shell 找到（PATHEXT）。
    fs.writeFileSync(
      path.join(binDir, 'pnpm.cmd'),
      '@echo off\r\nnode "%~dp0fake-pnpm.cjs" %*\r\n',
    );
    return;
  }
  const shim = path.join(binDir, 'pnpm');
  fs.writeFileSync(shim, '#!/bin/sh\nexec node "$(dirname "$0")/fake-pnpm.cjs" "$@"\n');
  fs.chmodSync(shim, 0o755);
}

/** 造一个「插件目录」（**内容可控** ⇒ 改内容就是改插件）。 */
function makePlugin(dir, content) {
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    `${JSON.stringify({
      name: '@ai-admin/dsh-plugin',
      version: '0.0.0',
      private: true,
      type: 'module',
      main: 'src/index.js',
    })}\n`,
  );
  fs.writeFileSync(path.join(dir, 'src', 'index.js'), content);
  return dir;
}

/** 假 pnpm 被叫了几次（**每次记一行**）。 */
function pnpmCalls(work) {
  const log = path.join(work, 'pnpm.log');
  if (!fs.existsSync(log)) {
    return [];
  }
  return fs
    .readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line.length > 0);
}

/** 在**假 pnpm** 环境里跑一段验收（**跑完把 PATH 与环境变量还回去**）。 */
function withFakePnpm(run) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-profile-'));
  const originalPath = process.env.PATH;
  try {
    installFakePnpm(path.join(work, 'bin'));
    process.env.PATH = `${path.join(work, 'bin')}${path.delimiter}${originalPath ?? ''}`;
    process.env.FAKE_PNPM_LOG = path.join(work, 'pnpm.log');
    run(work);
  } finally {
    if (originalPath === undefined) {
      delete process.env.PATH;
    } else {
      process.env.PATH = originalPath;
    }
    delete process.env.FAKE_PNPM_LOG;
    delete process.env.FAKE_PNPM_FAIL;
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * 在**没有 pnpm** 的环境里跑一段验收（⇒ PATH 里只有临时目录 ⇒ 找不到 pnpm）。
 *
 * ⚠️ **为什么要有它**（issue #255 · F2）：旧实现把「pnpm 跑了但失败」也包成
 *    「失败（需要 pnpm）」⇒ **误导** ⇒ 真因看不见。
 */
function withNoPnpm(run) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-no-pnpm-'));
  const originalPath = process.env.PATH;
  try {
    fs.mkdirSync(path.join(work, 'bin'), { recursive: true });
    process.env.PATH = path.join(work, 'bin');
    run(work);
  } finally {
    if (originalPath === undefined) {
      delete process.env.PATH;
    } else {
      process.env.PATH = originalPath;
    }
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** 造一份派活配置（**指向临时目录** ⇒ 不碰真的 `.scratch`）。 */
function dispatchConfigIn(work, pluginDir) {
  const config = dispatchConfig(REPO_ROOT, {
    DISPATCH_DSH_HOME: path.join(work, 'dsh-home'),
    DISPATCH_DSH_PROFILE: 'dispatch',
  });
  config.pluginPath = pluginDir;
  return config;
}

/** profile 里那份拷贝。 */
function copiedFile(config) {
  return path.join(
    config.dshHome,
    'profiles',
    config.profile,
    'node_modules',
    '@ai-admin',
    'dsh-plugin',
    'src',
    'index.js',
  );
}

test('ensureDispatchProfile：**插件内容改了 ⇒ profile 里的拷贝跟着变**', () => {
  withFakePnpm((work) => {
    const pluginDir = makePlugin(path.join(work, 'plugin'), "export const v = 'v1';\n");
    const config = dispatchConfigIn(work, pluginDir);

    ensureDispatchProfile(config);
    assert.ok(fs.readFileSync(copiedFile(config), 'utf8').includes('v1'));

    // ⚠️ **改插件**（这次的真事：把 `DSH_AI_*` 改名成 `AI_DSH_*`）。
    fs.writeFileSync(path.join(pluginDir, 'src', 'index.js'), "export const v = 'v2';\n");
    ensureDispatchProfile(config);

    assert.ok(fs.readFileSync(copiedFile(config), 'utf8').includes('v2'));
    assert.strictEqual(pnpmCalls(work).length, 2);
  });
});

test('ensureDispatchProfile：**内容没变 ⇒ 不重装**（pnpm 装东西要联网、要时间）', () => {
  withFakePnpm((work) => {
    const pluginDir = makePlugin(path.join(work, 'plugin'), "export const v = 'v1';\n");
    const config = dispatchConfigIn(work, pluginDir);

    ensureDispatchProfile(config);
    ensureDispatchProfile(config);
    ensureDispatchProfile(config);

    assert.strictEqual(pnpmCalls(work).length, 1);
  });
});

test('ensureDispatchProfile：profile 里的拷贝**被人删了** ⇒ 重新装', () => {
  withFakePnpm((work) => {
    const pluginDir = makePlugin(path.join(work, 'plugin'), "export const v = 'v1';\n");
    const config = dispatchConfigIn(work, pluginDir);

    ensureDispatchProfile(config);
    fs.rmSync(path.join(config.dshHome, 'profiles', 'dispatch', 'node_modules'), {
      recursive: true,
      force: true,
    });
    ensureDispatchProfile(config);

    assert.strictEqual(pnpmCalls(work).length, 2);
    assert.ok(fs.readFileSync(copiedFile(config), 'utf8').includes('v1'));
  });
});

/* ------------------------------------------------------------------ *
 * issue #255：插件**搬过家**后，残留的旧 profile 能**自愈**（不再卡死派活）。
 *
 * 实测（issue #246 派活失败的真因）：AI 产品线删除时插件从
 * `backend/ai/dsh-plugin/` 搬到了 `scripts/agent/dsh-plugin/`
 * ⇒ 旧 profile 的 `package.json` 与 `pnpm-lock.yaml` 里**还记着**
 * 指向**已不存在目录**的 `file:` 依赖
 * ⇒ pnpm 解析 lockfile 时就 scandir 那个目录 ⇒ **ENOENT** ⇒ 派活直接卡死。
 * ------------------------------------------------------------------ */

/**
 * 造一个「AI 时代留下的旧 profile」（**依赖与 lockfile 都指着旧目录**）。
 *
 * ⚠️ **三处旧痕迹**都造出来（**真 pnpm 三处都会读**）：
 *  1. `package.json` 的旧依赖；
 *  2. 工作区的 `pnpm-lock.yaml`；
 *  3. **虚拟仓库里的「当前 lockfile」**（`node_modules/.pnpm/lock.yaml`）
 *     ⇒ ⚠️ **真正报 ENOENT 的就是它**（实测 · 真 pnpm 11.22）。
 *
 * @param {object} config 派活配置。
 * @param {string} oldSpec 旧 spec（指向**已不存在**的目录）。
 * @returns {string} profile 目录。
 */
function makeStaleProfile(config, oldSpec) {
  const profileDir = path.join(config.dshHome, 'profiles', config.profile);
  fs.mkdirSync(profileDir, { recursive: true });
  const manifest = profileManifest(config.profile);
  manifest.dependencies = { '@ai-admin/dsh-plugin': oldSpec };
  fs.writeFileSync(
    path.join(profileDir, 'package.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
  const lockText =
    `lockfileVersion: '9.0'\n` +
    `importers:\n` +
    `  .:\n` +
    `    dependencies:\n` +
    `      '@ai-admin/dsh-plugin':\n` +
    `        specifier: ${oldSpec}\n` +
    `        version: ${oldSpec}\n`;
  fs.writeFileSync(path.join(profileDir, 'pnpm-lock.yaml'), lockText, 'utf8');
  // ⚠️ **虚拟仓库**（`.pnpm`）里的「当前 lockfile」+ 旧插件的那份拷贝。
  const storeDir = path.join(profileDir, 'node_modules', '.pnpm');
  fs.mkdirSync(storeDir, { recursive: true });
  fs.writeFileSync(path.join(storeDir, 'lock.yaml'), lockText, 'utf8');
  const staleCopy = path.join(
    storeDir,
    '@ai-admin+dsh-plugin@file+..+..+..+backend+ai+dsh-plugin',
  );
  fs.mkdirSync(staleCopy, { recursive: true });
  fs.writeFileSync(path.join(staleCopy, 'stale.txt'), '旧拷贝\n', 'utf8');
  return profileDir;
}

test('ensureDispatchProfile：插件**搬过家** ⇒ 旧 profile 能自愈（不再卡死派活）', () => {
  withFakePnpm((work) => {
    const pluginDir = makePlugin(
      path.join(work, 'scripts', 'agent', 'dsh-plugin'),
      "export const v = 'new-home';\n",
    );
    const config = dispatchConfigIn(work, pluginDir);
    // ⚠️ **旧路径已经没了**（插件搬过家）⇒ 只留 profile 里的痕迹。
    const oldSpec = `file:${path.join(work, 'backend', 'ai', 'dsh-plugin').replace(/\\/g, '/')}`;
    const profileDir = makeStaleProfile(config, oldSpec);

    // ⚠️ **旧实现在这儿抛 ENOENT**（⇒ 派活直接失败 ⇒ 「失败（需要 pnpm）」）。
    ensureDispatchProfile(config);

    // ✅ 装上的是**新路径**的插件。
    assert.ok(fs.readFileSync(copiedFile(config), 'utf8').includes('new-home'));
    const manifest = JSON.parse(
      fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8'),
    );
    assert.strictEqual(
      manifest.dependencies['@ai-admin/dsh-plugin'],
      `file:${pluginDir.replace(/\\/g, '/')}`,
    );
    // ✅ **旧痕迹没了**（lockfile 不再记着那个旧目录 ⇒ pnpm 不会再 scandir 它）。
    assert.ok(!JSON.stringify(manifest).includes('backend/ai/dsh-plugin'));
    const lockPath = path.join(profileDir, 'pnpm-lock.yaml');
    if (fs.existsSync(lockPath)) {
      assert.ok(!fs.readFileSync(lockPath, 'utf8').includes('backend/ai/dsh-plugin'));
    }
    // ⚠️ **虚拟仓库里的「当前 lockfile」**（**真正报 ENOENT 的那个文件**）也清了。
    assert.ok(!fs.existsSync(path.join(profileDir, 'node_modules', '.pnpm', 'lock.yaml')));
    // ⚠️ **虚拟仓库里旧插件的那份拷贝**也清了（目录名里编码着旧路径）。
    const storeDir = path.join(profileDir, 'node_modules', '.pnpm');
    const stale = fs
      .readdirSync(storeDir, { withFileTypes: true })
      .filter((entry) => entry.name.startsWith('@ai-admin+dsh-plugin@'));
    assert.deepStrictEqual(stale, []);
  });
});

test('ensureDispatchProfile：只剩**虚拟仓库的 lockfile** 是旧的 ⇒ 照样自愈', () => {
  withFakePnpm((work) => {
    const pluginDir = makePlugin(path.join(work, 'plugin'), "export const v = 'v1';\n");
    const config = dispatchConfigIn(work, pluginDir);
    const profileDir = path.join(config.dshHome, 'profiles', 'dispatch');
    const wanted = `file:${pluginDir.replace(/\\/g, '/')}`;
    // ⚠️ **清单已经是新路径**（⇒ 靠清单判「搬过家」会漏）⇒ 只有虚拟仓库的 lockfile 是旧的。
    const oldSpec = `file:${path.join(work, 'backend', 'ai', 'dsh-plugin').replace(/\\/g, '/')}`;
    makeStaleProfile(config, wanted);
    fs.writeFileSync(
      path.join(profileDir, 'node_modules', '.pnpm', 'lock.yaml'),
      `lockfileVersion: '9.0'\n  specifier: ${oldSpec}\n`,
      'utf8',
    );

    ensureDispatchProfile(config);

    // ✅ 不再卡死（虚拟仓库的旧 lockfile 被清了 ⇒ pnpm 不会再去扫那个旧目录）。
    assert.ok(!fs.existsSync(path.join(profileDir, 'node_modules', '.pnpm', 'lock.yaml')));
    assert.ok(fs.readFileSync(copiedFile(config), 'utf8').includes('v1'));
  });
});

test('ensureDispatchProfile：pnpm **不可用** ⇒ 报错说清「要装 pnpm」（别再误导）', () => {
  withNoPnpm((work) => {
    const pluginDir = makePlugin(path.join(work, 'plugin'), "export const v = 'v1';\n");
    const config = dispatchConfigIn(work, pluginDir);

    assert.throws(
      () => ensureDispatchProfile(config),
      (error) => {
        assert.match(error.message, /pnpm 不可用/);
        assert.match(error.message, /pnpm\.io/);
        // ⚠️ **不许**再出现那句误导人的「失败（需要 pnpm）」（issue #255 的老毛病）。
        assert.doesNotMatch(error.message, /失败（需要 pnpm）/);
        return true;
      },
    );
  });
});

test('ensureDispatchProfile：pnpm **跑了但失败** ⇒ 报错带 stderr 首行 + 期望 spec + 旧 spec', () => {
  withFakePnpm((work) => {
    const pluginDir = makePlugin(path.join(work, 'plugin'), "export const v = 'v1';\n");
    const config = dispatchConfigIn(work, pluginDir);
    // ⚠️ **旧 profile 的依赖指向另一个目录**（插件搬过家 ⇒ 要清旧痕迹 ⇒ 报错里要带旧 spec）。
    const oldSpec = `file:${path.join(work, 'old-plugin').replace(/\\/g, '/')}`;
    makePlugin(path.join(work, 'old-plugin'), "export const v = 'old';\n");
    makeStaleProfile(config, oldSpec);
    process.env.FAKE_PNPM_FAIL = 'ERR_PNPM_SIMULATED 模拟失败';

    assert.throws(
      () => ensureDispatchProfile(config),
      (error) => {
        // ⚠️ **stderr 首行**（真因）
        assert.match(error.message, /ERR_PNPM_SIMULATED 模拟失败/);
        // ⚠️ **期望的 spec** + **profile 里已装的旧 spec**（都要在报错里）
        assert.ok(error.message.includes(`file:${pluginDir.replace(/\\/g, '/')}`));
        assert.ok(error.message.includes(oldSpec));
        // ⚠️ **要指出「路径搬家」**（不然还是不知道该干嘛）
        assert.match(error.message, /搬过家/);
        // ⚠️ **不许**再包成那句误导人的「失败（需要 pnpm）」
        assert.doesNotMatch(error.message, /失败（需要 pnpm）/);
        return true;
      },
    );
  });
});

test('ensureDispatchProfile：lockfile 里的 `file:` 路径**带 peer 依赖后缀** ⇒ 不算「旧痕迹」', () => {
  // ⚠️ **真 pnpm 写出来的 lockfile 就是这样**（实测 2026-12-04 · 真 pnpm 11.22 · issue #261）：
  //    `version: file:D:/…/dsh-plugin(@deepseek-ai/dsh-http-proxy@0.2.2-rc.5)(…)`
  //    ⇒ 括号里是**版本修饰**，不是路径的一部分
  //    ⇒ 不去掉它 ⇒ 路径「不存在」⇒ **误判成旧痕迹** ⇒ 每次都清 lockfile + 重装
  //    ⇒ ⇒ 「内容没变就不重装」（issue #158）**对真 pnpm 永远是假的**。
  withFakePnpm((work) => {
    const pluginDir = makePlugin(path.join(work, 'plugin'), "export const v = 'v1';\n");
    const config = dispatchConfigIn(work, pluginDir);

    ensureDispatchProfile(config);
    // ⚠️ **照真 pnpm 的样子**写一份 lockfile（带 peer 依赖后缀 ⇒ 路径其实**存在**）。
    const lockText =
      `lockfileVersion: '9.0'\n` +
      `importers:\n` +
      `  .:\n` +
      `    dependencies:\n` +
      `      '@ai-admin/dsh-plugin':\n` +
      `        specifier: file:${pluginDir.replace(/\\/g, '/')}\n` +
      `        version: file:${pluginDir.replace(/\\/g, '/')}(@deepseek-ai/dsh-http-proxy@0.2.2-rc.5)(@deepseek-ai/dsh-llm@0.2.2-rc.5)\n`;
    fs.writeFileSync(
      path.join(config.dshHome, 'profiles', 'dispatch', 'pnpm-lock.yaml'),
      lockText,
      'utf8',
    );

    ensureDispatchProfile(config);

    // ✅ **没有重装**（pnpm 只被叫了一次 ⇒ 第二轮直接跳过）。
    assert.strictEqual(pnpmCalls(work).length, 1);
  });
});

test('pluginFingerprint：固定 fixture ⇒ 固定的值（**与服务侧算出同一个**）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-fingerprint-'));
  try {
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"@ai-admin/dsh-plugin"}');
    fs.writeFileSync(path.join(dir, 'src', 'index.js'), 'export const v = 1;\n');
    assert.strictEqual(
      pluginFingerprint(dir),
      '9eb235d32ae23284a9c39f672e2a298c616e8e4ba9409ae4a90a4fc11c0cc9ff',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('pluginFingerprint：插件目录不在 ⇒ **说清怎么办**（别让 ENOENT 飘出去）', () => {
  assert.throws(
    () => pluginFingerprint(path.join(os.tmpdir(), 'nope-not-here')),
    /找不到我们的插件目录/,
  );
});
