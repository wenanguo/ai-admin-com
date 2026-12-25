import { request } from '@umijs/max';
import type { DownloadedFile } from '@/services/download';
import type { ApiResponse, PageQuery, PageResult } from '@/services/types';
import {
  downloadTemplateModule,
  exportModule,
  importModule,
} from './exportImport';
import { PM_PROJECT_PREFIX } from './paths';

/**
 * 项目管理 service。
 *
 * 后端的坑:
 * - 路由前缀是**两段**的 `/pm_project/pm_project`(后端容器前缀与 controller
 *   自己的 prefix 拼接而成,成因见 ./paths.ts)—— 路径一律由 PM_PROJECT_PREFIX 拼出
 * - 更新是 `PUT /pm_project/pm_project/update/{id}` 且要传**整对象** —— 后端
 *   `ModulePmProjectUpdateSchema` 继承 CreateSchema,没有 PATCH,少一个必填字段就是 422
 * - 删除的请求体是**裸数组**(不是 `{ ids }`)
 * - `tags` / `extra_fields` 语义是数组和对象,但后端存的是 **JSON 字符串** ——
 *   序列化/反序列化是表单层的职责,service 层原样透传
 */

/** 后端 ModulePmProjectOutSchema.owner_by —— 项目 PM 信息 {id, name, username} */
export interface ProjectOwnerBy {
  id?: number | null;
  name?: string | null;
  username?: string | null;
}

/** 后端 ModulePmProjectOutSchema */
export interface ProjectOut {
  id?: number | null;
  /** 项目编码(后端正则 ^[A-Z0-9_-]{2,32}$,租户内唯一) */
  code?: string | null;
  /** 项目名称 */
  name?: string | null;
  /** 项目描述(Markdown) */
  description?: string | null;
  /** 项目PM(sys_user.id) */
  owner_id?: number | null;
  /** 来源模板(module_pm_project_template.id) */
  template_id?: number | null;
  /** 状态(字典:module_pm_project_status) */
  status_code?: string | null;
  /** 优先级(字典:module_pm_priority) */
  priority_code?: string | null;
  /** 计划开始日期 */
  start_date?: string | null;
  /** 计划截止日期 */
  due_date?: string | null;
  /** 可见性(字典:module_pm_visibility) */
  visibility_code?: string | null;
  /** 标签数组(后端存 JSON 字符串) */
  tags?: string | null;
  /** 模板扩展字段(JSON 字符串) */
  extra_fields?: string | null;
  /** 项目 PM 信息 {id, name, username} */
  owner_by?: ProjectOwnerBy | null;
  created_time?: string | null;
  updated_time?: string | null;
}

/** 后端 ModulePmProjectQueryParam */
export type ProjectListParams = Partial<PageQuery> & {
  code?: string;
  name?: string;
  owner_id?: number;
  template_id?: number;
  status_code?: string;
  priority_code?: string;
  start_date?: string;
  due_date?: string;
  visibility_code?: string;
  tags?: string;
  extra_fields?: string;
};

/** 后端 ModulePmProjectCreateSchema */
export type ProjectCreateParams = {
  /** 项目编码(^[A-Z0-9_-]{2,32}$,租户内唯一) */
  code: string;
  /** 项目名称 */
  name: string;
  /** 项目描述(Markdown) */
  description?: string | null;
  /** 项目PM(sys_user.id) */
  owner_id: number;
  /** 来源模板(module_pm_project_template.id) */
  template_id?: number | null;
  /** 状态(字典:module_pm_project_status) */
  status_code: string;
  /** 优先级(字典:module_pm_priority) */
  priority_code: string;
  /** 计划开始日期 */
  start_date: string;
  /** 计划截止日期 */
  due_date: string;
  /** 可见性(字典:module_pm_visibility) */
  visibility_code: string;
  /** 标签数组(后端存 JSON 字符串) */
  tags?: string | null;
  /** 模板扩展字段(JSON 字符串) */
  extra_fields?: string | null;
};

/** 更新要传整对象:后端 UpdateSchema 继承 CreateSchema,必填集相同 */
export type ProjectUpdateParams = ProjectCreateParams;

/** 项目列表 */
export async function listProjects(
  params: ProjectListParams,
): Promise<ApiResponse<PageResult<ProjectOut>>> {
  return request<ApiResponse<PageResult<ProjectOut>>>(
    `${PM_PROJECT_PREFIX}/list`,
    {
      method: 'GET',
      params,
    },
  );
}

