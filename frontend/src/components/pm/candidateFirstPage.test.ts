/**
 * **首屏候选缓存**（issue #691）的测试 —— 纯逻辑（不装浏览器、不发请求）。
 *
 * 钉死三件事：
 * 1. ⭐ **同一个 key 只发一次请求**（预加载与 `request` 靠它命中**同一个 Promise**）
 *    ⇒ 这就是「不许双请求」那条的实现基础；
 * 2. **失败不毒化缓存** ⇒ 下次会重试（照字典缓存的口径）；
 * 3. **TTL 到了会重新拉** ⇒ 不会一直给过期数据（远程候选用短 TTL）。
 */
import { describe, expect, it, vi } from 'vitest';
import {
  clearFirstPageCache,
  fetchFirstPage,
  FIRST_PAGE_TTL_MS,
} from './candidateFirstPage';

describe('fetchFirstPage（首屏候选缓存 · issue #691）', () => {
  it('⭐ 同一个 key ⇒ 只发一次请求（两个调用方拿到同一个 Promise）', async () => {
    clearFirstPageCache();
    const fetcher = vi.fn().mockResolvedValue(['a']);

    const first = fetchFirstPage('users', fetcher);
    const second = fetchFirstPage('users', fetcher);

    expect(first).toBe(second); // ⛔ 不是「两次请求」，而是**同一个 Promise**
    await first;
    expect(fetcher, '同一类候选只发一次请求').toHaveBeenCalledTimes(1);
  });

  it('不同的 key ⇒ 各发各的', async () => {
    clearFirstPageCache();
    const fetcher = vi.fn().mockResolvedValue(['a']);

    await fetchFirstPage('users', fetcher);
    await fetchFirstPage('projects', fetcher);

    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('失败 ⇒ 不毒化缓存（下次会重试）', async () => {
    clearFirstPageCache();
    const failing = vi.fn().mockRejectedValue(new Error('boom'));
    await expect(fetchFirstPage('users', failing)).rejects.toThrow('boom');

    const ok = vi.fn().mockResolvedValue(['a']);
    await expect(fetchFirstPage('users', ok)).resolves.toEqual(['a']);
    expect(ok, '失败之后要能重试').toHaveBeenCalledTimes(1);
  });

  it('TTL 到了 ⇒ 重新拉（不给过期数据）', async () => {
    clearFirstPageCache();
    const fetcher = vi.fn().mockResolvedValue(['a']);

    await fetchFirstPage('users', fetcher, 10_000);
    await fetchFirstPage('users', fetcher, 10_000);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // 用一个**已经过期**的 TTL ⇒ 重新拉
    await fetchFirstPage('users', fetcher, 0);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('默认 TTL 是 30s（远程候选的短 TTL · 字典那种「永不变」的才适合无 TTL）', () => {
    expect(FIRST_PAGE_TTL_MS).toBe(30_000);
  });

  it('清掉缓存 ⇒ 下次重新拉', async () => {
    clearFirstPageCache();
    const fetcher = vi.fn().mockResolvedValue(['a']);

    await fetchFirstPage('users', fetcher);
    clearFirstPageCache();
    await fetchFirstPage('users', fetcher);

    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
