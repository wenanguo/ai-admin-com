import { useSearchParams } from '@umijs/max';
import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import {
  parseRiskFilterParams,
  writeRiskFilterParams,
} from './riskFilterParams';
import { RiskListView } from './RiskListView';
import type { RiskFilterValues } from './useRiskFilters';

/**
 * **风险工作台** —— 风险列表 + **筛选条件落在 URL 上**（issue #433）。
 *
 * ## 口径照抄任务域（v2.28 #418）
 *
 * - 读：**只在首次挂载时**解析（`useState` 的惰性初始化）；
 * - 写：**已生效**条件变化时写回（**草稿不写**）；
 * - ⚠️ 写回时**保留别的参数**；
 * - 用 `replace` ⇒ 不往浏览器历史里塞垃圾。
 *
 * ⚠️ **风险的筛选是后端筛** ⇒ URL 上的参数名对应的是「**筛选项**」
 *    （`title` = 关键词 · `project_id` / `category_code` / `status_code` /
 *    `owner_id`），**不是**筛选结果。
 */
export function RiskWorkspace(): React.ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();

  /** 筛选条件的初始值 —— 从 URL 上解析（**只在首次挂载解析一次**）。 */
  const [initialFilters] = useState(() => parseRiskFilterParams(searchParams));

  /** URL 上的参数**最新值**（写回筛选条件时要用）⇒ 用 ref。 */
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;

  /** **已生效**的筛选条件变了 ⇒ 写回 URL（issue #433）。 */
  const onAppliedChange = useCallback(
    (next: { keyword: string; applied: RiskFilterValues }) => {
      const params = new URLSearchParams(searchParamsRef.current);
      writeRiskFilterParams(params, {
        keyword: next.keyword,
        applied: next.applied,
      });
      setSearchParams(params, { replace: true });
    },
    [setSearchParams],
  );

  return (
    <RiskListView
      initialFilters={initialFilters}
      onAppliedChange={onAppliedChange}
    />
  );
}

export default RiskWorkspace;
