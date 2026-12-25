/**
 * **部署子路径（public path）的规范化**（issue #589）—— **纯函数**。
 *
 * ## 为什么要有它
 *
 * 人 2026-12-24 报的错：产物部署到 nginx 的**子路径**（当时是 `/web2/`）下时
 * JS / CSS 加载失败（nginx 在根路径找不到文件 ⇒ 回退到 `index.html` ⇒ MIME 不对）。
 * ⇒ 根因是 `config.ts` 里 `PUBLIC_PATH` **写死成 `'/'`**。
 * ⇒ 人确认：「以后换成其他路径也不要改代码，构建时传 `PUBLIC_PATH`」。
 *
 * ## 口径
 *
 * | 输入 | 输出 |
 * | ---- | ---- |
 * | `undefined` / `null` / `''` / `'/'` | `'/'`（**默认行为不变** ⇒ 根路径部署 / Docker 不受影响） |
 * | `'/web2'` | `'/web2/'` |
 * | `'/web2/'` | `'/web2/'` |
 * | `'web2'` | `'/web2/'` |
 * | `'/a/b/'` | `'/a/b/'` |
 * | `'  /web2/  '` | `'/web2/'`（首尾空白不算） |
 *
 * ⭐ **输出一定以 `/` 开头、以 `/` 结尾**（根路径就是 `'/'`）
 * ⇒ ⇒ 于是 `publicPath` / `base` / `headScripts` 的 src 都**直接拼字符串**就行
 * ⇒ ⇒ **不许用 Node 的 `path.join`**（它在 Windows 上拼出 `\` ⇒ 产物里出现反斜杠路径）。
 */

/**
 * 把「用户给的部署子路径」规范化成**以 `/` 开头、以 `/` 结尾**的路径。
 *
 * @param value 环境变量里的原始值（`undefined` / `null` / 空白 ⇒ 根路径）
 * @returns 规范化后的路径（根路径是 `'/'`）
 */
export function normalizePublicPath(value?: string | null): string {
  const raw = (value ?? '').trim();
  if (!raw) return '/';
  // ⛔ **不用 `path.join`**：它在 Windows 上拼出 `\` ⇒ 产物里的路径就废了
  const segments = raw.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0) return '/';
  return `/${segments.join('/')}/`;
}

export default normalizePublicPath;
