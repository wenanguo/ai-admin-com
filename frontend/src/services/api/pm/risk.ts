import { request } from '@umijs/max';
import type { DownloadedFile } from '@/services/download';
import type { ApiResponse, PageQuery, PageResult } from '@/services/types';
import {
  downloadTemplateModule,
  exportModule,
  importModule,
} from './exportImport';
import { PM_RISK_PREFIX } from './paths';

/**
 * 风险 service。
 *
 * 后端的坑:
 * - 路由前缀是**两段**的 `/pm_risk/pm_risk`(后端容器前缀与 controller
 *   自己的 prefix 拼接而成,成因见 ./paths.ts)—— 路径一律由 PM_RISK_PREFIX 拼出
 * - 更新是 `PUT /pm_risk/pm_risk/update/{id}` 且要传**整对象** —— 后端
 *   `ModulePmRiskUpdateSchema` 继承 CreateSchema,没有 PATCH
 * - 删除的请求体是**裸数组**(不是 `{ ids }`)
 * - `score` 后端**必填且不负责计算** —— 由调用方按 `probability × impact` 算好传入,
 *   少了就是 422
 * - `ai_suggestion` 语义是对象,但创建/更新走 dict;查询参数里它却是 **JSON 字符串**
 * - `owner_by` 不在 schema 里,但后端 service 会给 list / detail 的每一行补上
 *   (app/plugin/module_pm_risk/pm_risk/service.py 的 _fill_owner_by)——
 *   负责人姓名直接读它,不用再查用户表
 */

/** 负责人信息 {id, name, username} —— 后端 schema 里**没有**这个字段,是 service 逐行补上的 */
export interface RiskOwnerBy {
  id?: number | null;
  name?: string | null;
  username?: string | null;
}

/** 后端 ModulePmRiskOutSchema */
export interface RiskOut {
  id?: number | null;
  /** 所属项目(module_pm_project.id) */
  project_id?: number | null;
  /** 风险标题 */
  title?: string | null;
  /** 风险描述 */
  description?: string | null;
  /** 分类(字典:module_pm_risk_category) */
  category_code?: string | null;
  /** 概率 1-5 */
  probability?: number | null;
  /** 影响 1-5 */
  impact?: number | null;
  /** 分数(必填,由调用方按 probability × impact 计算,后端不算) */
  score?: number | null;
  /** 状态(字典:module_pm_risk_status) */
  status_code?: string | null;
  /** 风险负责人 ID(sys_user.id) */
  owner_id?: number | null;
  /** 负责人信息 {id, name, username}(后端 service 随行补上,schema 里没有) */
  owner_by?: RiskOwnerBy | null;
  /** 缓解措施 */
  mitigation_plan?: string | null;
  /** 应急计划 */
  contingency_plan?: string | null;
  /** 缓解措施截止日期 */
  due_date?: string | null;
  /** 升级触发时间(datetime) */
  trigger_date?: string | null;
  /** 创建方式(manual/ai_suggested) */
  created_via_code?: string | null;
  /** AI原始建议(dict) */
  ai_suggestion?: Record<string, unknown> | null;
  created_time?: string | null;
  updated_time?: string | null;
}

/** 后端 ModulePmRiskQueryParam */
export type RiskListParams = Partial<PageQuery> & {
  project_id?: number;
  title?: string;
  category_code?: string;
  probability?: number;
  impact?: number;
  score?: number;
  status_code?: string;
  owner_id?: number;
  mitigation_plan?: string;
  contingency_plan?: string;
  due_date?: string;
  trigger_date?: string;
  created_via_code?: string;
  /** AI 原始建议(查询参数是 JSON 字符串) */
  ai_suggestion?: string;
};

