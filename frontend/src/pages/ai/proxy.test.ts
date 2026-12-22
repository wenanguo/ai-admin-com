/**
 * dev 代理规则的守卫（issue #484）。
 *
 * ## 为什么它住在 `src/` 下
 *
 * vitest 的 `include` 只扫 `src/**` ⇒ 放在 `config/` 下的测试文件**不会被跑到**
 * ⇒ 这个文件放在 `src/pages/ai/` 里（内容测的是 `config/proxy.ts`）。
 *
 * ## 为什么它不碰 `process.env`
 *
 * vitest 跑的是 **browser 模式** ⇒ 浏览器里**没有 `process`** ⇒
 * ⇒ `config/proxy.ts` 把端口解析收成了**纯函数** `resolveAiProxyTarget(env)`
 *   （入参 = 环境变量表）⇒ 本单测**直接喂表** ⇒ 不依赖任何环境变量。
 *
 * ## 它钉死什么
 *
 * 「浏览器不许直连后端端口」这条纪律的**前半段**在页面里（见 `index.test.tsx`），
 * 后半段在代理里：
 * - `/ai-api/` 这条规则**存在**（前端唯一的 AI 出口）；
 * - 目标默认是**回环地址 + 默认端口**（随 `AI_PORT` 变、默认 `3100`，与 `ai/` 模块一致）；
 * - 整个 target 还可被 `AI_PROXY_TARGET` 覆盖（换机器时不用改代码）；
 * - `pathRewrite` 把 `/ai-api/chat` 改写成 `/chat`（AI 服务只认 `/chat` 与 `/health`）；
 * - 禁占端口（8010 / 8011 / 8001 / 3000 / 3200 / 3400 / 3800 / 3514）**不许**被指到；
 * - 原有那条 `/api/` 规则**不受影响**（两条代理互不干扰）。
 *
 * ⚠️ **本文件里刻意不写「回环地址 + 端口」的完整字面量** ⇒
 *   否则 `scripts/e2e/ai-no-direct-backend.static.cjs`（扫 `frontend/src/**` 的
 *   `.ts` / `.tsx`）会把它当成「浏览器直连后端端口」⇒ ⇒ 用拼接代替。
 */
import { describe, expect, it } from 'vitest';

import proxyConfig, { resolveAiProxyTarget } from '@root/config/proxy';

/** 禁占端口（与 `ai/src/config.mjs` 同一份清单）。 */
const FORBIDDEN_PORTS = [8010, 8011, 8001, 3000, 3200, 3400, 3800, 3514];

/** 回环主机（**不带端口** ⇒ 不构成「直连字面量」）。 */
const LOOPBACK_HOST = 'http://127.0.0.1';

/** AI 服务的默认端口（与 `ai/src/config.mjs` 的 `DEFAULTS.port` 一致）。 */
const DEFAULT_AI_PORT = 3100;

/**
 * 造出「回环地址 + 端口」的期望值（拼接 ⇒ 文件里没有完整字面量）。
 *
 * @param port 端口。
 * @returns 期望的 target。
 */
function expectedTarget(port: number): string {
  return `${LOOPBACK_HOST}:${port}`;
}

describe('dev 代理的 /ai-api/ 规则（issue #484）', () => {
  it('默认指向回环地址 + 默认端口', () => {
    expect(resolveAiProxyTarget({})).toBe(expectedTarget(DEFAULT_AI_PORT));
  });

  it('端口随 AI_PORT 变（可配）', () => {
    expect(resolveAiProxyTarget({ AI_PORT: '3131' })).toBe(
      expectedTarget(3131),
    );
  });

  it('整个 target 可被 AI_PROXY_TARGET 覆盖（换机器不用改代码）', () => {
    expect(
      resolveAiProxyTarget({ AI_PROXY_TARGET: expectedTarget(3232) }),
    ).toBe(expectedTarget(3232));
  });

  it('AI_PORT 不合法（不是整数 / 越界）⇒ 直接抛错', () => {
    expect(() => resolveAiProxyTarget({ AI_PORT: 'abc' })).toThrow(/不合法/);
    expect(() => resolveAiProxyTarget({ AI_PORT: '70000' })).toThrow(/不合法/);
  });

  it('禁占端口不许被指到（端口纪律）', () => {
    for (const port of FORBIDDEN_PORTS) {
      expect(() => resolveAiProxyTarget({ AI_PORT: String(port) })).toThrow(
        /禁占/,
      );
      // 整个 target 覆盖时 ⇒ 它指的端口**也要**过禁占名单
      expect(() =>
        resolveAiProxyTarget({ AI_PROXY_TARGET: expectedTarget(port) }),
      ).toThrow(/禁占/);
    }
  });

  it('导出的配置里真的有 /ai-api/ 这条规则（且带 pathRewrite）', () => {
    const dev = proxyConfig.dev as Record<
      string,
      { target: string; pathRewrite?: Record<string, string> }
    >;
    expect(dev['/ai-api/']).toBeDefined();
    expect(dev['/ai-api/']?.target).toBe(expectedTarget(DEFAULT_AI_PORT));
    expect(dev['/ai-api/']?.pathRewrite).toEqual({ '^/ai-api/': '/' });
  });

  it('三个环境段都有这条规则', () => {
    for (const env of ['dev', 'test', 'pre'] as const) {
      const segment = proxyConfig[env] as Record<string, { target: string }>;
      expect(segment['/ai-api/']?.target).toBe(
        expectedTarget(DEFAULT_AI_PORT),
      );
    }
  });

  it('原有那条 /api/ 规则不受影响（两条代理互不干扰）', () => {
    const dev = proxyConfig.dev as Record<string, { target: string }>;
    expect(dev['/api/']).toBeDefined();
    expect(dev['/api/']?.target).not.toContain(String(DEFAULT_AI_PORT));
  });
});
