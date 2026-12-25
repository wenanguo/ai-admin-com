/**
 * **项目列表视图**（表格形态）。
 *
 * ## 视图家族
 *
 * 项目清单有两种视图：
 * - 表格 —— 就是本组件（`ProjectListView`）；
 * - 卡片 —— `ProjectCardView`（同一页的另一个视图）。
 *
 * ⚠️ 两个视图**共用同一份数据**（`useProjectDataset`）⇒ 切视图零请求，
 * 两边看到的永远是同一批项目。
 *
 * ## 取数与筛选
 *
 * 搜索与分页都在**本地**做（`requestLocal`）：数据已经一次性取全了，
 * 再让后端筛一遍就是白跑一趟。
 *
 * ⚠️ 本地筛选的语义**照抄后端**（LIKE / eq 的区别）—— 见 `./filterProjects`。
 *    自己另写一套 ⇒ 「后端筛得到、本地筛不到」的分裂会悄悄回来。
 *
 * ⚠️ 搜索与筛选收在**表格上方的工具栏**（issue #293）：
 *    `[🔍 搜索框] [查询] [筛选]` ⇒ ProTable 自带的查询表单**关掉**（`search={false}`）。
 *    交互约定与任务列表**一字不差**：关键词回车/点「查询」才生效 ·
 *    筛选「确定」才应用 · 「重置」立即清空 · 搜索框「×」立即清掉已生效关键词。
 *
 * ⚠️ 取数有上限（10 页 × 100 条 = 1000 条）⇒ 被截断时页面**显式提示**，
 *    不静默（见下面的 ProjectTruncationNotice）。
 */
import { DashboardOutlined, PlusOutlined } from '@ant-design/icons';
import { type ProColumns, ProTable } from '@ant-design/pro-components';
import { Link, useAccess, useModel } from '@umijs/max';
import { Button } from 'antd';
import type React from 'react';
import { useCallback, useMemo, useState } from 'react';
import { toNodeArray } from '@/components/AntdOperationColumn';
import {
  CRUD_PAGINATION,
  useCrudColumns,
  useCrudTable,
} from '@/components/CrudTable';
import { DictTag } from '@/components/pm/DictTag';
import { ImportExportButtons } from '@/components/pm/ImportExportButtons';
import { renderJsonTags } from '@/components/pm/JsonTags';
import { toValueEnum } from '@/components/pm/toValueEnum';
import { useDictOptions } from '@/components/pm/useDictOptions';
import {
  PROJECT_DETAIL_PERMISSION,
  ProjectDetailDrawer,
} from '@/components/pm/project/ProjectDetailDrawer';
import type {
  ProjectCreateParams,
  ProjectOut,
} from '@/services/api/pm/project';
import {
  deleteProjects,
  downloadProjectTemplate,
  exportProjects,
  importProjects,
  updateProject,
} from '@/services/api/pm/project';
import { triggerDownload } from '@/services/download';
import { listUsers } from '@/services/api/system/user';
import { narrowByKeyword } from './narrowByKeyword';
import { toProjectExportParams } from './projectExportParams';
import ProjectModalForm from './ProjectModalForm';
import { createProjectWithOwnerAsMember } from './createProjectWithOwner';
import ProjectTransitionEntry from './ProjectTransitionEntry';
import {
  PROJECT_TRANSITION_PERMISSION,
} from './ProjectTransitionModal';
import { ProjectToolbar } from './ProjectToolbar';
import { ProjectTruncationNotice } from '@/components/pm/project/ProjectTruncationNotice';
import { useProjectDataset } from './useProjectDataset';
import { useSharedProjectFilters } from './useSharedProjectFilters';

/**
 * 按**关键词**把数据集缩小到「名称命中**或**编码命中」的那些行。
 *
 * ⚠️ **实现搬到了 `./narrowByKeyword.ts`**（issue #433）——
 *    卡片视图也要用**同一份**关键词口径 ⇒ 不能只放在列表视图里。
 *    这里**再导出一次** ⇒ 老的 import 路径照旧能用。
 */
export { narrowByKeyword };

