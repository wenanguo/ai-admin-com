#!/usr/bin/env node
/**
 * 端到端验收 —— **真 pnpm** 把派活插件装进 dsh profile（issue #261）。
 *
 * ## 为什么要有它（背景）
 *
 * issue #255 给 `ensureDispatchProfile()` 加了「插件路径搬家 ⇒ 自愈」，
 * 但**它的回归测试全靠单测里的假 pnpm**（`scripts/agent/dsh-dispatch.test.cjs` 里的 `FAKE_PNPM`）。
 *
 * ⇒ ⇒ **假 pnpm 毕竟不是 pnpm**：
 * - 真 pnpm 解析 lockfile / 拷贝 `file:` 依赖 / 处理 rc 包的供应链策略（`minimumReleaseAge`）
 *   ⇒ 这些行为**只有真 pnpm 才有**；
 * - 假 pnpm 是**我们自己写的模仿** ⇒ 它模仿的行为**对不对**没人知道；
 * - ⇒ ⇒ 一旦 pnpm 升级 / 真 pnpm 行为变了 ⇒ 单测**照样全绿** ⇒ ⇒ **派活照样卡死**。
 *
 * ⇒ ⇒ PM 已用真 pnpm 手工验过一次（2026-12-03），**但那是一次性的手工验证，没入库**
 * ⇒ ⇒ 下次没人记得跑 ⇒ ⇒ 变成「靠记忆的验收」。
 *
 * ⇒ 这条脚本把那一次手工验证变成**入库的、可重复的**验收。
 *
 * ## 三个场景（每个都有明确断言）
 *
 * | 场景 | 怎么造 | 断言 |
 * | ---- | ------ | ---- |
 * | ① 首次安装 | 空的 profile 目录 | 插件拷贝在位（内容指纹与真插件一致）**且** 它的**每一个**依赖都装上了（不是只挑几个） |
 * | ② 路径搬家自愈 | **真 pnpm** 先把插件装在旧路径 ⇒ 插件「搬走」（旧目录删掉）⇒ profile 里留下指向**已不存在目录**的 `file:` 依赖 | **负控制**：真 pnpm 在这个现场里真的 ENOENT ⇒ **自愈**：spec 换成新路径 · 拷贝在位 · **lockfile 被重建**（不是原样留着旧的） |
 * | ③ 幂等 | 紧接着再调一次 `ensureDispatchProfile()` | **不重装**：状态文件（`.ai-admin-plugin.json`）的 fingerprint / installedAt **没变** · 插件目录内容 **没变** |
 *
 * ## ⚠️ 为什么它**不是**必过检查
 *
 * 插件的依赖是 **rc 包**（`0.2.2-rc.5`）⇒ 真 pnpm 要**联网**装它们 ⇒ **网络波动 = flaky**；
 * rc 包还可能从 registry 消失 ⇒ 某天突然红 ⇒ 而那跟代码对错无关。
 *
 * ⇒ ⇒ 它只挂在 **main 的兜底 workflow** 上（`.github/workflows/dsh-profile-real-pnpm.yml`
 *    ⇒ 由 `ci.yml` 里那个「只在 push→main 时 dispatch」的 job 触发）
 * ⇒ ⇒ **PR 路径零影响**（必过检查不受影响）。
 *
 * ## 用法
 *
 * ```bash
 * node scripts/e2e/dsh-profile-real-pnpm.cjs     # 或：npm run e2e:dsh-profile
 * ```
 *
 * 退出码：0 = 三个场景全过；1 = 有断言没过（**或**这台机器上没装 pnpm ⇒ 给出可读提示，不吐 stack trace）。
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const {
  DSH_PLUGIN_PACKAGE,
  PLUGIN_STATE_FILE,
  dispatchConfig,
  ensureDispatchProfile,
  pluginFingerprint,
} = require('../agent/lib/dsh-dispatch.cjs');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const REPO_ROOT = path.resolve(__dirname, '..', '..');
/** 我们自己的插件（**真的那一份** ⇒ 连它的 17 个依赖一起装）。 */
const PLUGIN_DIR = path.join(REPO_ROOT, 'scripts', 'agent', 'dsh-plugin');
/** 插件「以前」在的地方（AI 产品线删除时搬家 ⇒ 这条路径已经不存在了）。 */
const OLD_PLUGIN_REL = path.join('backend', 'ai', 'dsh-plugin');

