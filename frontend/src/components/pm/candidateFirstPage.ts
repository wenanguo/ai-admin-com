/**
 * **首屏候选的模块级缓存**（issue #691）—— 解决「预加载 + `request` = 双请求」。
 *
 * ## 为什么需要它
 *
 * 五个弹窗要「候选到齐才渲染表单」（避免先闪 `in_progress` / `123`）。
 * ⇒ 那就得**先**把候选拉回来 ⇒ 而候选本来是 `ProFormSelect` 的 `request`
 * **自己**拉的 ⇒ 直接预加载 ⇒ **同一类候选发两次请求**。
 *
 * ## 为什么字典不用管
 *
 * 字典候选**已有**模块级缓存（`useDictOptions.ts` 的 `fetchDictOptions`）
 * ⇒ 预加载与 `request` 命中**同一个 Promise** ⇒ **不会**双请求。
 * ⇒ **远程候选没有**这层缓存 ⇒ 这就是本文件要补的那一块。
 *
 * ## 口径
 *
 * - **只有「首屏」（没有关键词）走缓存** —— 远程搜索（有关键词）照旧打网络；
 * - **TTL = 30s**：无 TTL 会让「刚新建的用户」短时间看不到（字典没这个问题，
 *   因为字典极少变化）⇒ 远程候选给一个短 TTL；
 * - **失败不毒化缓存**：拉失败 ⇒ 删掉这条缓存 ⇒ 下次会重试（照字典缓存的口径）。
 */

/** 默认 TTL（毫秒）—— 远程候选用短 TTL，避免「新建的用户短时间看不到」。 */
export const FIRST_PAGE_TTL_MS = 30_000;

type CacheEntry = {
  /** 落缓存的时刻 */
  at: number;
  /** 在途 / 已落地的 Promise（同一个 Promise 共享给所有调用方 ⇒ 只发一次请求） */
  promise: Promise<unknown>;
};

/** 模块级缓存（key ⇒ 首屏 Promise）。 */
const cache = new Map<string, CacheEntry>();

/**
 * 取「首屏」数据：**命中缓存就复用同一个 Promise**（⇒ 只发一次请求）。
 *
 * ⚠️ **只有没有关键词的首屏该走这里**；远程搜索（有关键词）请直接打网络。
 *
 * @param key 缓存键（例如 `users` / `milestones:7`）
 * @param fetcher 真正发请求的函数（**只会在没有缓存时调用**）
 * @param ttlMs 缓存有效期
 */
export function fetchFirstPage<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs: number = FIRST_PAGE_TTL_MS,
): Promise<T> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < ttlMs) {
    return hit.promise as Promise<T>;
  }
  const promise = fetcher().catch((error: unknown) => {
    // 失败**不毒化**缓存 ⇒ 下次会重试（照字典缓存的口径）
    cache.delete(key);
    throw error;
  });
  cache.set(key, { at: now, promise });
  return promise;
}

/** 清掉首屏缓存（**单测用它做用例隔离**）。 */
export function clearFirstPageCache(): void {
  cache.clear();
}
