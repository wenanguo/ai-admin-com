/**
 * **「标签」字段的序列化 / 反序列化**（issue #607）。
 *
 * ## 为什么要单独一个模块
 *
 * 后端把标签存成 **JSON 字符串**（项目 `tags` / 任务 `labels`），
 * 但表单里是一个**标签输入框**（antd `Select mode="tags"`）⇒ 表单里的值是
 * **`string[]`**（一个个 chip）⇒ **进表单时解析、出表单时序列化**。
 *
 * ⚠️ **service 层一个字都不改**（`services/api/pm/project.ts` /
 *    `services/api/pm/task.ts` 的头部注释写明：「序列化/反序列化是表单层的
 *    职责，service 原样透传」）⇒ 请求体的形状与改动前**完全一致**。
 *
 * ## 空值口径（issue #607 的验收标准）
 *
 * - **没有标签 ⇒ 提交 `null`**（不是 `"[]"`、不是 `""`）
 *   ⇒ 与改动前一致：改动前任务侧是 `values.labels ?? null`；改动前项目侧是
 *   「空字符串框 ⇒ `""`」，现在统一成 `null`（后端存 NULL ⇒ 语义一致）。
 *   ⇒ 参照本仓已有的同款口径：`components/pm/task/AiTaskSplitModal.tsx`
 *     里就是 `labels.length > 0 ? JSON.stringify(labels) : null`。
 * - ⛔ **绝不提交 `"[]"`**（那会让后端以为「有一组空标签」）、
 *   ⛔ **绝不提交 `""`**（那是「一个空字符串的标签」）。
 *
 * ## 容错（老数据里存过坏 JSON）
 *
 * `parseTagList` 对**任何**解析不出来的东西都**当空数组**（不抛错）：
 * 非法 JSON · 不是数组（对象 / 数字 / 字符串）· 数组里混了非字符串
 * ⇒ 弹窗能正常打开（不炸）⇒ 用户改完保存就是一份干净的数据。
 */

/**
 * **规范化**：trim · 去空 · 去重（**保留原有顺序**）。
 *
 * - 每项 `trim` 后**非空**才算数（`"  "` ⇒ 丢掉）；
 * - 重复的只留**第一个**（`["财务","财务"]` ⇒ `["财务"]`）。
 */
export function normalizeTagList(
  tags?: readonly (string | null | undefined)[] | null,
): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

/**
 * **反序列化**：后端的 JSON 字符串 ⇒ 标签数组（**容错**）。
 *
 * - `null` / `undefined` / 空串 ⇒ `[]`；
 * - 非法 JSON ⇒ `[]`（**不抛错** —— 老数据里存过坏 JSON）；
 * - 不是数组（对象 / 数字 / 字符串）⇒ `[]`；
 * - 数组里混了非字符串 ⇒ **只留字符串的那些**；
 * - 顺带做一次 `trim` + 去重 + 去空（老数据里可能有 `" 财务 "`）。
 */
export function parseTagList(raw?: string | null): string[] {
  if (typeof raw !== 'string') return [];
  const text = raw.trim();
  if (!text) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // ⚠️ **容错**：坏 JSON 当空数组（弹窗照样能打开）
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return normalizeTagList(
    parsed.filter((item): item is string => typeof item === 'string'),
  );
}

/**
 * **序列化**：标签数组 ⇒ 后端的 JSON 字符串。
 *
 * - 有标签 ⇒ `JSON.stringify(规范化后的数组)`（如 `'["财务","合规"]'`）；
 * - 没有标签 ⇒ **`null`**（⛔ 不是 `"[]"`、不是 `""`）。
 */
export function serializeTagList(
  tags?: readonly string[] | null,
): string | null {
  const normalized = normalizeTagList(tags);
  if (normalized.length === 0) return null;
  return JSON.stringify(normalized);
}