/* ───────────────────────── 断言小工具 ───────────────────────── */

/** 没过的断言。 */
const failures = [];
/** 过了几条。 */
let passed = 0;

/**
 * 断言一条（⇒ 打印 ✓ / ✗ ⇒ 记进 `failures`）。
 *
 * @param {string} label 断言的说法。
 * @param {boolean} ok 成立吗。
 * @param {string} [detail] 不成立时的细节。
 * @returns {boolean} 成立吗。
 */
function check(label, ok, detail) {
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${label}`);
    return true;
  }
  failures.push(detail ? `${label} —— ${detail}` : label);
  console.log(`  ✗ ${label}${detail ? ` —— ${detail}` : ''}`);
  return false;
}

/** 一段标题。 */
function section(title) {
  console.log(`\n▶ ${title}`);
}

/**
 * 读 JSON（读不了 ⇒ `undefined`）。
 *
 * @param {string} file 绝对路径。
 * @returns {object|undefined} 解析结果。
 */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * 首个非空行（⇒ 报错时只给最有信息量的一行）。
 *
 * @param {string|undefined} text 文本。
 * @returns {string} 首行（没有 ⇒ 空串）。
 */
function firstLine(text) {
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (line.trim().length > 0) {
      return line.trim();
    }
  }
  return '';
}

/* ───────────────────────── pnpm ───────────────────────── */

/**
 * **pnpm 在不在**（⇒ 没装时给可读提示，不吐 stack trace）。
 *
 * @returns {{ok: boolean, version?: string, reason?: string}} 探测结果。
 */
function probePnpm() {
  const probe = spawnSync('pnpm --version', { encoding: 'utf8', shell: true });
  if (probe.error) {
    return {
      ok: false,
      reason: `${probe.error.code ?? probe.error.name}：${probe.error.message}`,
    };
  }
  if (probe.status !== 0) {
    return {
      ok: false,
      reason: firstLine(probe.stderr) || firstLine(probe.stdout) || '（pnpm 没有输出）',
    };
  }
  return { ok: true, version: firstLine(probe.stdout) || '（版本号读不到）' };
}

/**
 * 跑一条 `pnpm add`（**真 pnpm**；Windows 上 `.cmd` 只能经 shell 起 ⇒ 同派活器的做法）。
 *
 * @param {string} cwd 工作目录。
 * @param {string} spec 要装的 spec（`@ai-admin/dsh-plugin@file:<路径>`）。
 * @returns {{status: number|null, output: string}} 结果。
 */
function pnpmAdd(cwd, spec) {
  const added = spawnSync(`pnpm add "${spec}"`, {
    cwd,
    encoding: 'utf8',
    shell: true,
  });
  return {
    status: added.status,
    output: `${String(added.stdout ?? '')}\n${String(added.stderr ?? '')}`.trim(),
  };
}

/* ───────────────────────── profile 的位置 ───────────────────────── */

/**
 * profile 目录。
 *
 * @param {object} config 派活配置。
 * @returns {string} 绝对路径。
 */
function profileDirOf(config) {
  return path.join(config.dshHome, 'profiles', config.profile);
}

/**
 * profile 里那份插件拷贝。
 *
 * @param {object} config 派活配置。
 * @returns {string} 绝对路径。
 */
function installedPluginDir(config) {
  return path.join(profileDirOf(config), 'node_modules', ...DSH_PLUGIN_PACKAGE.split('/'));
}

/**
 * 造一份派活配置（**指向临时目录** ⇒ 不碰真的 `.scratch`）。
 *
 * @param {string} work 临时目录。
 * @param {string} [pluginPath] 插件目录（缺省 = 仓里真的那一份）。
 * @returns {object} 派活配置。
 */
function configIn(work, pluginPath = PLUGIN_DIR) {
  const config = dispatchConfig(REPO_ROOT, {
    DISPATCH_DSH_HOME: path.join(work, 'dsh-home'),
    DISPATCH_DSH_PROFILE: 'dispatch',
  });
  config.pluginPath = pluginPath;
  return config;
}

/**
 * 从某个目录出发，按 **Node 的解析规则**向上找 `node_modules/<包名>`。
 *
 * ⚠️ **为什么要 realpath**：pnpm 把 `file:` 依赖装进虚拟仓库（`node_modules/.pnpm/…`）
 *    ⇒ profile 里那份是**链接** ⇒ 依赖在**链接目标的旁边** ⇒ 不解析链接就找不到。
 *
 * @param {string} fromDir 起点目录。
 * @param {string} depName 包名（可带作用域）。
 * @returns {string} 找到的绝对路径（没找到 ⇒ 空串）。
 */
function resolveDep(fromDir, depName) {
  let dir = fromDir;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', ...depName.split('/'));
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return '';
    }
    dir = parent;
  }
}

/**
 * 目录内容的快照（**相对路径 + 内容哈希** ⇒ 用来判「有没有被重装」）。
 *
 * ⚠️ **不算 `node_modules`**（那是 pnpm 自己管的 ⇒ 链接会变，内容不会）。
 *
 * @param {string} dir 目录。
 * @returns {string} 快照文本。
 */
function snapshotDir(dir) {
  const out = [];
  const walk = (current, prefix) => {
    const entries = fs
      .readdirSync(current, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.name === 'node_modules') {
        continue;
      }
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(absolute, relative);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const hash = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
      out.push(`${relative}:${hash}`);
    }
  };
  if (fs.existsSync(dir)) {
    walk(dir, '');
  }
  return out.join('\n');
}

/**
 * 插件状态文件（`.ai-admin-plugin.json`）。
 *
 * @param {object} config 派活配置。
 * @returns {object|undefined} 状态。
 */
function pluginState(config) {
  return readJson(path.join(profileDirOf(config), PLUGIN_STATE_FILE));
}

/* ───────────────────────── 场景 ① 首次安装 ───────────────────────── */

/**
 * 场景 ①：**首次安装**（空的 profile 目录 ⇒ 真 pnpm 把插件装上）。
 */
function scenarioFirstInstall() {
  section('场景 ① 首次安装（空的 profile 目录）');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-profile-install-'));
  try {
    const config = configIn(work);
    ensureDispatchProfile(config);

    const copied = installedPluginDir(config);
    if (!check('① 插件拷贝在位（node_modules/@ai-admin/dsh-plugin）', fs.existsSync(copied), `没找到：${copied}`)) {
      return;
    }
    check(
      '① 拷的是**真插件**（内容指纹与仓里那份一致）',
      pluginFingerprint(copied) === pluginFingerprint(PLUGIN_DIR),
      '拷贝的内容与仓里的插件对不上',
    );

    // ⚠️ **依赖要真的装上**（不是只断言目录在）⇒ 从插件清单里读出来**逐个**断言。
    const declared = Object.keys(readJson(path.join(PLUGIN_DIR, 'package.json'))?.dependencies ?? {});
    const real = fs.realpathSync(copied);
    const missing = declared.filter((name) => resolveDep(real, name) === '');
    check(
      `① 插件的 **${declared.length} 个依赖真的装上了**（逐个断言，不是只断言目录在）`,
      declared.length > 0 && missing.length === 0,
      missing.length > 0 ? `没装上：${missing.join('、')}` : '插件清单里一个依赖都没有（⇒ 这条断言是假的）',
    );
    // ⚠️ issue 点名的四个关键依赖（**再单独钉一遍** ⇒ 清单被改也能看见）。
    for (const key of [
      '@deepseek-ai/dsh-agent',
      '@deepseek-ai/dsh-session',
      '@deepseek-ai/dsh-tools',
      '@deepseek-ai/cordis-plugin-loader',
    ]) {
      check(`① 关键依赖在位：${key}`, resolveDep(real, key) !== '', '没找到');
    }

    const state = pluginState(config);
    check(
      '① 状态文件写了（fingerprint + spec）',
      state?.fingerprint === pluginFingerprint(PLUGIN_DIR) &&
        state?.spec === `file:${PLUGIN_DIR.replace(/\\/g, '/')}`,
      `状态文件：${JSON.stringify(state)}`,
    );
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/* ───────────────────────── 场景 ② 路径搬家自愈 ───────────────────────── */

/**
 * 造出 #255 的现场：**真 pnpm** 把插件装在旧路径 ⇒ 插件「搬走」（旧目录删掉）
 * ⇒ profile 里留下**指向已不存在目录**的 `file:` 依赖（清单 + 两处 lockfile）。
 *
 * ⚠️ **为什么用真 pnpm 造现场**（而不是手写一个 lockfile）：
 *    手写的 lockfile 与 pnpm 自己写出来的**格式不一样** ⇒ pnpm 可能直接忽略它
 *    ⇒ 那样就**复现不出** #255 的现场 ⇒ 这个场景会变成假的。
 *
 * @param {object} config 派活配置（插件路径 = 旧路径）。
 * @param {string} oldDir 旧插件目录（**先存在、装完就删**）。
 */
function makeMovedAwayScene(config, oldDir) {
  // ① 插件「以前」在这儿 ⇒ 先把它复制过去（**真插件** ⇒ 连依赖一起）。
  fs.mkdirSync(path.dirname(oldDir), { recursive: true });
  fs.cpSync(PLUGIN_DIR, oldDir, { recursive: true });
  // ② 用**真 pnpm** 把它装进 profile（⇒ 清单 / lockfile / 虚拟仓库都是 pnpm 自己写的）。
  ensureDispatchProfile(config);
  // ③ 插件搬走了 ⇒ 旧目录没了 ⇒ profile 里的 `file:` 依赖指着**已不存在**的目录。
  fs.rmSync(oldDir, { recursive: true, force: true });
}

/**
 * 场景 ②：**路径搬家自愈**（残留的旧 profile ⇒ 真 pnpm 下自愈）。
 *
 * @returns {{config: object, work: string}|undefined} 场景 ③ 要用的配置与临时目录
 *   （失败 ⇒ `undefined`）。
 */
function scenarioSelfHeal() {
  section('场景 ② 路径搬家自愈（插件搬过家 ⇒ 旧 profile 残留 ⇒ 真 pnpm 下自愈）');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-profile-heal-'));
  try {
    return runSelfHeal(work);
  } catch (error) {
    // ⚠️ **崩了也要把临时目录清掉**（⇒ 不在临时目录里留垃圾）。
    fs.rmSync(work, { recursive: true, force: true });
    throw error;
  }
}

/**
 * 场景 ② 的正文（**独立成函数** ⇒ 崩了能清临时目录）。
 *
 * @param {string} work 临时目录。
 * @returns {{config: object, work: string}} 场景 ③ 要用的配置与临时目录。
 */
function runSelfHeal(work) {
  const oldDir = path.join(work, OLD_PLUGIN_REL);
  const oldSpec = `file:${oldDir.replace(/\\/g, '/')}`;
  const newSpec = `file:${PLUGIN_DIR.replace(/\\/g, '/')}`;

  // ── 造现场：插件在旧路径时被装进 profile ⇒ 然后搬走 ──
  const staleConfig = configIn(work, oldDir);
  makeMovedAwayScene(staleConfig, oldDir);

  const profileDir = profileDirOf(staleConfig);
  const staleManifest = readJson(path.join(profileDir, 'package.json'));
  check(
    '② 现场：清单里的依赖指着**旧路径**',
    staleManifest?.dependencies?.[DSH_PLUGIN_PACKAGE] === oldSpec,
    `实际：${staleManifest?.dependencies?.[DSH_PLUGIN_PACKAGE]}`,
  );
  check('② 现场：旧目录**已经不存在**了（插件搬走了）', !fs.existsSync(oldDir), '旧目录还在');
  const staleLock = fs.existsSync(path.join(profileDir, 'pnpm-lock.yaml'))
    ? fs.readFileSync(path.join(profileDir, 'pnpm-lock.yaml'), 'utf8')
    : '';
  check(
    '② 现场：lockfile 里的 `file:` 依赖**指向已不存在的目录**',
    staleLock.includes('backend/ai/dsh-plugin') && !fs.existsSync(oldDir),
    'lockfile 里没找到旧路径',
  );
  check(
    '② 现场：虚拟仓库里的「当前 lockfile」也在（**真正报 ENOENT 的就是它**）',
    fs.existsSync(path.join(profileDir, 'node_modules', '.pnpm', 'lock.yaml')),
    '没有 node_modules/.pnpm/lock.yaml',
  );

  // ── **负控制**：真 pnpm 在这个旧现场里**真的跑不起来**（⇒ 复现 #255）──
  const negative = pnpmAdd(profileDir, `${DSH_PLUGIN_PACKAGE}@${newSpec}`);
  check(
    '② **负控制**：真 pnpm 在旧现场里失败（ENOENT ⇒ #255 的现场是真的）',
    negative.status !== 0,
    'pnpm 居然成功了 ⇒ 这个场景没复现出 #255 的现场',
  );
  check(
    '② **负控制**：失败原因指向那个**已不存在**的旧目录',
    negative.output.includes('dsh-plugin') &&
      /ENOENT|does not exist|NOT_FOUND|not found/i.test(negative.output),
    `pnpm 的输出：${firstLine(negative.output)}`,
  );

  // ── 自愈：插件现在在**新路径**（仓里真的那一份）──
  const config = configIn(work);
  ensureDispatchProfile(config);

  const manifest = readJson(path.join(profileDir, 'package.json'));
  check(
    '② 自愈：spec 换成**新路径**',
    manifest?.dependencies?.[DSH_PLUGIN_PACKAGE] === newSpec,
    `实际：${manifest?.dependencies?.[DSH_PLUGIN_PACKAGE]}`,
  );
  const copied = installedPluginDir(config);
  check('② 自愈：插件拷贝在位', fs.existsSync(copied), `没找到：${copied}`);
  if (fs.existsSync(copied)) {
    check(
      '② 自愈：拷的是**新路径**那份真插件',
      pluginFingerprint(copied) === pluginFingerprint(PLUGIN_DIR),
      '拷贝的内容与仓里的插件对不上',
    );
  }
  const lockPath = path.join(profileDir, 'pnpm-lock.yaml');
  check('② 自愈：lockfile **被重建**了（还在）', fs.existsSync(lockPath), 'lockfile 不见了');
  if (fs.existsSync(lockPath)) {
    const lock = fs.readFileSync(lockPath, 'utf8');
    check(
      '② 自愈：lockfile **不再**记着那个旧目录（不是原样留着旧的）',
      !lock.includes('backend/ai/dsh-plugin'),
      'lockfile 里还记着旧路径',
    );
    check(
      '② 自愈：lockfile 记的是**新路径**',
      lock.includes('scripts/agent/dsh-plugin'),
      'lockfile 里没找到新路径',
    );
  }
  const currentLock = path.join(profileDir, 'node_modules', '.pnpm', 'lock.yaml');
  check(
    '② 自愈：虚拟仓库里的「当前 lockfile」也不再记着旧目录',
    !fs.existsSync(currentLock) ||
      !fs.readFileSync(currentLock, 'utf8').includes('backend/ai/dsh-plugin'),
    '当前 lockfile 里还记着旧路径',
  );
  return { config, work };
}

/* ───────────────────────── 场景 ③ 幂等 ───────────────────────── */

/**
 * 场景 ③：**幂等**（紧接着再调一次 ⇒ 不重装）。
 *
 * @param {object} config 派活配置（场景 ② 自愈后的那个 profile）。
 */
function scenarioIdempotent(config) {
  section('场景 ③ 幂等（紧接着再调一次 ensureDispatchProfile ⇒ 不重装）');
  const copied = installedPluginDir(config);
  const before = pluginState(config);
  const beforeSnapshot = snapshotDir(copied);
  const beforeMtime = fs.existsSync(copied) ? fs.statSync(copied).mtimeMs : 0;

  ensureDispatchProfile(config);

  const after = pluginState(config);
  const afterSnapshot = snapshotDir(copied);
  const afterMtime = fs.existsSync(copied) ? fs.statSync(copied).mtimeMs : 0;

  check('③ 状态文件的 fingerprint **没变**', before?.fingerprint === after?.fingerprint, `${before?.fingerprint} → ${after?.fingerprint}`);
  check(
    '③ 状态文件的 installedAt **没变**（⇒ 证明**没有重装**）',
    before?.installedAt === after?.installedAt,
    `${before?.installedAt} → ${after?.installedAt}`,
  );
  check('③ 插件目录内容 **没变**', beforeSnapshot === afterSnapshot, '插件目录的内容变了 ⇒ 被重装了');
  check('③ 插件目录的修改时间 **没变**（⇒ 没有被重新拷贝）', beforeMtime === afterMtime, `${beforeMtime} → ${afterMtime}`);
}

/* ───────────────────────── 主流程 ───────────────────────── */

/**
 * 跑三个场景。
 */
function main() {
  // ⚠️ **先探 pnpm** ⇒ 没装时给**可读提示**，不吐 stack trace（issue #261 的硬要求）。
  const pnpm = probePnpm();
  if (!pnpm.ok) {
    console.error('❌ 这台机器上没有 pnpm ⇒ 这条验收跑不了。');
    console.error('   请先装 pnpm：https://pnpm.io/installation');
    console.error(`   （探测结果：${pnpm.reason}）`);
    process.exit(1);
  }
  console.log(`pnpm 版本：${pnpm.version}`);
  console.log(`插件：${path.relative(REPO_ROOT, PLUGIN_DIR)}`);

  scenarioFirstInstall();
  const healed = scenarioSelfHeal();
  if (healed) {
    try {
      scenarioIdempotent(healed.config);
    } finally {
      // ⚠️ 临时目录用完就删（⇒ **不污染真 profile**，脚本可重复跑）。
      fs.rmSync(healed.work, { recursive: true, force: true });
    }
  } else {
    check('③ 幂等（上一场景没过 ⇒ 没法验）', false, '场景 ② 没跑成');
  }

  console.log('');
  if (failures.length > 0) {
    console.error(`❌ 真 pnpm 验收没过：${failures.length} 项（通过 ${passed} 项）`);
    for (const failure of failures) {
      console.error(`   · ${failure}`);
    }
    process.exit(1);
  }
  console.log(`✅ 真 pnpm 验收全过（${passed} 项）：首次安装 · 路径搬家自愈 · 幂等`);
}

try {
  main();
} catch (error) {
  // ⚠️ **不许吐 stack trace**（issue #261）⇒ 只给人能读的说明。
  console.error(`❌ 真 pnpm 验收崩了：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