/**
 * 项目列表视图。
 *
 * 骨架逻辑（状态机 / 操作列 / 分页）在共享脚手架 `@/components/CrudTable` 里，
 * 这里只留「列定义 + service 调用 + 声明式 JSX」，与 module_system 各页同范式。
 * 状态/优先级/可见性是字典驱动：表格标签用 DictTag，下拉提交的是线上码。
 *
 * ## 筛选状态是**共享**的（issue #433）
 *
 * ⚠️ 筛选状态住在**两个视图之上**（`ProjectWorkspace` 的
 *    `SharedProjectFiltersProvider`）⇒ 列表与卡片**共用同一份**条件
 *    ⇒ 切视图不丢（详见 `./useSharedProjectFilters.tsx`）。
 */
export function ProjectListView(): React.ReactElement {
  const access = useAccess();

  /**
   * ⭐ **当前登录用户**（issue #593）——「创建项目后自动把创建人加进成员」。
   */
  const { initialState } = useModel('@@initialState');
  const currentUserId = initialState?.currentUser?.id;

  /**
   * ⭐ **创建项目 ⇒ 自动把创建人加进成员**（issue #593）。
   *
   * 逻辑在 `./createProjectWithOwner.ts`（**两次请求 + 失败兜底** ⇒ 抽出去才好测）。
   */
  const createWithOwnerAsMember = useCallback(
    (values: ProjectCreateParams) =>
      createProjectWithOwnerAsMember(values, currentUserId),
    [currentUserId],
  );

  /*
    **搜索与筛选的状态**（工具栏上的搜索框 + 筛选面板）。
    ⚠️ 关键词与筛选条件各有「草稿 / 已生效」两段：
    点「查询」/ 回车才应用关键词，点「确定」才应用筛选条件 ⇒ 见 ./useProjectFilters。
    ⚠️ **共享的那一份**（issue #433）—— 没有 Provider 时（单测单独渲染）会兜一份本地的。
  */
  const shared = useSharedProjectFilters();
  const filters = shared.filters;

  /*
    **共享项目数据集** —— 与卡片视图读的是同一份数据。
    ⇒ 切视图不用重新取数；写操作后重新取数，两个视图立刻一致。
  */
  const dataset = useProjectDataset();

  const crud = useCrudTable<ProjectOut, ProjectCreateParams>({
    // ⭐ issue #593：创建成功后**自动把创建人加进成员**（管理者）
    create: createWithOwnerAsMember,
    update: updateProject,
    remove: deleteProjects,
    // ⚠️ 写操作后要**重新取全量**（本地筛选的数据源变了），
    //    而不是刷 ProTable（刷了也只是把同一份数据重新切一遍）。
    reload: dataset.reload,
    /*
      **批量删除**（issue #472）—— **可选**：不给就没有多选、也没有按钮。

      ⚠️ 权限码与**单条删除同一个**（`…:delete`）⇒ 没有它 ⇒ 按钮**整个不渲染**。
      ⚠️ 项目是**本地切片** ⇒ 刷新用 `dataset.reload`（与上面同一个口径）。
    */
    batch: {
      deletePerm: 'module_pm_project:pm_project:delete',
      entityName: '项目',
    },
  });

  // 字典选项:表格标签(DictTag 内部也用它)与搜索下拉(valueEnum)共用,
  // useDictOptions 有模块级缓存,这里两个类型只发一次请求
  const { options: statusOptions } = useDictOptions('module_pm_project_status');
  const { options: priorityOptions } = useDictOptions('module_pm_priority');

  const statusValueEnum = useMemo(
    () => toValueEnum(statusOptions),
    [statusOptions],
  );
  const priorityValueEnum = useMemo(
    () => toValueEnum(priorityOptions),
    [priorityOptions],
  );

  /*
    **导出 / 导入 / 下载模板**（issue #434）。

    ⚠️ **导出带上的是「当前的筛选条件」**（`filters.params`）
    ⇒ 导出的行 = 后端在**同一组条件**下的**全部**行
    （后端 export 走 `list_service`，不分页 ⇒ 不受前端分页影响）。
    ⚠️ 关键词要改名（`keyword` ⇒ `name`）⇒ 见 ./projectExportParams。
  */
  const exportParams = useMemo(
    () => toProjectExportParams(filters.params),
    [filters.params],
  );

  /** 导出：后端给的 xlsx ⇒ 交给浏览器下载 */
  const handleExport = useCallback(async () => {
    triggerDownload(await exportProjects(exportParams));
  }, [exportParams]);

  /** 导入：上传文件 ⇒ 展示**后端给的**结果 */
  const handleImport = useCallback(async (file: File) => {
    const response = await importProjects(file);
    return response?.data ?? response?.msg ?? '导入完成';
  }, []);

  /** 下载模板：后端给的模板文件 */
  const handleDownloadTemplate = useCallback(async () => {
    triggerDownload(await downloadProjectTemplate());
  }, []);

  /**
   * 列表的取数：**在本地做**（过滤 + 分页）。
   *
   * ⚠️ 筛选语义照后端（LIKE / eq 的区别）—— 见 ./filterProjects。
   * ⚠️ **过滤走共享的那一个入口**（issue #433）⇒ 列表与卡片**筛的是同一份**。
   */
  const requestLocal = useCallback(
    async (params: {
      current?: number;
      pageSize?: number;
      [key: string]: unknown;
    }) => {
      /*
        ⚠️ **关键词与面板条件都在共享状态里**（`shared.filterProjects` 绑定了它们）
          ⇒ 这里**不再**自己拆 `keyword` / `conditions`（拆两处就有两处口径）。
        ⚠️ `__v` 是数据集的版本号 ⇒ 不在白名单里 ⇒ 本来就不会被当成筛选条件。
      */
      const { current, pageSize } = params;
      const filtered = shared.filterProjects(dataset.projects);
      const size = pageSize ?? 10;
      const start = ((current ?? 1) - 1) * size;
      return {
        data: filtered.slice(start, start + size),
        total: filtered.length,
        success: true,
      };
    },
    [dataset.projects, shared],
  );

  const columns: ProColumns<ProjectOut>[] = [    { title: 'ID', dataIndex: 'id', width: 80, search: false },    {
      title: '项目名称',
      dataIndex: 'name',
      width: 220,
      fieldProps: { placeholder: '支持模糊查询' },
      /*
        项目名称是**详情页的入口**:点它进 /pm/project/:id。
        菜单里没有「项目详情」这一项(后端种子只种了列表),详情页从列表进。
      */
      render: (_, record) =>
        record.id == null ? (
          (record.name ?? '-')
        ) : (
          <Link to={`/pm/project/${record.id}`}>{record.name ?? '-'}</Link>
        ),
    },
    {
      title: '项目编码',
      dataIndex: 'code',
      width: 160,
      fieldProps: { placeholder: '支持模糊查询' },
    },
    {
      title: '状态',
      dataIndex: 'status_code',
      width: 100,
      valueEnum: statusValueEnum,
      render: (_, record) => (
        <DictTag
          dictType="module_pm_project_status"
          value={record.status_code}
        />
      ),
    },
    {
      title: '优先级',
      dataIndex: 'priority_code',
      width: 100,
      valueEnum: priorityValueEnum,
      render: (_, record) => (
        <DictTag dictType="module_pm_priority" value={record.priority_code} />
      ),
    },
    {
      title: '负责人',
      dataIndex: 'owner_id',
      width: 140,
      valueType: 'select',
      // ⚠️ 列级 select 必须显式开 showSearch,否则远程搜索是死代码
      // (rc-select 的输入框 readOnly,onSearch 永远不触发) —— 见工单页处理人列
      fieldProps: { showSearch: true },
      // 远程搜索防抖(毫秒);ProComponents 的默认是 0,每敲一个字发一次请求
      debounceTime: 300,
      /*
        搜索项:负责人是用户,候选来自 listUsers,按姓名远程搜。
        ⚠️ 这个接口在后端要 module_system:user:query 权限;
        没有这个权限时只有这一项搜索用不了,列表本身不受影响。
      */
      request: async ({ keyWords }: { keyWords?: string }) => {
        const keyword = keyWords?.trim();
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
      },
      // 表格里读后端随行返回的 owner_by 冗余字段,不用再查用户表
      render: (_, record) => record.owner_by?.name ?? '-',
    },
    {
      title: '计划区间',
      dataIndex: 'start_date',
      width: 200,
      search: false,
      render: (_, record) =>
        `${record.start_date ?? '-'} ~ ${record.due_date ?? '-'}`,
    },
    {
      title: '标签',
      dataIndex: 'tags',
      width: 200,
      search: false,
      render: (_, record) => renderJsonTags(record.tags),
    },
    {
      title: '创建时间',
      dataIndex: 'created_time',
      width: 180,
      search: false,
    },
  ];

  /*
    **详情抽屉的状态**（issue #433）。
    ⚠️ **只存行数据** ⇒ 抽屉**打开时不请求** detail 接口。
  */
  const [detailRecord, setDetailRecord] = useState<ProjectOut | undefined>(
    undefined,
  );

  /*
    **推进状态弹窗的状态**（issue #436）——
    ⚠️ 收在 `ProjectTransitionEntry` 里（按钮 + 弹窗是一对）⇒ 这里不持有。
  */
  const openDetail = useCallback((record: ProjectOut) => {
    setDetailRecord(record);
  }, []);
  const closeDetail = useCallback(() => {
    setDetailRecord(undefined);
  }, []);

  const operationColumns = useCrudColumns<ProjectOut>({
    onEdit: crud.openEdit,
    onDelete: crud.handleDelete,
    editPerm: 'module_pm_project:pm_project:update',
    deletePerm: 'module_pm_project:pm_project:delete',
    entityName: '项目',
    /*
      「详情」= **只读**入口（issue #433）⇒ 在「编辑」左边。
      ⚠️ **权限码用后端 detail 接口要的那个码**
        （`module_pm_project:pm_project:detail`）。
      ⚠️ `onDetail` 与 `detailPerm` **必须成对**给（缺一 ⇒ 按钮不渲染）。
    */
    onDetail: openDetail,
    detailPerm: PROJECT_DETAIL_PERMISSION,
  });

  /*
    **「推进状态」入口**（issue #436）。

    ⚠️ **权限码与 `update` 是两个码**
      （`module_pm_project:pm_project:transition`）⇒ 「能编辑项目」
      **不等于**「能推进状态」⇒ 两个门控**分开**。
    ⚠️ **没有这个码 ⇒ 整个按钮不渲染**（不是 disabled）
      ⇒ 跟「详情」同一个口径（`useCrudColumns` 里 detail 的做法）。
  */
  const canTransition = access.hasPermission(PROJECT_TRANSITION_PERMISSION);

  /*
    把「推进状态」**追加**到脚手架那组按钮之后（角色页的「授权」同款做法）：
    按钮与权限门控仍然来自脚手架，页面只多出自己的那一个入口。
    ⚠️ 没有 transition 权限 ⇒ **这个按钮整个不渲染**。
  */
  const columnsWithTransition = operationColumns.map<ProColumns<ProjectOut>>(
    (column) => ({
      ...column,
      // 四个按钮（详情 / 编辑 / 删除 / 推进状态）⇒ 宽度要留够
      width: 280,
      render: (dom, record, index, action, schema) => {
        const rendered = column.render?.(dom, record, index, action, schema);
        return [
          ...toNodeArray(rendered),
          ...(canTransition
            ? [
                <ProjectTransitionEntry
                  key="transition"
                  record={record}
                  buttonType="link"
                  onSuccess={() => {
                    dataset.reload();
                  }}
                />,
              ]
            : []),
        ];
      },
    }),
  );

  return (
    <>
      {/*
        取数有上限（10 页 × 100 条 = 1000 条）⇒ 被截断时**显式提示**，
        不静默（用户搜不到的项目会以为不存在）。

        ⚠️ 文案在**共享组件**里（./ProjectTruncationNotice）——
           两个视图各写一份 ⇒ 改的时候要改两处。
      */}
      {dataset.truncated ? (
        <ProjectTruncationNotice
          total={dataset.total}
          loaded={dataset.projects.length}
          capped={dataset.capped}
          duplicates={dataset.duplicates}
        />
      ) : null}
      <ProTable<ProjectOut>
        // ⚠️ **不要 headerTitle**：标题在工作台上（`ProjectWorkspace` 的那行）
        //    ⇒ 这里再写一遍就是同一个标题出现两次
        rowKey="id"
        actionRef={crud.actionRef}
        columns={[...columns, ...columnsWithTransition]}
        request={requestLocal}
        /*
          ⚠️ **多选是可选能力**（issue #472）：勾选框（表头 + 行）由共享脚手架给
            ⇒ 四个 PM 列表**同一份**实现。
        */
        rowSelection={crud.rowSelection}
        /*
          `__v` 是**数据集的版本号**（react-query 的 dataUpdatedAt）：
          数据集变了（写操作后重新取数）⇒ ProTable 重跑一次本地切片 ⇒ 表格立刻是新的。
          ⚠️ 它不在可搜索字段的白名单里 ⇒ 不会被当成筛选条件（见 filterProjects）。

          ⚠️ **已生效的筛选条件也走这里**（`filters.params`）：
          ProTable 会把 `params` 合并进 `request` 的入参 ⇒ `requestLocal` 拿到的
          就是 `keyword` / `status_code` / `priority_code` / `owner_id` / `code` …
          ⇒ **筛选语义完全由 filterProjects 决定** ⇒ 与改造前完全一致
          ⇒ 不另起一套筛选逻辑。
        */
        params={{ ...filters.params, __v: dataset.dataUpdatedAt }}
        /*
          ⚠️ **关掉 ProTable 自带的搜索表单**（issue #293）：
          搜索与筛选都收进工具栏（搜索框 + 「查询」+ 「筛选」面板）⇒ 不要那一整块表单。
          （与任务列表同一口径 ⇒ 见 ../task/TaskListView.tsx）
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
            搜索框 + 「查询」+ 「筛选」都收在这里（见 ./ProjectToolbar）。
            ⚠️ 「新增」仍在**它的右边**（工具栏右端）⇒ 位置与权限判断都没变。
          */
          <ProjectToolbar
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
            priorityValueEnum={priorityValueEnum}
          />,
          /*
            「导出 Excel」与「导入」在**搜索/筛选的右边**、「新增」的左边
            ⇒ 四个模块**同一位置**（issue #434）。
            ⛔ 没有权限 ⇒ **整个按钮不渲染**（不是 disabled）。
          */
          <ImportExportButtons
            key="import-export"
            entityName="项目"
            exportPerm="module_pm_project:pm_project:export"
            importPerm="module_pm_project:pm_project:import"
            downloadPerm="module_pm_project:pm_project:download"
            onExport={handleExport}
            onImport={handleImport}
            onDownloadTemplate={handleDownloadTemplate}
            testIdPrefix="project"
          />,
          /*
            「批量删除」（issue #472）—— **勾选后才出现**；
            没有 `:delete` 权限 ⇒ **整个按钮不渲染**。
          */
          crud.batchDeleteButton,
          /*
            **「工作台」入口**（issue #490 ⇒ issue #539 改指 home 页）——

            ⚠️ **PM 工作台已经并进 home 页**（issue #539 ⇒ 路由 `/dashboard/analysis`）
              ⇒ ⇒ `/pm/dashboard` 这条路由**已删**（不两张工作台）
              ⇒ ⇒ 这里的入口改指 home 页。
            ⚠️ 用 `Link`（不是 `history.push`）⇒ 与项目名称那一列同款做法。
          */
          <Link key="dashboard" to="/dashboard/analysis">
            <Button
              data-testid="project-dashboard-entry"
              icon={<DashboardOutlined />}
            >
              工作台
            </Button>
          </Link>,
          <Button
            key="create"
            type="primary"
            icon={<PlusOutlined />}
            disabled={
              !access.hasPermission('module_pm_project:pm_project:create')
            }
            onClick={crud.openCreate}
          >
            新增
          </Button>,
        ]}
      />
      <ProjectModalForm
        open={crud.modalOpen}
        record={crud.editing}
        onOpenChange={crud.closeModal}
        onSubmit={crud.handleSubmit}
      />
      {/*
        **只读详情抽屉**（issue #433）⇒ 数据来自**列表行**，不请求 detail 接口。
      */}
      <ProjectDetailDrawer
        open={detailRecord != null}
        record={detailRecord}
        onClose={closeDetail}
      />
    </>
  );
}
