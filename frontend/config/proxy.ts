/**
 * @name 代理配置
 * @description 本地开发时把 /api/ 转发到后端。
 *
 * 后端 FastAPI 以 root_path='/api/v1' 暴露服务,nginx 与此代理都不做 rewrite,
 * 因此这里不需要 pathRewrite —— 前端 baseURL 已经是 /api/v1。
 *
 * 换成本地后端:设环境变量 PROXY_TARGET=http://127.0.0.1:8001
 *
 * ⚠️ 为什么 target 可以用环境变量覆盖:
 * 线上后端的 TLS 证书过期过一次(2026-11-04 到期),证书校验失败会让**所有**
 * 本地请求 502。证书续签后不需要任何改动。
 * 仓库里的默认值保持 https —— 那是正确的目标,不该因为一次证书故障就降级。
 *
 * ⚠️ 还有一个 `PROXY_INSECURE_TLS` 开关(证书续签前本地用):
 * http-proxy 会**显式**把 `rejectUnauthorized` 设成 true(除非传 `secure`),
 * 于是 `NODE_TLS_REJECT_UNAUTHORIZED=0` 对它**无效** ⇒ 只能靠这个开关。
 *
 * ## 这个开关为什么叫「INSECURE」
 *
 * 它关掉的是 **TLS 证书校验** —— 名字里必须带 "INSECURE",
 * 这样任何看到它的人(哪怕只是扫一眼 `.env.local`)都知道自己正跑在一个
 * **不校验证书**的通道上。默认是**关**的(= 校验证书),
 * 打开时启动日志里会打一条响亮的警告。
 *
 * ⚠️ 只用于本地临时绕过证书过期;证书续签后把 `.env.local` 里那一行删掉即可。
 *
 * ⚠️ **v2.0（issue #238）**：AI 服务已删 ⇒ 原来那几条 AI 服务的代理规则
 *    （服务本体 + 管理面）**一并去掉** ⇒ 这里只剩 AiAdmin 那一条。
 *
 * ⚠️ **v3.0（issue #483 / #484）**：AI 服务**又回来了** —— 但**不是**以前那个
 *    （以前是 `backend/ai/`，现在是**独立包** `ai/` · 只绑回环 · 端口 3100）
 *    ⇒ 这里加回**一条** `/ai-api/` 规则 ⇒ 那是「浏览器 → AI 服务」的**唯一的门**。
 */
/**
 * 读环境变量。
 *
 * ⚠️ **浏览器测试环境里没有 `process`** ⇒ ⇒ 给个空表（⇒ 用默认值）
 *   ⇒ 这样 `config/proxy.ts` 在浏览器里被 import 也不会炸。
 *
 * @returns 环境变量表。
 */
function readEnv(): Record<string, string | undefined> {
  if (typeof process === 'undefined' || !process.env) {
    return {};
  }
  return process.env as Record<string, string | undefined>;
}

const AIADMIN_TARGET = readEnv().PROXY_TARGET || 'https://www.pmdict.cn';

/**
 * 是否**跳过**后端证书校验(默认不跳过 = 校验证书)。
 *
 * ⚠️ 只有显式写成 `true` 才跳过;写别的值(`1`、`yes`、空)都当「不跳过」。
 */
const AIADMIN_INSECURE_TLS = readEnv().PROXY_INSECURE_TLS === 'true';

// 开关打开时必须**自己喊出来** —— 这是一条不安全的通道,不能悄悄生效。
if (AIADMIN_INSECURE_TLS) {
  console.warn(
    [
      '',
      '  ⚠️⚠️⚠️ 已关闭后端的 TLS 证书校验（PROXY_INSECURE_TLS=true）⚠️⚠️⚠️',
      '',
      '  线上后端的 TLS 证书已于 2026-11-04 过期，证书校验失败会让所有本地请求 502。',
      '  这个开关是**本地临时绕行**用的：它让流量不校验证书，等于把通道降级成明文级别的信任。',
      '',
      '  · 只在本地用，不要带到别的环境；',
      '  · 证书续签之后，把 .env.local 里的 PROXY_INSECURE_TLS 这一行删掉即可',
      '    （默认值就是校验证书，不需要改 config/proxy.ts）。',
      '',
    ].join('\n'),
  );
}

/** AiAdmin 的代理规则（三个环境段一样）。 */
const aiadminProxy = {
  '/api/': {
    target: AIADMIN_TARGET,
    changeOrigin: true,
    // 默认 true = 校验证书;只有显式打开 PROXY_INSECURE_TLS 才变成 false。
    secure: !AIADMIN_INSECURE_TLS,
  },
};

// ─────────────────────────────────────────────────────────────────────────
// AI 服务（独立包 `ai/` · issue #483）—— 前端这一道门（issue #484）
// ─────────────────────────────────────────────────────────────────────────

/**
 * AI 服务的**默认端口** —— 与 `ai/src/config.mjs` 的 `DEFAULTS.port` 一致（3100）。
 */
const AI_DEFAULT_PORT = 3100;

/**
 * ⛔ **禁占端口** —— 与 `ai/src/config.mjs` 的 `FORBIDDEN_PORTS` 同一份清单。
 *
 * (8010 = playwright 的 baseURL · 8011 = e2e 备用端口 · 8001 = AiAdmin 后端 · 其余是历史端口)
 *
 * ⚠️ 代理配置里**直接抛错**（不是警告）⇒ 因为「代理指错端口」会让浏览器
 *   把请求打到别的服务上（甚至别的机器）⇒ 宁可**起不来**。
 */
const FORBIDDEN_PROXY_PORTS = [
  8010, 8011, 8001, 3000, 3200, 3400, 3800, 3514,
];

