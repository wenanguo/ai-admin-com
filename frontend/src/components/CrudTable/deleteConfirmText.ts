/**
 * **删除二次确认的文案** —— 列表与甘特**共用同一份**（issue #417）。
 *
 * ## 为什么要有这个文件
 *
 * 删除二次确认出现在两个地方：
 * - **列表**：`useCrudColumns` 的 `Popconfirm`（表格单元格里）；
 * - **甘特**：操作列的按钮在 dhtmlx 的网格里 ⇒ 放不了 React 的 `Popconfirm`
 *   ⇒ 用 antd 的 `modal.confirm`。
 *
 * ⇒ 两边的**形态**天生不同（这是 dhtmlx 的限制，改不了），
 *   但**文案与按钮语义必须逐字一致** ⇒ 否则同一个操作在两个视图里
 *   长得不一样（这正是 issue #417 要消灭的那类不一致）。
 *
 * ⇒ 所以文案**只写一份**，两边都调它。
 *
 * ## 口径
 *
 * - 标题：`确认删除该{实体名}?`（列表一直就是这么写的）；
 * - 内容：`「{这一行的名字}」删除后不可恢复。`（带名字 ⇒ 用户知道删的是哪一条）；
 * - 按钮：**危险**的「删除」+「取消」（不是 antd 默认的「确定」）。
 */

/** 删除二次确认的标题（列表与甘特逐字一致） */
export function deleteConfirmTitle(entityName: string): string {
  return `确认删除该${entityName}?`;
}

/**
 * 删除二次确认的内容（带这一行的名字）。
 *
 * @param label 这一行的名字（任务名 / 项目名……）
 */
export function deleteConfirmContent(label: string): string {
  return `「${label}」删除后不可恢复。`;
}

/**
 * **批量**删除二次确认的标题（issue #472）—— 文案里**带数量**。
 *
 * ⚠️ 口径与单条删除**同一个文件**（列表与甘特共用这一份文案）
 *    ⇒ 批量与单条的措辞不会各写一套。
 *
 * @param entityName 实体中文名（任务 / 项目……）
 * @param count 选中的条数
 */
export function deleteBatchConfirmTitle(
  entityName: string,
  count: number,
): string {
  return `确认删除选中的 ${count} 条${entityName}?`;
}

/**
 * **批量**删除二次确认的内容（issue #472）—— 同样**带数量**。
 *
 * @param entityName 实体中文名（任务 / 项目……）
 * @param count 选中的条数
 */
export function deleteBatchConfirmContent(
  entityName: string,
  count: number,
): string {
  return `选中的 ${count} 条${entityName}删除后不可恢复。`;
}

/** 删除二次确认的确认按钮文案（「删除」而不是 antd 默认的「确定」） */
export const DELETE_CONFIRM_OK_TEXT = '删除';

/** 删除二次确认的取消按钮文案 */
export const DELETE_CONFIRM_CANCEL_TEXT = '取消';
