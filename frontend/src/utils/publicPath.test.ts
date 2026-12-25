import { describe, expect, it } from 'vitest';
import { normalizePublicPath } from './publicPath';

/**
 * **部署子路径的规范化**（issue #589）。
 *
 * 钉死两件事：
 * 1. ⭐ **默认值是根路径 `'/'`**（不传 `PUBLIC_PATH` ⇒ 现有根路径 / Docker 部署**行为不变**）；
 * 2. ⭐ **输出一定以 `/` 开头、以 `/` 结尾** ⇒ `publicPath` / `base` / `headScripts` 都能**直接拼字符串**
 *    ⇒ ⇒ **不许**用 Node 的 `path.join`（Windows 上拼出反斜杠）。
 */
describe('normalizePublicPath（issue #589）', () => {
  it('不传 / 空 ⇒ 根路径 `/`（默认行为不变）', () => {
    expect(normalizePublicPath()).toBe('/');
    expect(normalizePublicPath(undefined)).toBe('/');
    expect(normalizePublicPath(null)).toBe('/');
    expect(normalizePublicPath('')).toBe('/');
    expect(normalizePublicPath('   ')).toBe('/');
    expect(normalizePublicPath('/')).toBe('/');
  });

  it('子路径：三种写法都等价于 `/web2/`', () => {
    expect(normalizePublicPath('/web2')).toBe('/web2/');
    expect(normalizePublicPath('/web2/')).toBe('/web2/');
    expect(normalizePublicPath('web2')).toBe('/web2/');
    expect(normalizePublicPath('  /web2/  ')).toBe('/web2/');
  });

  it('多级子路径 ⇒ `/a/b/`', () => {
    expect(normalizePublicPath('/a/b')).toBe('/a/b/');
    expect(normalizePublicPath('/a/b/')).toBe('/a/b/');
    expect(normalizePublicPath('a/b/')).toBe('/a/b/');
  });

  it('输出一定以 `/` 开头、以 `/` 结尾（⇒ 可以直接拼字符串）', () => {
    for (const input of ['/web2', 'web2/', 'web2', '/a/b']) {
      const result = normalizePublicPath(input);
      expect(result.startsWith('/'), `${input} ⇒ ${result}`).toBe(true);
      expect(result.endsWith('/'), `${input} ⇒ ${result}`).toBe(true);
    }
  });

  it('⛔ 结果里**不许有反斜杠**（Windows 的 `path.join` 拼出来的就是它）', () => {
    for (const input of ['/web2', 'web2', '/a/b']) {
      expect(normalizePublicPath(input)).not.toContain('\\');
    }
  });
});