/**
 * 算 AI 服务的代理目标。
 *
 * ## 取值优先级
 *
 * 1. `AI_PROXY_TARGET`（**整个 URL** 可覆盖 · 例：`http://127.0.0.1:3131`）；
 * 2. 否则 `AI_PORT`（**只改端口**）⇒ 目标 = `http://127.0.0.1:<AI_PORT>`；
 * 3. 都没有 ⇒ 默认端口 **3100**。
 *
 * ⚠️ **不许纯写死 3100** ⇒ 换端口时前端**不用改代码** ⇒
 *   （与既有 `AIADMIN_TARGET = process.env.PROXY_TARGET || …` **同构**。）
 *
 * ## 为什么要收成**一个纯函数**（而不是直接读 `process.env`）
 *
 * 这个配置文件会在**浏览器测试环境**里被 import（vitest 的 browser 模式）
 * ⇒ 那里**没有 `process`** ⇒ 直接读 `process.env` 会炸
 * ⇒ ⇒ 端口解析做成**纯函数**（入参是环境变量表）⇒ 单测**直接喂表**即可
 * ⇒ ⇒ 也顺带让「换端口」这件事**可测**。
 *
 * @param env 环境变量表（默认取 `process.env`；浏览器里给空表）。
 * @returns 代理目标（`http://127.0.0.1:<端口>`）。
 */
export function resolveAiProxyTarget(
  env: Record<string, string | undefined> = readEnv(),
): string {
  const rawPort = env.AI_PORT;
  let port = AI_DEFAULT_PORT;

  if (rawPort !== undefined && rawPort !== '') {
    const parsed = Number.parseInt(rawPort, 10);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
      throw new Error(
        `AI_PORT 不合法："${rawPort}"（应当是 1..65535 的整数）`,
      );
    }
    port = parsed;
  }

  if (FORBIDDEN_PROXY_PORTS.includes(port)) {
    throw new Error(
      `端口 ${port} 在禁占名单里（${[...FORBIDDEN_PROXY_PORTS].sort((a, b) => a - b).join(' / ')}）⇒ 换一个端口（AI_PORT）`,
    );
  }

  const target = env.AI_PROXY_TARGET || `http://127.0.0.1:${port}`;

  // `AI_PROXY_TARGET` 整个 URL 覆盖时 ⇒ 它指的端口**也要**过禁占名单。
  const matched = target.match(/:(\d{2,5})(?:\/|$)/);
  if (matched) {
    const targetPort = Number.parseInt(matched[1], 10);
    if (FORBIDDEN_PROXY_PORTS.includes(targetPort)) {
      throw new Error(
        `AI_PROXY_TARGET 指向的端口 ${targetPort} 在禁占名单里（${[...FORBIDDEN_PROXY_PORTS].sort((a, b) => a - b).join(' / ')}）⇒ 换一个端口`,
      );
    }
  }

  return target;
}

/** AI 服务的代理目标（`AI_PROXY_TARGET` / `AI_PORT` 可配）。 */
const AI_PROXY_TARGET = resolveAiProxyTarget();

/**
 * AI 服务的代理规则（三个环境段一样）。
 *
 * ## `/ai-api/` ⇒ `/chat` 的改写
 *
 * AI 服务只认 `POST /chat` 与 `GET /health` ⇒ 浏览器打 `/ai-api/chat`
 * ⇒ 这里 `pathRewrite` 把前缀去掉 ⇒ 后端收到的是 `/chat`。
 *
 * ## ⭐ 浏览器永远不直连后端端口
 *
 * AI 服务**自身不做鉴权**（第一版既定口径）⇒ 唯一的门就是「只绑回环 + 前端代理」
 * ⇒ ⇒ 浏览器侧代码里**一个字都不许出现**后端端口 ⇒ 由
 *   `scripts/e2e/ai-no-direct-backend.static.cjs` 钉成机器可查。
 *
 * ## ⭐ 为什么 `/ai-api/` **必须** pathRewrite，而 `/api/` **不用**
 *
 * ⚠️ **仓里此前没有 pathRewrite 的先例** —— `/api/` 那条**不需要**改写 ⇒
 *   所以后人很容易以为「`pathRewrite` 是多余的 ⇒ 删掉」⇒ ⇒ 这里写清理由：
 *
 * | 规则 | 浏览器打什么 | 后端收到什么 | 要改写吗 |
 * | ---- | ------------ | ------------ | -------- |
 * | `/api/` | `/api/v1/xxx`（**baseURL 自带** `/api/v1`） | `/api/v1/xxx` | **不用** —— 路径本来就是后端要的形状 |
 * | `/ai-api/` | `/ai-api/chat`（**前缀是前端自己的**，用来跟 `/api/` 区分） | `/chat` | **要** —— AI 服务只认 `POST /chat` 与 `GET /health`，**不认** `/ai-api/` |
 *
 * ⇒ ⇒ 删掉这个 `pathRewrite` ⇒ AI 服务会收到 `POST /ai-api/chat`
 * ⇒ ⇒ 而它只认 `/chat` ⇒ ⇒ **404** ⇒ ⇒ **这个改写是必要的，不是多余的**。
 */
const aiServiceProxy = {
  '/ai-api/': {
    target: AI_PROXY_TARGET,
    changeOrigin: true,
    // `/ai-api/chat` ⇒ `/chat`（AI 服务只认 `/chat` 与 `/health`）。
    pathRewrite: { '^/ai-api/': '/' },
  },
};

export default {
  dev: {
    ...aiadminProxy,
    ...aiServiceProxy,
  },
  test: {
    ...aiadminProxy,
    ...aiServiceProxy,
  },
  pre: {
    ...aiadminProxy,
    ...aiServiceProxy,
  },
};
