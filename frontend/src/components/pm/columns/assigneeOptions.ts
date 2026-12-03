/**
 * 「负责人」候选的加载 —— 任务列表的「负责人」列与筛选面板共用。
 *
 * ⚠️ **为什么单独一个模块**：`columns/task.tsx` 的 import 链会经 `DictTag` →
 * `useDictOptions` → service 层把 `@umijs/max`（内含 picomatch/readdirp，需要
 * `process`）拖进浏览器包 ⇒ 单测在 browser 模式下加载不了那个文件。
 * 而本模块只依赖 user service（单测里被 mock 掉）⇒ 可以被单独测。
 *
 * ⚠️ **权限**：这个接口在后端要 `module_system:user:query` 权限；
 * 没有这个权限时只有「负责人」这一项搜索用不了，列表本身不受影响。
 */
import { listUsers } from '@/services/api/system/user';

/** 下拉选项（label 给人看，value 是实体 id） */
export interface AssigneeOption {
  label: string;
  value: number;
}

/**
 * 拉「负责人」候选。
 *
 * - `keyWords` 去掉首尾空格后透传给后端的 `name`；空关键词 ⇒ 不传 `name`（后端按全量返回）。
 * - 用户名优先取 `name`，其次 `username`，最后退回 id 的字符串。
 * - **没有 id 的用户被丢掉**（不能拿 undefined 当筛选值）。
 */
export async function loadAssigneeOptions(params: {
  keyWords?: string;
}): Promise<AssigneeOption[]> {
  const keyword = params.keyWords?.trim();
  const res = await listUsers({
    page_no: 1,
    page_size: 100,
    ...(keyword ? { name: keyword } : {}),
  });
  return (res?.data?.items ?? []).flatMap((user) =>
    user.id == null
      ? []
      : [
          {
            label: user.name ?? user.username ?? String(user.id),
            value: user.id,
          },
        ],
  );
}
