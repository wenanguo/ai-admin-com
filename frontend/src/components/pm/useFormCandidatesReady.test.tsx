/**
 * **候选就绪门**（issue #691）的测试 —— 纯逻辑（不装浏览器、不发请求）。
 *
 * 钉死三件事：
 * 1. 候选**都回来了** ⇒ `ready = true`（**没回来 ⇒ 门是关的**）；
 * 2. ⭐ **候选失败也算「回来了」** ⇒ `ready` 仍为 true ⇒ **不会永远转圈**
 *    （失败兜底沿用 `useDictOptions` 的口径：warn + 空候选，不抛异常）；
 * 3. 候选清单**变了** ⇒ 重新拉一次（并先把门关上）。
 */
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from 'vitest-browser-react';
import { useFormCandidatesReady } from './useFormCandidatesReady';

/** 一个「什么时候 resolve 我说了算」的 Promise（用来观察「还没回来」的状态）。 */
function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('useFormCandidatesReady（候选就绪门 · issue #691）', () => {
  it('候选没回来 ⇒ 门是关的；回来了 ⇒ 门开', async () => {
    const pending = deferred<string[]>();
    const load = vi.fn(() => pending.promise);
    const { result } = await renderHook(() =>
      useFormCandidatesReady([{ key: 'users', load }]),
    );

    expect(result.current.ready, '候选还没回来 ⇒ 门是关的').toBe(false);
    expect(load).toHaveBeenCalledTimes(1);

    pending.resolve(['a']);
    await vi.waitFor(() => {
      expect(result.current.ready, '候选回来了 ⇒ 门开').toBe(true);
    });
  });

  it('⭐ 候选失败 ⇒ ready 仍为 true（不会永远转圈）', async () => {
    const load = vi.fn().mockRejectedValue(new Error('boom'));
    const { result } = await renderHook(() =>
      useFormCandidatesReady([{ key: 'users', load }]),
    );

    await vi.waitFor(() => {
      expect(result.current.ready, '失败也算「回来了」⇒ 门会开').toBe(true);
    });
  });

  it('多个候选 ⇒ 全部回来才开（一个失败也算回来）', async () => {
    const ok = vi.fn().mockResolvedValue(['a']);
    const bad = vi.fn().mockRejectedValue(new Error('boom'));
    const { result } = await renderHook(() =>
      useFormCandidatesReady([
        { key: 'users', load: ok },
        { key: 'projects', load: bad },
      ]),
    );

    await vi.waitFor(() => {
      expect(result.current.ready).toBe(true);
    });
    expect(ok).toHaveBeenCalledTimes(1);
    expect(bad).toHaveBeenCalledTimes(1);
  });

  it('候选清单变了 ⇒ 重新拉（并先把门关上）', async () => {
    const first = deferred<string[]>();
    const second = deferred<string[]>();
    const loadA = vi.fn(() => first.promise);
    const loadB = vi.fn(() => second.promise);

    const { result, rerender } = await renderHook(
      ({ spec }: { spec: { key: string; load: () => Promise<unknown> } }) =>
        useFormCandidatesReady([spec]),
      { initialProps: { spec: { key: 'users', load: loadA } } },
    );

    first.resolve(['a']);
    await vi.waitFor(() => {
      expect(result.current.ready).toBe(true);
    });

    // 换候选（**key 也变了** ⇒ 依赖变了 ⇒ 重新拉）⇒ 门重新关上
    await rerender({ spec: { key: 'projects', load: loadB } });
    await vi.waitFor(() => {
      expect(result.current.ready, '清单变了 ⇒ 门重新关上').toBe(false);
    });
    expect(loadB, '新清单要重新拉').toHaveBeenCalledTimes(1);

    second.resolve(['b']);
    await vi.waitFor(() => {
      expect(result.current.ready).toBe(true);
    });
  });
});
