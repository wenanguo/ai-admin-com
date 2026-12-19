/**
 * **通知的已读状态（本地存储）** —— issue #435。
 *
 * ## 为什么存在本地存储里
 *
 * 后端 v1 的口径就是「前端在本地存已读」：
 * - `GET /pm_project/pm/notify/feed` 收一个 `read_ids`（**JSON 字符串**）
 *   ⇒ 后端拿它判每一条的 `unread`；
 * - `POST /pm_project/pm/notify/read-all` **什么都不落库**，只回一个时间戳
 *   ⇒ 「全部已读」之后由前端自己把已读 id 写下来。
 *
 * ⇒ 换设备 / 清缓存会丢已读记录 —— 这是**后端 v1 的口径**，不是前端偷懒。
 *
 * ## 键与格式
 *
 * | 键 | 格式 | 什么时候写 |
 * | --- | --- | --- |
 * | `pm_notify_read_ids` | JSON 数组（已读条目 id 的字符串数组） | 点开一条 / 全部已读 |
 * | `pm_notify_read_at` | 字符串（后端 `read-all` 返回的 `ts`） | 全部已读 |
 *
 * ⚠️ 读的时候**一律容错**：localStorage 可能被禁（隐私模式）、也可能存了坏 JSON
 * ⇒ 坏数据一律当成「没有已读记录」，**不许**让通知铃铛整个炸掉。
 */

/** 已读条目 id 数组的键 */
export const READ_IDS_KEY = 'pm_notify_read_ids';

/** 「全部已读」时间戳的键 */
export const READ_AT_KEY = 'pm_notify_read_at';

/**
 * 已读 id 数组的**上限**。
 *
 * ⚠️ 后端每次最多给 50 条任务 + 50 条评论 + 20 条风险 + 20 条里程碑
 *   ⇒ id 会一直攒 ⇒ 不封顶的话 localStorage 会慢慢胀。
 *   封顶 500 条 ⇒ 只留最近的（旧的已读记录丢了最多让老条目重新变未读，
 *   不影响功能）。
 */
const MAX_READ_IDS = 500;

/** 读本地存储（可能抛 —— 隐私模式下 localStorage 不可用） */
function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 写本地存储（可能抛 —— 配额满 / 隐私模式） */
function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* 写不进去就算了：已读状态只是「锦上添花」，不许因此报错 */
  }
}

/**
 * 读「已读的条目 id」。
 *
 * @returns 已读 id 数组（没有 / 坏了 ⇒ 空数组）
 */
export function readReadIds(): string[] {
  const raw = safeGet(READ_IDS_KEY);
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    // 坏 JSON ⇒ 当作「没有已读记录」，但**顺手清掉**（免得每次都解析失败）
    safeSet(READ_IDS_KEY, '[]');
    return [];
  }
}

/**
 * 把若干条目 id 追加进「已读」。
 *
 * @param ids 要标成已读的条目 id
 */
export function addReadIds(ids: string[]): void {
  if (ids.length === 0) return;

  const merged = new Set(readReadIds());
  for (const id of ids) merged.add(id);

  // 只留最近的 MAX_READ_IDS 条（Set 保持插入顺序 ⇒ 先插的在前）
  const list = [...merged].slice(-MAX_READ_IDS);
  safeSet(READ_IDS_KEY, JSON.stringify(list));
}

/**
 * 读「全部已读」的时间戳。
 *
 * @returns 时间戳字符串（没有 ⇒ null）
 */
export function readReadAt(): string | null {
  return safeGet(READ_AT_KEY);
}

/**
 * 写「全部已读」的时间戳（后端 `read-all` 返回的 `ts`）。
 *
 * @param ts 时间戳字符串
 */
export function setReadAt(ts: string): void {
  if (!ts) return;
  safeSet(READ_AT_KEY, ts);
}