/** 后端 ModulePmRiskCreateSchema */
export type RiskCreateParams = {
  /** 所属项目(module_pm_project.id) */
  project_id: number;
  /** 风险标题 */
  title: string;
  /** 风险描述 */
  description?: string | null;
  /** 分类(字典:module_pm_risk_category) */
  category_code: string;
  /** 概率 1-5 */
  probability: number;
  /** 影响 1-5 */
  impact: number;
  /**
   * 分数（= `probability × impact`）
   *
   * ⚠️ **可空** ⇒ PRD §6.5 / INV-08 规定这个值**由后端算**
   * ⇒ ⇒ **新建时不该由前端传**（传了会覆盖后端算出来的值）
   * ⇒ ⇒ AI 建风险那条路径**不传**（issue #523）
   * ⇒ ⚠️ 人工新增 / 编辑仍会带上（既有行为不变 ⇒ 见 note 的「范围外的发现」）
   */
  score?: number;
  /** 状态(字典:module_pm_risk_status) */
  status_code: string;
  /** 风险负责人 ID(sys_user.id) */
  owner_id: number;
  /** 缓解措施 */
  mitigation_plan?: string | null;
  /** 应急计划 */
  contingency_plan?: string | null;
  /** 缓解措施截止日期 */
  due_date?: string | null;
  /** 升级触发时间(datetime) */
  trigger_date?: string | null;
  /** 创建方式(manual/ai_suggested) */
  created_via_code: string;
  /** AI原始建议(dict) */
  ai_suggestion?: Record<string, unknown> | null;
};

/** 更新要传整对象:后端 UpdateSchema 继承 CreateSchema,必填集相同 */
export type RiskUpdateParams = RiskCreateParams;

/** 风险列表 */
export async function listRisks(
  params: RiskListParams,
): Promise<ApiResponse<PageResult<RiskOut>>> {
  return request<ApiResponse<PageResult<RiskOut>>>(`${PM_RISK_PREFIX}/list`, {
    method: 'GET',
    params,
  });
}

/** 风险详情 */
export async function getRiskDetail(id: number): Promise<ApiResponse<RiskOut>> {
  return request<ApiResponse<RiskOut>>(`${PM_RISK_PREFIX}/detail/${id}`, {
    method: 'GET',
  });
}

/** 创建风险(score 由调用方算好传入,后端不负责计算) */
export async function createRisk(
  params: RiskCreateParams,
): Promise<ApiResponse<RiskOut>> {
  return request<ApiResponse<RiskOut>>(`${PM_RISK_PREFIX}/create`, {
    method: 'POST',
    data: params,
  });
}

/** 更新风险(整对象 PUT,后端没有 PATCH) */
export async function updateRisk(
  id: number,
  params: RiskUpdateParams,
): Promise<ApiResponse<RiskOut>> {
  return request<ApiResponse<RiskOut>>(`${PM_RISK_PREFIX}/update/${id}`, {
    method: 'PUT',
    data: params,
  });
}

/** 删除风险(后端请求体是裸数组,不是 { ids }) */
export async function deleteRisks(ids: number[]): Promise<ApiResponse<null>> {
  return request<ApiResponse<null>>(`${PM_RISK_PREFIX}/delete`, {
    method: 'DELETE',
    data: ids,
  });
}

/* -------------------------------------------------------------------------- */
/* 导入导出（issue #434）                                                      */
/* -------------------------------------------------------------------------- */

/**
 * 导出风险：**POST** + **query 参数** ⇒ 拿到后端给的 xlsx 流。
 *
 * ⚠️ 后端 export 走 `list_service`（不分页）⇒ 导出的行 = 当前筛选条件下的**全部**行。
 *
 * @param params 当前的筛选条件（`title`（关键词）/ `category_code` / `status_code` / `owner_id` / `project_id` …）
 */
export async function exportRisks(
  params: RiskListParams,
): Promise<DownloadedFile> {
  return exportModule(
    PM_RISK_PREFIX,
    params as Record<string, unknown>,
    'module_pm_risk.xlsx',
  );
}

/** 导入风险（multipart/form-data 的 `.xlsx`）⇒ 返回**后端给的**导入结果 */
export async function importRisks(file: File): Promise<ApiResponse<string>> {
  return importModule(PM_RISK_PREFIX, file);
}

/** 下载风险导入模板（**后端给的**模板文件） */
export async function downloadRiskTemplate(): Promise<DownloadedFile> {
  return downloadTemplateModule(PM_RISK_PREFIX, '风险导入模板.xlsx');
}
