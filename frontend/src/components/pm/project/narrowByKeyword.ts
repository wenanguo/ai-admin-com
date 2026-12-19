import type { ProjectOut } from '@/services/api/pm/project';
import { filterProjects } from './filterProjects';

/**
 * 按**关键词**把数据集缩小到「名称命中**或**编码命中」的那些行。
 *
 * ⚠️ **为什么要这一步**（issue #293）：
 * - 关键词是**一个**输入框 ⇒ 命中的是**名称或编码**（`name` OR `code`）；
 * - 而 `filterProjects` 只能表达「与」（多个条件取交集）
 *   ⇒ 把关键词同时塞给 `name` 与 `code` 会变成「名称**与**编码都要命中」
 *   ⇒ 「搜名字搜不到」（名字里有、编码里没有的项目全被筛掉了）。
 *
 * ⚠️ **语义仍然只有 `filterProjects` 一份**：这里做两次调用（一次按名称、一次按编码）
 *    再取**并集** ⇒ LIKE / eq 的口径没有第二份实现，`filterProjects.ts` 一行未改。
 *
 * ⚠️ **这是关键词的**唯一**口径**（issue #433）——
 *    列表视图与卡片视图**共用**它（`./useSharedProjectFilters.tsx`）
 *    ⇒ 卡片视图以前那份自己的 `matchesKeyword`（另一套实现）已删。
 *
 * @param projects 全量项目（共享数据集）
 * @param keyword 关键词（`useProjectFilters` 的 `params.keyword`）
 */
export function narrowByKeyword(
  projects: ProjectOut[],
  keyword: unknown,
): ProjectOut[] {
  const text = typeof keyword === 'string' ? keyword.trim() : '';
  if (!text) return projects;

  const matched = new Set<ProjectOut>([
    ...filterProjects(projects, { name: text }),
    ...filterProjects(projects, { code: text }),
  ]);
  if (matched.size === projects.length) return projects;
  // ⚠️ 保持数据集原本的顺序（并集是「名称命中的在前、编码命中的在后」⇒ 直接拼会乱序）
  return projects.filter((project) => matched.has(project));
}