/** 拉项目详情时的可选项 */
export type GetProjectDetailOptions = {
  /**
   * 不走全局错误处理(失败由调用方自己处理)。
   *
   * 请求层的 errorHandler 会给**每一次**失败弹一次全局 toast ⇒
   * 调用方自己要提示时,打开这个开关,避免**弹两次**。
   * 与 `getDeptTree` 同一个口径(见 `@/services/api/system/dept`)。
   */
  skipErrorHandler?: boolean;
};

/** 项目详情 */
export async function getProjectDetail(
  id: number,
  options?: GetProjectDetailOptions,
): Promise<ApiResponse<ProjectOut>> {
  return request<ApiResponse<ProjectOut>>(`${PM_PROJECT_PREFIX}/detail/${id}`, {
    method: 'GET',
    // 默认不传这个键,调用方不关心时请求参数保持原样
    ...(options?.skipErrorHandler ? { skipErrorHandler: true } : {}),
  });
}

/**
 * 项目成员(JOIN sys_user 的出参,姓名等用户信息在 user_info 冗余字段里)。
 * 字段全部可空:接口只保证 project_id/user_id/role_code 有值
 */
export interface ProjectMemberOut {
  id?: number | null;
  project_id?: number | null;
  user_id?: number | null;
  /** 项目角色码(字典 module_pm_project_role) */
  role_code?: string | null;
  joined_at?: string | null;
  /** JOIN sys_user 带出来的用户信息,可能为 null(用户被删时) */
  user_info?: {
    id?: number | null;
    username?: string | null;
    name?: string | null;
  } | null;
}

/**
 * 项目成员列表。
 *
 * 注意与其它子列表不一样:这是路径参数接口(/pm_project/pm_project/members/{id}),
 * 返回的是**数组**而不是分页信封 —— data 直接就是成员列表,
 * 没有 items/total 包裹
 */
export async function getProjectMembers(
  id: number,
): Promise<ApiResponse<ProjectMemberOut[]>> {
  return request<ApiResponse<ProjectMemberOut[]>>(
    `${PM_PROJECT_PREFIX}/members/${id}`,
    {
      method: 'GET',
    },
  );
}

/**
 * 添加项目成员的入参（后端 ProjectMemberAddSchema）。
 *
 * - `project_id` / `user_id` 必填；
 * - `role_code` 是**线上码**（字典 `module_pm_project_role`），
 *   后端默认 `member` —— 前端显式带上，别指望后端兜底。
 */
export type ProjectMemberAddParams = {
  /** 项目 id */
  project_id: number;
  /** 用户 id（sys_user.id） */
  user_id: number;
  /** 角色线上码（字典 module_pm_project_role） */
  role_code: string;
};

/** 移除项目成员的入参（后端 ProjectMemberRemoveSchema） */
export type ProjectMemberRemoveParams = {
  /** 项目 id */
  project_id: number;
  /** 用户 id */
  user_id: number;
};

/**
 * 添加项目成员。
 *
 * ⚠️ **路径是 `/member/add`（单数）**，与读列表的 `/members/{id}`（复数）**不是同一个**。
 * ⇒ 两个路径都由 `PM_PROJECT_PREFIX` 拼出，别手写字面量。
 */
/**
 * 添加项目成员。
 *
 * ⚠️ **issue #593**：`options` 里的 `skipSuccessMessage` / `skipErrorHandler`
 *    ⇒ 「创建项目 ⇒ 自动加创建人」那个流程里，**加成员**这一步
 *    ⇒ ⇒ **不弹自己的成功提示**（否则一次操作弹两条「成功」）
 *    ⇒ ⇒ **失败也不弹全局提示**（由调用方给一条更可读的）。
 */
export async function addProjectMember(
  params: ProjectMemberAddParams,
  options?: {
    /** 不弹全局成功提示（issue #593） */
    skipSuccessMessage?: boolean;
    /** 不弹全局错误提示（调用方自己给） */
    skipErrorHandler?: boolean;
  },
): Promise<ApiResponse<ProjectMemberOut | null>> {
  return request<ApiResponse<ProjectMemberOut | null>>(
    `${PM_PROJECT_PREFIX}/member/add`,
    {
      method: 'POST',
      data: params,
      ...options,
    },
  );
}

