/**
 * **里程碑列表界面**（独立页与项目详情页共用）。
 *
 * ## 为什么抽出来
 *
 * 里程碑列表出现在两个地方：
 * - 菜单里的「里程碑」（`/pm/milestone`）—— **全部项目**的里程碑
 * - 项目详情页的「里程碑」页签 —— **当前这个项目**的里程碑
 *
 * ⚠️ 以前这是**两个各写各的页面**：一个是表格，另一个是卡片列表
 * ⇒ 用户看着像两个不同的页面，而且改一个字段要改两个地方。
 *
 * ⇒ 现在是**同一个组件**，唯一的差别是 `projectId`。
 *
 * ## 搜索与筛选（issue #294）
 *
 * 搜索与筛选收在**表格上方的工具栏**（`[🔍 搜索框] [查询] [筛选]`）
 * ⇒ ProTable 自带的查询表单**关掉**（`search={false}`）。
 * 交互约定与任务列表（#246）**一字不差**：关键词回车/点「查询」才生效 ·
 * 筛选「确定」才应用 · 「重置」立即清空 · 搜索框「×」立即清掉已生效关键词。
 *
 * ⚠️ **筛选在后端跑**（`request={requestMilestones}` 是后端分页）
 *    ⇒ 已生效条件经 ProTable 的 `params` **原样**传给后端 ⇒ 参数名照
 *    `MilestoneListParams`（`name` / `status_code`）⇒ **前端不猜 LIKE/eq · 后端不用改**。
 */
import { PlusOutlined } from '@ant-design/icons';
import { type ProColumns, ProTable } from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { Button } from 'antd';
import type React from 'react';
import { useCallback, useMemo, useState } from 'react';
import {
  CRUD_PAGINATION,
  useCrudColumns,
  useCrudTable,
} from '@/components/CrudTable';
import { milestoneColumns } from '@/components/pm/columns/milestone';
import { ImportExportButtons } from '@/components/pm/ImportExportButtons';
import {
  MILESTONE_DETAIL_PERMISSION,
  MilestoneDetailDrawer,
} from '@/components/pm/milestone/MilestoneDetailDrawer';
import MilestoneModalForm from '@/components/pm/milestone/MilestoneModalForm';
import { MilestoneTaskTable } from '@/components/pm/milestone/MilestoneTaskTable';
import { MilestoneToolbar } from '@/components/pm/milestone/MilestoneToolbar';
import { toValueEnum } from '@/components/pm/toValueEnum';
import { useDictOptions } from '@/components/pm/useDictOptions';
import type {
  MilestoneCreateParams,
  MilestoneListParams,
  MilestoneOut,
  MilestoneUpdateParams,
} from '@/services/api/pm/milestone';
import {
  createMilestone,
  deleteMilestones,
  downloadMilestoneTemplate,
  exportMilestones,
  importMilestones,
  listMilestones,
  updateMilestone,
} from '@/services/api/pm/milestone';
import { triggerDownload } from '@/services/download';
import { toProTableRequest } from '@/services/paginate';
import type {
  MilestoneFilterInitial,
  MilestoneFilterValues,
} from './useMilestoneFilters';
import { useMilestoneFilters } from './useMilestoneFilters';

const requestMilestones = toProTableRequest<MilestoneOut>(listMilestones);

/**
 * 竖排时间线的行序（后端默认按 id，那是录入顺序）。
 */
const TIMELINE_ORDER_BY = JSON.stringify([
  { due_date: 'asc' },
  { sort_order: 'asc' },
  { start_date: 'asc' },
]);

