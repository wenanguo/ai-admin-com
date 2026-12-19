import type { ProjectListParams } from '@/services/api/pm/project';

/**
 * 项目列表的筛选条件 ⇒ **导出**用的 query 参数（issue #434）。
 *
 * ## 为什么需要一个转换
 *
 * ⚠️ **关键词的名字两边不一样**：
 * - 前端的筛选关键词叫 **`keyword`**（搜索框占位是「搜索项目名称 / 编码」
 *   ⇒ 它匹配的是**名称或编码**）；
 * - 后端导出端点的 query 参数里**没有 `keyword`**，只有 `name` 与 `code`
 *   （后端 `ModulePmProjectQueryParam`）⇒ 直接把 `keyword` 发过去 ⇒ 后端**收不到**
 *   ⇒ 导出会变成「导全部」⇒ **与页面上看到的筛选结果对不上**。
 *
 * ⇒ 这里把 `keyword` 映射成 `name`。
 *
 * ⚠️ **「名称或编码」的 OR 做不到**：后端没有「name 或 code」的查询
 *    ⇒ 只能带 `name`（名称这一半）；`code` 是筛选面板里的**独立**筛选项
 *    ⇒ 原样带（那是用户自己选的条件，不是关键词）。
 */
export function toProjectExportParams(
  params: Record<string, unknown>,
): ProjectListParams {
  const { keyword, ...rest } = params;
  const next = { ...rest } as ProjectListParams;

  if (typeof keyword === 'string' && keyword !== '') {
    next.name = keyword;
  }

  return next;
}
