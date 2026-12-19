import { AppstoreOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { useSearchParams } from '@umijs/max';
import { Segmented } from 'antd';
import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { ProjectCardView } from './ProjectCardView';
import { ProjectListView } from './ProjectListView';
import {
  parseProjectFilterParams,
  writeProjectFilterParams,
} from './projectFilterParams';
import type { ProjectFilterValues } from './useProjectFilters';
import { SharedProjectFiltersProvider } from './useSharedProjectFilters';

/**
 * **项目工作台** —— 列表 / 卡片两种展现形式，一个页面。
 *
 * ## 为什么是一个页面
 *
 * 以前只有表格一个视图；加了卡片视图之后，如果做成两个路由，
 * 切一次 = 跳路由 + 重新挂载 + **重新取数** ⇒ 慢。
 * 现在：两个视图共用**同一份数据**（`useProjectDataset`，react-query 缓存）
 * ⇒ 切视图**零请求**。
 *
 * ## 视图状态放 URL
 *
 * `?view=list|card` ⇒ 刷新保持、深链接可用、侧边栏「项目列表」高亮不受影响
 * （pathname 还是 `/pm/project`）。
 *
 * ## 筛选条件落在 URL 上 · 两个视图共用一份（issue #433）
 *
 * - 筛选状态住在**两个视图之上**的 `SharedProjectFiltersProvider`（Provider 常驻
 *   ⇒ 切视图只换子树 ⇒ 条件不丢）⇒ 列表 / 卡片**共用同一份**条件；
 * - 条件同时落到 **URL query** 上 ⇒ 刷新后还在 + 链接可分享；
 * - ⚠️ 写回 URL 时**保留 `view` 等别的参数** ⇒ 切视图不丢筛选条件。
 */

/** 两种展现形式 */
export type ProjectView = 'list' | 'card';

/** 解析 URL 上的 `view` 参数（认不出来 ⇒ 列表） */
export function parseProjectView(raw: string | null): ProjectView {
  if (raw === 'card' || raw === 'list') return raw;
  return 'list';
}

/** Segmented 的选项 */
const VIEW_OPTIONS = [
  { label: '列表', value: 'list', icon: <UnorderedListOutlined /> },
  { label: '卡片', value: 'card', icon: <AppstoreOutlined /> },
];

/**
 * 项目工作台：顶部 Segmented 切两种视图，下面是当前那个视图。
 *
 * ⚠️ 只挂载**当前**视图（卡片与表格各有各的筛选态，一起挂没必要）；
 *    数据是共享的 ⇒ 切过去不用重新取数。
 */
export function ProjectWorkspace(): React.ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const view = parseProjectView(searchParams.get('view'));

  /*
    **筛选条件的初始值**（issue #433）—— 从 URL 上解析。
    ⚠️ **只在首次挂载解析一次**（`useState` 的惰性初始化）：
    切视图会改 URL ⇒ 每次都重新解析 ⇒ 用户刚改的条件会被冲掉。
  */
  const [initialFilters] = useState(() =>
    parseProjectFilterParams(searchParams),
  );

  /** URL 上的参数**最新值**（写回筛选条件时要用）⇒ 用 ref。 */
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;

  /**
   * **已生效**的筛选条件变了 ⇒ 写回 URL（issue #433）。
   *
   * ⚠️ **保留别的参数**（`view` 等）⇒ 切视图不把筛选条件弄丢。
   * ⚠️ **只写已生效条件**（草稿不写）⇒ URL 上永远只有「真的在筛」的东西。
   */
  const onAppliedChange = useCallback(
    (next: { keyword: string; applied: ProjectFilterValues }) => {
      const params = new URLSearchParams(searchParamsRef.current);
      writeProjectFilterParams(params, {
        keyword: next.keyword,
        applied: next.applied,
      });
      setSearchParams(params, { replace: true });
    },
    [setSearchParams],
  );

  /** 切视图：只改 URL，不动数据 ⇒ 不会触发任何请求 */
  const changeView = (next: string | number) => {
    // ⚠️ 用 ref 里的**最新** URL（不是这一轮渲染闭包里的那份）
    //    ⇒ 「刚改完筛选条件就切视图」也不会把条件弄丢。
    const params = new URLSearchParams(searchParamsRef.current);
    params.set('view', String(next));
    // ⚠️ `replace`：切视图不该往浏览器历史里塞一堆垃圾
    // ⚠️ **保留其它参数**（筛选条件在 URL 上 ⇒ 切视图时天然跟着走）
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <span className="text-base font-semibold">项目管理</span>
        <Segmented value={view} onChange={changeView} options={VIEW_OPTIONS} />
      </div>

      {/*
        ⚠️ **筛选状态在这里提升到两个视图之上**（issue #433）：
        Provider **常驻**（切视图只换里面的子树 ⇒ 不卸载）⇒ 条件不丢。
      */}
      <SharedProjectFiltersProvider
        initial={initialFilters}
        onAppliedChange={onAppliedChange}
      >
        {view === 'list' ? <ProjectListView /> : null}
        {view === 'card' ? <ProjectCardView /> : null}
      </SharedProjectFiltersProvider>
    </div>
  );
}