/** 里程碑列表界面的 props。 */
export interface MilestoneListViewProps {
  /**
   * 限定到某个项目。
   *
   * ⚠️ **不传 = 全部项目**（菜单里的入口）；传了 = 只看这个项目
   *    （项目详情页的「里程碑」页签）。
   */
  projectId?: number;
  /**
   * 当前项目的**名字**（issue #659）—— 项目详情页把它顺着 props 传下来。
   *
   * ⛔ **只用于显示**（「所属项目」那一栏显示项目名，不是裸 id）。
   */
  projectName?: string | null;
  /**
   * **嵌在项目详情页的页签里**（issue #336）。
   *
   * ⚠️ **判据是这个显式标记，不是「有没有 projectId」**——
   *    「有 projectId」不等于「在详情页里」（将来独立页若支持按项目过滤，
   *    靠 projectId 判就会**误判**）⇒ 语义要清楚 ⇒ 由详情页显式传。
   *
   * - `true` ⇒ **不套白卡**（`cardProps={false}`）⇒ 表格直接贴在详情页的
   *   Card body 里 ⇒ **页面的**左右留白 = ProLayout 18 + Card 边框 1 + Card body 12
   *   = **31px**（改之前是 18 + 1 + 24 + 24 = **67px**）。
   * - 不传（独立页 `/pm/milestone`）⇒ **保持现状**（仍有白卡）。
   */
  embedded?: boolean;
  /**
   * **筛选条件的初始值**（issue #433）—— 从 URL 上解析出来的。
   *
   * ⚠️ **不传 = 不做 URL 同步**（详情页的页签里就是这个情况：
   *    那个 URL 上还有别的东西 ⇒ 筛选条件不落上去）。
   */
  initialFilters?: MilestoneFilterInitial;
  /**
   * **已生效**条件变化时回调（issue #433）⇒ 上层据此写回 URL。
   *
   * ⚠️ 只回调**已生效**的（草稿不回调）⇒ URL 上永远只有「真的在筛」的东西。
   */
  onAppliedChange?: (next: {
    keyword: string;
    applied: MilestoneFilterValues;
  }) => void;
}

/**
 * 里程碑列表界面。
 *
 * 骨架逻辑（操作列 / 分页）在共享脚手架 `@/components/CrudTable` 里，
 * 这里只留「列定义 + service 调用 + 声明式 JSX」，与其它模块同范式。
 *
 * @param props `projectId` 限定项目；不传就是全部
 */
