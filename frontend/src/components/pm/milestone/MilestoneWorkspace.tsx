import { useSearchParams } from '@umijs/max';
import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { MilestoneListView } from './MilestoneListView';
import {
  parseMilestoneFilterParams,
  writeMilestoneFilterParams,
} from './milestoneFilterParams';
import type { MilestoneFilterValues } from './useMilestoneFilters';

/**
 * **里程碑工作台** —— 里程碑列表 + **筛选条件落在 URL 上**（issue #433）。
 *
 * ## 为什么要有它
 *
 * 筛选条件住在内存里 ⇒ **刷新页面就没了** ⇒ 条件同时落到 **URL query** 上
 * ⇒ 顺带白拿「刷新保留」与「可分享的链接」两件事。
 *
 * ## 口径照抄任务域（v2.28 #418）
 *
 * - 读：**只在首次挂载时**解析（`useState` 的惰性初始化）
 *   ⇒ 改 URL 不会把用户刚改的条件冲掉；
 * - 写：**已生效**条件变化时写回（**草稿不写**）
 *   ⇒ URL 上永远只有「真的在筛」的东西；
 * - ⚠️ 写回时**保留别的参数** ⇒ 切视图 / 别的参数不把筛选条件弄丢；
 * - 用 `replace` ⇒ 不往浏览器历史里塞垃圾。
 *
 * ⚠️ **里程碑的筛选是后端筛** ⇒ URL 上的参数名对应的是「**筛选项**」
 *    （`name` = 关键词 · `status_code` = 状态），**不是**筛选结果。
 */
export function MilestoneWorkspace(): React.ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();

  /*
    **筛选条件的初始值** —— 从 URL 上解析。
    ⚠️ **只在首次挂载解析一次**（`useState` 的惰性初始化）。
  */
  const [initialFilters] = useState(() =>
    parseMilestoneFilterParams(searchParams),
  );

  /**
   * URL 上的参数**最新值**（写回筛选条件时要用）。
   *
   * ⚠️ 用 ref ⇒ 回调里拿到的永远是**当前**的 URL
   *    （否则「刚改完条件再切视图」会把别的参数抹掉）。
   */
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;

  /** **已生效**的筛选条件变了 ⇒ 写回 URL（issue #433）。 */
  const onAppliedChange = useCallback(
    (next: { keyword: string; applied: MilestoneFilterValues }) => {
      const params = new URLSearchParams(searchParamsRef.current);
      writeMilestoneFilterParams(params, {
        keyword: next.keyword,
        applied: next.applied,
      });
      setSearchParams(params, { replace: true });
    },
    [setSearchParams],
  );

  return (
    <MilestoneListView
      initialFilters={initialFilters}
      onAppliedChange={onAppliedChange}
    />
  );
}

export default MilestoneWorkspace;
