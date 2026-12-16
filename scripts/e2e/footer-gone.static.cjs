/**
 * 底部模板页脚**彻底消失**（issue #331）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 人 2026-12-11 的原话：「现在界面里面有底部有大量空白，显示 AiAdmin © 2026
 * ver [6.0.3] [1ec8ba0] Umi [4.7.43] Utoo [1.6.10] [GitHub] 这些我不想要」。
 *
 * 那块字是 **ant-design-pro 模板遗留**（`frontend/src/components/Footer/`）：
 * 版本号来自根 `package.json`、commit 来自 `process.env.COMMIT_HASH`、
 * `getRepoUrl()` 指回 **ant 官方仓**（不是我们的仓）⇒ 对我们没有信息价值。
 *
 * ⚠️ **「删了渲染」还不够**：组件文件留着 = 死代码；哪天有人 `import` 它，
 *    那块字就又回来了 ⇒ 用脚本把「组件没了 + 谁都不引用它」一起钉死。
 *
 * 钉住五件事：
 *
 * 1. `frontend/src/components/Footer/` **整个目录都没了**（不留死代码）；
 * 2. `frontend/src` 下**任何**文件都不再引用 `Footer`
 *    （含 `app.tsx`、登录页、`components/index.ts`、测试里的 mock）；
 * 3. `app.tsx` 不再渲染 `<Footer />`（**所有页面**的那一处）；
 * 4. 登录页不再渲染 `<Footer />`（**第二个入口** —— 忘了删就白删一半）；
 * 5. `components/index.ts` 不再导出 `Footer`（公共出口也收干净）。
 *
 * ⚠️ **断言前先去掉注释**（`stripComments`）：源码里到处是解释性注释
 *    （比如「页脚已移除（原来的 `<Footer />`）」）⇒ 直接 `includes`
 *    会把注释里的字当成代码 ⇒ 只看**真正会被执行**的东西。
 *
 * 用法：
 *   node scripts/e2e/footer-gone.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 前端源码目录。 */
const SRC = path.join(ROOT, 'frontend', 'src');

/** 被删掉的组件目录。 */
const FOOTER_DIR = path.join(SRC, 'components', 'Footer');

/** 三个关键文件（相对仓根）。 */
const FILES = {
  app: 'frontend/src/app.tsx',
  login: 'frontend/src/pages/user/login/index.tsx',
  barrel: 'frontend/src/components/index.ts',
};

const failures = [];
let passed = 0;

/** 断言：条件为真。 */
function check(label, ok, detail) {
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${label}`);
    return;
  }
  failures.push(detail ? `${label} —— ${detail}` : label);
  console.log(`  ✗ ${label}${detail ? ` —— ${detail}` : ''}`);
}

/** 读文件（不存在 ⇒ 抛错，由顶层统一报错退出）。 */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/**
 * 去掉注释（块注释 + 行注释）。
 *
 * ⚠️ **为什么要去掉注释再断言**：源码里到处是解释性注释
 *    ⇒ 直接 `includes` 会把注释里的字当成代码 ⇒ 只看真正被渲染出来的东西。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/**
 * 递归列出目录下的源码文件。
 *
 * @param {string} dir 目录。
 * @returns {string[]} 绝对路径数组。
 */
function listSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * 源码里有没有**用到** `Footer` 这个标识符。
 *
 * ⚠️ 用 `\bFooter\b` 而不是 `includes('Footer')`：
 *    `FooterToolbar`（pro-components 的表格工具栏）**不是**页脚
 *    ⇒ 子串匹配会把它当成页脚 ⇒ 白冤枉一堆文件。
 */
function mentionsFooter(source) {
  return /\bFooter\b/.test(stripComments(source));
}

// ───────────────────── ① 组件目录已删除 ─────────────────────
console.log('① 组件目录：frontend/src/components/Footer/ 整个没了（不留死代码）');
check(
  'components/Footer/ 目录不存在',
  !fs.existsSync(FOOTER_DIR),
  '目录还在 ⇒ 死代码还在 ⇒ 哪天有人 import 它页脚就回来了',
);
check(
  'components/Footer/index.tsx 不存在',
  !fs.existsSync(path.join(FOOTER_DIR, 'index.tsx')),
  '文件还在 ⇒ 死代码还在',
);

// ───────────────────── ② 谁都不引用它 ─────────────────────
console.log('② frontend/src 下没有任何文件引用 Footer');
{
  const offenders = [];
  for (const file of listSourceFiles(SRC)) {
    const source = fs.readFileSync(file, 'utf8');
    if (mentionsFooter(source)) {
      offenders.push(path.relative(ROOT, file).replace(/\\/g, '/'));
    }
  }
  check(
    'frontend/src 下再无 Footer 引用（含 app.tsx / 登录页 / barrel / 测试 mock）',
    offenders.length === 0,
    offenders.length > 0 ? `还有这些文件在用：${offenders.join('、')}` : undefined,
  );
}

// ───────────────────── ③ app.tsx（所有页面那一处） ─────────────────────
console.log('③ app.tsx：不再渲染 <Footer />（所有页面那一处）');
{
  const app = stripComments(read(FILES.app));
  check(
    'app.tsx：不再有 <Footer 的渲染',
    !/<Footer[\s/>]/.test(app),
    'app.tsx 里还在渲染页脚 ⇒ 所有页面底部那块字还在',
  );
  check(
    'app.tsx：不再 import Footer',
    !/import[^;]*\bFooter\b/.test(app),
    'app.tsx 里还 import 着 Footer ⇒ 死 import',
  );
}

// ───────────────────── ④ 登录页（第二个入口） ─────────────────────
console.log('④ 登录页：不再渲染 <Footer />（第二个入口 —— 忘了删就白删一半）');
{
  const login = stripComments(read(FILES.login));
  check(
    '登录页：不再有 <Footer 的渲染',
    !/<Footer[\s/>]/.test(login),
    '登录页里还在渲染页脚 ⇒ 登录页底部那块字还在',
  );
  check(
    '登录页：不再 import Footer',
    !/import[^;]*\bFooter\b/.test(login),
    '登录页里还 import 着 Footer ⇒ 死 import',
  );
}

// ───────────────────── ⑤ 公共出口 ─────────────────────
console.log('⑤ components/index.ts：不再导出 Footer');
{
  const barrel = stripComments(read(FILES.barrel));
  check(
    'components/index.ts：不再 import Footer',
    !/import[^;]*\bFooter\b/.test(barrel),
    'barrel 里还 import 着 Footer ⇒ 组件目录都删了还 import ⇒ 编译直接挂',
  );
  check(
    'components/index.ts：不再 export Footer',
    !/export[^;]*\bFooter\b/.test(barrel),
    'barrel 里还导出 Footer ⇒ 公共出口没收干净',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 底部模板页脚已消失的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 底部模板页脚已消失的验收断言全部通过（${passed} 项）`);
