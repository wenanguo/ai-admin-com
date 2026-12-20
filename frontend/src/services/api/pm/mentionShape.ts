/**
 * **`mentions` 形状工具**（issue #470）—— 「@ 用户 ID 数组 ⇒ 后端要的对象形状」
 * **收在这一处**。
 *
 * ## 为什么必须有这个工具
 *
 * 后端 `pm_comment/schema.py`：
 *
 * ```python
 * mentions: dict[str, Any] | None = Field(default=None, description='@ 用户 ID 列表')
 * ```
 *
 * ⚠️ **声明类型是 `dict`，字段描述却写「列表」** ⇒ ⇒ **前端发数组 `[1,2]` 会被
 *    pydantic 拒（422）** ⇒ ⇒ 必须发**对象**。
 *
 * 而通知服务 `notify/service.py:_safe_extract_mentioned_user_ids` 能认的形状里，
 * **首选**是：
 *
 * ```python
 * {"user_ids": [1, 2, 3]}   → 取 value ✅（首选）
 * {"1": "@name", "2": "@name"} → 取 key（ids）✅（降级）
 * ```
 *
 * ⇒ ⇒ **本仓统一用 `{"user_ids": [...]}`**。
 *
 * ## 为什么不写在 service 里
 *
 * 评论面板要用它，将来**会议记录单的 `attendees`** 也要用同一套
 * （PM 明确提过「两条建议抽一个共用的小工具，别写两遍」）
 * ⇒ ⇒ 放在 `services/api/pm/` 下 ⇒ service 层与组件层都能引。
 */

/**
 * 后端要的 `mentions` 形状（`dict[str, Any]`）。
 *
 * - `user_ids`：**通知服务的首选分支** ⇒ @ 了谁靠它 ⇒ **必填**
 * - `user_names`：`{ 用户 id: 名字 }` ⇒ 只是为了让「@ 了谁」在**别人**的评论里
 *   也能显示名字（不必再查一次用户接口）⇒ 后端只读 `user_ids`，多带的 key 无害
 */
export interface MentionsPayload {
  /** 被 @ 的用户 id 列表（**通知服务读的就是它**） */
  user_ids: number[];
  /** 被 @ 的用户名字（`{ id: 名字 }`）—— 只给显示用 */
  user_names?: Record<string, string>;
}

/**
 * 把「@ 用户」变成后端要的 `mentions` **对象**。
 *
 * ⚠️ **绝不能**返回数组（会被后端 422）—— 这就是本工具存在的全部理由。
 *
 * @param userIds 被 @ 的用户 id
 * @param names 名字表（`{ id: 名字 }`）—— 可选
 */
export function toMentionsPayload(
  userIds: number[] | null | undefined,
  names?: Record<number, string> | null,
): MentionsPayload {
  const ids = (userIds ?? []).filter(
    (id): id is number => typeof id === 'number' && Number.isFinite(id),
  );
  const payload: MentionsPayload = { user_ids: ids };
  if (names) {
    const entries = Object.entries(names).filter(([id]) =>
      ids.includes(Number(id)),
    );
    if (entries.length > 0) {
      payload.user_names = Object.fromEntries(entries);
    }
  }
  return payload;
}

/**
 * 从后端返回的 `mentions` 里解出被 @ 的用户 id。
 *
 * ⚠️ 形状可能不只一种（后端的老数据 / 别的客户端写的）⇒ **解不出就返回空数组**，
 *    绝不抛异常（面板是展示用的，炸了就没法看了）。
 */
export function extractMentionedUserIds(mentions: unknown): number[] {
  if (!mentions || typeof mentions !== 'object' || Array.isArray(mentions)) {
    return [];
  }
  const record = mentions as Record<string, unknown>;

  // 首选形状：{"user_ids": [1,2]}
  const userIds = record.user_ids;
  if (Array.isArray(userIds)) {
    return userIds.filter(
      (id): id is number => typeof id === 'number' && Number.isFinite(id),
    );
  }

  // 降级形状：{"1": "@name"} ⇒ key 是 id
  return Object.keys(record)
    .filter((key) => /^\d+$/.test(key))
    .map((key) => Number(key));
}

/**
 * 从后端返回的 `mentions` 里解出被 @ 的用户名字（按 `user_ids` 的顺序）。
 *
 * 没有名字时返回空数组（调用方可以退回显示 id）。
 */
export function extractMentionedUserNames(mentions: unknown): string[] {
  if (!mentions || typeof mentions !== 'object' || Array.isArray(mentions)) {
    return [];
  }
  const record = mentions as Record<string, unknown>;
  const names = record.user_names;
  if (!names || typeof names !== 'object' || Array.isArray(names)) {
    return [];
  }
  const nameById = names as Record<string, unknown>;
  return extractMentionedUserIds(mentions).flatMap((id) => {
    const name = nameById[String(id)];
    return typeof name === 'string' && name ? [name] : [];
  });
}