/**
 * 移除项目成员（**软删**：被移除的人不在成员列表里，历史数据还在）。
 *
 * ⚠️ 路径是 `/member/remove`（单数）—— 同上，别与 `/members/{id}` 混。
 */
export async function removeProjectMember(
  params: ProjectMemberRemoveParams,
): Promise<ApiResponse<null>> {
  return request<ApiResponse<null>>(`${PM_PROJECT_PREFIX}/member/remove`, {
    method: 'POST',
    data: params,
  });
}

/** 创建项目 */
export async function createProject(
  params: ProjectCreateParams,
): Promise<ApiResponse<ProjectOut>> {
  return request<ApiResponse<ProjectOut>>(`${PM_PROJECT_PREFIX}/create`, {
    method: 'POST',
    data: params,
  });
}

/** 更新项目(整对象 PUT,后端没有 PATCH) */
export async function updateProject(
  id: number,
  params: ProjectUpdateParams,
): Promise<ApiResponse<ProjectOut>> {
  return request<ApiResponse<ProjectOut>>(`${PM_PROJECT_PREFIX}/update/${id}`, {
    method: 'PUT',
    data: params,
  });
}

/**
 * 状态推进 —— 后端 `POST /pm_project/pm_project/transition/{id}`。
 *
 * 后端 `ProjectTransitionSchema`:
 * - `status_code`:必填,目标状态码(字典 `module_pm_project_status`)
 * - `reason`:选填,变更原因(≤256 字)
 *
 * ⚠️ **不走全局错误处理**(`skipErrorHandler: true`):失败提示由**推进弹窗**
 *   自己弹一次(「状态未变化」要与别的错误分开说)⇒ 不带这个开关会**弹两次**
 *   (全局红 + 弹窗红/黄)。
 *
 * ⚠️ 后端的失败信封里的 `code` 是 `RET.EXCEPTION.code`(**不是业务码**)
 *   ⇒ 前端**不许按 code 分支**,只看 `msg` 文案。
 */
export type ProjectTransitionParams = {
  /** 目标状态码(字典 module_pm_project_status) */
  status_code: string;
  /** 变更原因(选填,≤256 字) */
  reason?: string | null;
};

/** 推进项目状态(写 audit 日志;**不校验合法迁移**) */
export async function transitionProject(
  id: number,
  params: ProjectTransitionParams,
): Promise<ApiResponse<ProjectOut>> {
  return request<ApiResponse<ProjectOut>>(
    `${PM_PROJECT_PREFIX}/transition/${id}`,
    {
      method: 'POST',
      data: params,
      skipErrorHandler: true,
    },
  );
}

/** 删除项目(后端请求体是裸数组,不是 { ids }) */
export async function deleteProjects(
  ids: number[],
): Promise<ApiResponse<null>> {
  return request<ApiResponse<null>>(`${PM_PROJECT_PREFIX}/delete`, {
    method: 'DELETE',
    data: ids,
  });
}

/* -------------------------------------------------------------------------- */
/* 导入导出（issue #434）                                                      */
/* -------------------------------------------------------------------------- */

/**
 * 导出项目：**POST** + **query 参数** ⇒ 拿到后端给的 xlsx 流。
 *
 * ⚠️ **关键词要改名**：前端的筛选关键词叫 `keyword`（匹配名称或编码），
 *    后端导出参数里没有 `keyword`，只有 `name` 与 `code`
 *    ⇒ 导出时把 `keyword` 映射成 `name`（见 `components/pm/project/projectExportParams.ts`）。
 * ⚠️ 后端 export 走 `list_service`（不分页）⇒ 导出的行 = 当前筛选条件下的**全部**行。
 *
 * @param params 当前的筛选条件（`name` / `code` / `status_code` / `owner_id` …）
 */
export async function exportProjects(
  params: ProjectListParams,
): Promise<DownloadedFile> {
  return exportModule(
    PM_PROJECT_PREFIX,
    params as Record<string, unknown>,
    'module_pm_project.xlsx',
  );
}

/** 导入项目（multipart/form-data 的 `.xlsx`）⇒ 返回**后端给的**导入结果 */
export async function importProjects(
  file: File,
): Promise<ApiResponse<string>> {
  return importModule(PM_PROJECT_PREFIX, file);
}

/** 下载项目导入模板（**后端给的**模板文件） */
export async function downloadProjectTemplate(): Promise<DownloadedFile> {
  return downloadTemplateModule(PM_PROJECT_PREFIX, '项目管理导入模板.xlsx');
}
