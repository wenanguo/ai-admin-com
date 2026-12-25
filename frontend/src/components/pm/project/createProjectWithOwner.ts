import type { ApiResponse } from '@/services/types';
import type { ProjectCreateParams, ProjectOut } from '@/services/api/pm/project';
import { addProjectMember, createProject } from '@/services/api/pm/project';
import { getMessage } from '@/utils/appMessage';

/**
 * **创建项目 ⇒ 自动把创建人加进成员**（issue #593）。
 *
 * 人 2026-12-24 原话：「我作为项目的负责人，创建项目的时候，默认我就是管理者，
 * 项目成员列表在创建完成后就应该把我加入进去作为管理者」
 *
 * ## 为什么单独一个模块
 *
 * 逻辑里有**两次请求**与**一条失败兜底** ⇒ 塞在视图组件里既难读又难测
 * ⇒ ⇒ 抽成**一个纯函数式的模块** ⇒ ⇒ 单测直接调它（不用点表单）。
 *
 * ## 口径
 *
 * - 角色 = 字典 `module_pm_project_role` 的线上码 **`manager`**（管理者）；
 * - ⛔ **不改后端**：用现有的 `createProject` + `addProjectMember` 两个接口；
 * - ⚠️ **加成员失败 ≠ 项目没创建成功** ⇒ ⇒ 项目**照样算创建成功**（返回后端那份响应）
 *   ⇒ ⇒ 但要**给一条可读的提示**（不静默失败）；
 * - ⚠️ **不许弹两个成功提示** ⇒ ⇒ 加成员那个请求带 `skipSuccessMessage`
 *   （`skipErrorHandler` 是为了自己给可读的错误提示，而不是请求层的通用文案）。
 */

/**
 * 创建项目，并在成功后**把创建人加进成员**（角色 = 管理者）。
 *
 * @param values 表单提交的值（`owner_id` 已经是当前用户 · issue #593 的默认值）
 * @param currentUserId 当前登录用户 id（**没有 ⇒ 只建项目，不加成员**）
 * @returns 后端返回的创建结果（**加成员失败也照常返回** ⇒ 项目算创建成功）
 */
export async function createProjectWithOwnerAsMember(
  values: ProjectCreateParams,
  currentUserId?: number | null,
): Promise<ApiResponse<ProjectOut>> {
  const res = await createProject(values);
  const newProjectId = res?.data?.id;
  if (newProjectId == null || currentUserId == null) return res;

  try {
    await addProjectMember(
      {
        project_id: newProjectId,
        user_id: currentUserId,
        role_code: 'manager',
      },
      // ⚠️ **不弹自己的成功提示**（否则一次操作弹两条「成功」）
      // ⚠️ **不弹通用错误提示**（由下面自己给一条更可读的）
      { skipSuccessMessage: true, skipErrorHandler: true },
    );
  } catch {
    getMessage().error(
      '项目已创建，但把创建人加入成员失败（请到项目的「成员」页签手动添加）',
    );
  }
  return res;
}

export default createProjectWithOwnerAsMember;