export function MilestoneListView({
  projectId,
  projectName,
  embedded,
  initialFilters,
  onAppliedChange,
}: MilestoneListViewProps): React.ReactElement {
  const access = useAccess();

  /*
    **搜索与筛选的状态**（工具栏上的搜索框 + 筛选面板）。
    ⚠️ 关键词与筛选条件各有「草稿 / 已生效」两段：
    点「查询」/ 回车才应用关键词，点「确定」才应用筛选条件 ⇒ 见 ./useMilestoneFilters。
  */
  const filters = useMilestoneFilters({ initial: initialFilters, onAppliedChange });

  const crud = useCrudTable<
    MilestoneOut,
    MilestoneCreateParams | MilestoneUpdateParams
  >({
    create: createMilestone,
    update: updateMilestone,
    remove: deleteMilestones,
    /*
      **批量删除**（issue #472）—— **可选**：不给就没有多选、也没有按钮。

      ⚠️ 权限码与**单条删除同一个**（`…:delete`）⇒ 没有它 ⇒ 按钮**整个不渲染**。
      ⚠️ 里程碑是**后端分页** ⇒ 刷新走默认的 `actionRef.reload()`。
    */
    batch: {
      deletePerm: 'module_pm_project:pm_milestone:delete',
      entityName: '里程碑',
    },
  });

  // 字典选项:表格标签(DictTag 内部也用它)与搜索下拉(valueEnum)共用,
  // useDictOptions 有模块级缓存,这里只发一次请求
  const { options: statusOptions } = useDictOptions(
    'module_pm_milestone_status',
  );

  const statusValueEnum = useMemo(
    () => toValueEnum(statusOptions),
    [statusOptions],
  );

  const columns: ProColumns<MilestoneOut>[] = [
    /*
      ⭐ issue #683：**项目详情页签**里隐藏「所属项目」列
      （当前就在这个项目下 ⇒ 这一列冗余）；独立列表页（不传 `projectId`）**保留**。
      ⚠️ 判据用 `projectId != null`（“有没有限定项目”），**不是** `embedded`
      （详情页页签的“外皮”与“有没有 projectId”是两件事）。
    */
    ...milestoneColumns({ statusValueEnum, hideProject: projectId != null }),
  ];

  /*
    **详情抽屉的状态**（issue #433）。
    ⚠️ **只存行数据** ⇒ 抽屉**打开时不请求** detail 接口
      （用列表行的快照，见 ./MilestoneDetailDrawer）。
  */
  const [detailRecord, setDetailRecord] = useState<MilestoneOut | undefined>(
    undefined,
  );
  const openDetail = useCallback((record: MilestoneOut) => {
    setDetailRecord(record);
  }, []);
  const closeDetail = useCallback(() => {
    setDetailRecord(undefined);
  }, []);

  const operationColumns = useCrudColumns<MilestoneOut>({
    onEdit: crud.openEdit,
    onDelete: crud.handleDelete,
    editPerm: 'module_pm_project:pm_milestone:update',
    deletePerm: 'module_pm_project:pm_milestone:delete',
    entityName: '里程碑',
    /*
      「详情」= **只读**入口（issue #433）⇒ 在「编辑」左边。

      ⚠️ **权限码用后端 detail 接口要的那个码**
        （`module_pm_project:pm_milestone:detail`）——
        这个抽屉**会**请求 detail 接口（「刷新」按钮）⇒ 就得用那个码。
      ⚠️ `onDetail` 与 `detailPerm` **必须成对**给（缺一 ⇒ 按钮不渲染）。
    */
    onDetail: openDetail,
    detailPerm: MILESTONE_DETAIL_PERMISSION,
  });

  /*
    **导出 / 导入 / 下载模板**（issue #434）。

    ⚠️ **导出带上的是「当前的筛选条件」**（`filters.params` + 页签限定的
    `project_id`）⇒ 导出的行 = 后端在**同一组条件**下的**全部**行
    （后端 export 走 `list_service`，不分页 ⇒ 不受前端分页影响）。
  */
  const exportParams = useMemo(
    () =>
      ({
        ...(filters.params as MilestoneListParams),
        ...(projectId ? { project_id: projectId } : {}),
      }) as MilestoneListParams,
    [filters.params, projectId],
  );

  /** 导出：后端给的 xlsx ⇒ 交给浏览器下载 */
  const handleExport = useCallback(async () => {
    triggerDownload(await exportMilestones(exportParams));
  }, [exportParams]);

  /** 导入：上传文件 ⇒ 展示**后端给的**结果 */
  const handleImport = useCallback(async (file: File) => {
    const response = await importMilestones(file);
    return response?.data ?? response?.msg ?? '导入完成';
  }, []);

  /** 下载模板：后端给的模板文件 */
  const handleDownloadTemplate = useCallback(async () => {
    triggerDownload(await downloadMilestoneTemplate());
  }, []);

  return (
    <>
      <ProTable<MilestoneOut>
        headerTitle="里程碑管理"
        rowKey="id"
        actionRef={crud.actionRef}
        columns={[...columns, ...operationColumns]}
        request={requestMilestones}
        /*
          ⚠️ **多选是可选能力**（issue #472）：勾选框（表头 + 行）由共享脚手架给
            ⇒ 四个 PM 列表**同一份**实现。
        */
        rowSelection={crud.rowSelection}
        /*
          ⭐ **行展开：展开里程碑 ⇒ 看它的任务子表**（issue #602）——

          人 2026-12-24 原话：「在现在的里程碑里面放入当前里程碑相关的任务
          （里程碑界面不支持任务的新增和修改，只能查看详情）」

          - **默认收起**（不传 `defaultExpandedRowKeys`）⇒ 点箭头才展开；
          - 展开谁取谁（子表自己按那个里程碑的 id 取数）⇒ **互不干扰**；
          - ⛔ 子表**只读**（只有「详情」）⇒ 不许从里程碑页写任务。
        */
        expandable={{
          expandedRowRender: (record) =>
            record.id == null ? null : (
              <MilestoneTaskTable
                key={record.id}
                milestoneId={record.id}
              />
            ),
        }}
        /*
          ⚠️ **`cardProps={false}` = 不套白卡**（issue #336 · 详情页的页签）：
          ProTable 内部默认用一张 `ProCard` 包着表格 ⇒ 那张卡左右各 24px
          ⇒ 详情页里左右留白 = 18（页面容器）+ 12（Card body）+ 24（这张卡）= 54px。
          ⇒ 详情页里**不要这张卡** ⇒ 表格直接贴在 Card body 里 ⇒ 左右 30px。
          ⚠️ **独立页不传** ⇒ 保持现状（仍有白卡）⇒ 别做成全局行为。
        */
        cardProps={embedded ? false : undefined}
        // ⚠️ **项目限定**：项目详情页的页签传了 projectId ⇒ 只看这个项目；
        //    菜单里的入口不传 ⇒ 全部项目。
        /*
          ⚠️ **两个 params 要合并**（issue #294）：
          - `filters.params` = 已生效的筛选条件（关键词 ⇒ `name`，状态 ⇒ `status_code`）
            ⇒ ProTable 会把它们合并进 `request` 的入参 ⇒ **后端收到的参数名与
            改造前完全一致**（`MilestoneListParams`）⇒ **后端不用改**；
          - `order_by`（竖排时间线的行序 · 后端默认按 id，那是录入顺序）**不许丢**
            ⇒ 丢了行序就变
            ⇒ 所以它写在展开之后（`filters.params` 里没有这个 key，写在前面也一样，
            但写在后面更直白：「这一项与筛选无关」）。
        */
        params={{
          ...filters.params,
          order_by: TIMELINE_ORDER_BY,
          ...(projectId ? { project_id: projectId } : {}),
        }}
        /*
          ⚠️ **关掉 ProTable 自带的搜索表单**（issue #294）：
          搜索与筛选都收进工具栏（搜索框 + 「查询」+ 「筛选」面板）⇒ 不要那一整块表单。
          （与任务列表 / 项目列表同一口径）
        */
        search={false}
        pagination={CRUD_PAGINATION}
        // 列多的时候横向滚动,不要把表头挤成竖排的一列字
        scroll={{ x: 'max-content' }}
        // 错误提示由请求层统一弹,这里只需阻止 ProTable 把 rejection 重新抛出
        // (ProComponents v3 在 onRequestError 未定义时会 rethrow,产生未捕获的 promise rejection)
        onRequestError={() => {}}
        toolBarRender={() => [
          /*
            搜索框 + 「查询」+ 「筛选」都收在这里（见 ./MilestoneToolbar）。
            ⚠️ 「新增」仍在**它的右边**（工具栏右端）⇒ 位置与权限判断都没变。
          */
          <MilestoneToolbar
            key="toolbar"
            keyword={filters.keyword}
            onKeywordChange={filters.setKeyword}
            onQuery={filters.query}
            onClearKeyword={filters.clearKeyword}
            draft={filters.draft}
            onDraftChange={filters.setDraft}
            onApplyFilters={filters.apply}
            onResetFilters={filters.reset}
            statusValueEnum={statusValueEnum}
          />,
          /*
            「导出 Excel」与「导入」在**搜索/筛选的右边**、「新增」的左边
            ⇒ 四个模块**同一位置**（issue #434）。
            ⛔ 没有权限 ⇒ **整个按钮不渲染**（不是 disabled）。
          */
          <ImportExportButtons
            key="import-export"
            entityName="里程碑"
            exportPerm="module_pm_project:pm_milestone:export"
            importPerm="module_pm_project:pm_milestone:import"
            downloadPerm="module_pm_project:pm_milestone:download"
            onExport={handleExport}
            onImport={handleImport}
            onDownloadTemplate={handleDownloadTemplate}
            testIdPrefix="milestone"
          />,
          /*
            「批量删除」（issue #472）—— **勾选后才出现**；
            没有 `:delete` 权限 ⇒ **整个按钮不渲染**。
          */
          crud.batchDeleteButton,
          <Button
            key="create"
            type="primary"
            icon={<PlusOutlined />}
            disabled={
              !access.hasPermission('module_pm_project:pm_milestone:create')
            }
            onClick={crud.openCreate}
          >
            新增
          </Button>,
        ]}
      />
      <MilestoneModalForm
        open={crud.modalOpen}
        record={crud.editing}
        /*
          ⚠️ **projectId 传下去**（issue #618）：项目详情页的「里程碑」页签传了
          projectId ⇒ 弹窗**显示**「所属项目」但**不可操作**（issue #659：
          原先是「不渲染」⇒ 下面的输入框顶上来 ⇒ 行位置不固定）；
          菜单页 `/pm/milestone` 不传 ⇒ 下拉框照旧显示。
        */
        projectId={projectId}
        projectName={projectName}
        onOpenChange={crud.closeModal}
        onSubmit={crud.handleSubmit}
      />
      {/*
        **只读详情抽屉**（issue #433）⇒ 数据来自**列表行**，不请求 detail 接口。
      */}
      <MilestoneDetailDrawer
        open={detailRecord != null}
        record={detailRecord}
        onClose={closeDetail}
      />
    </>
  );
}
