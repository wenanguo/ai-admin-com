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
import { PlusOutlined } from '@ant-design/icons';
import { type ProColumns, ProTable } from '@ant-design/pro-components';
import { Link, useAccess } from '@umijs/max';
import { Button } from 'antd';
import type React from 'react';
import { useCallback, useMemo } from 'react';
import {
  CRUD_PAGINATION,
  useCrudColumns,
  useCrudTable,
} from '@/components/CrudTable';
import { DictTag } from '@/components/pm/DictTag';
import { renderJsonTags } from '@/components/pm/JsonTags';
import { toValueEnum } from '@/components/pm/toValueEnum';
import { useDictOptions } from '@/components/pm/useDictOptions';
import type {
  ProjectCreateParams,
  ProjectOut,
} from '@/services/api/pm/project';
import {
  createProject,
  deleteProjects,
  updateProject,
} from '@/services/api/pm/project';
import { listUsers } from '@/services/api/system/user';
import { filterProjects } from './filterProjects';
import ProjectModalForm from './ProjectModalForm';
import { ProjectToolbar } from './ProjectToolbar';
import { ProjectTruncationNotice } from './ProjectTruncationNotice';
import { useProjectDataset } from './useProjectDataset';
import { useProjectFilters } from './useProjectFilters';

/**
 * 按**关键词**把数据集缩小到「名称命中**或**编码命中」的那些行。
 *
 * ⚠️ **为什么要这一步**（issue #293）：
 * - 关键词是**一个**输入框 ⇒ 命中的是**名称或编码**（`name` OR `code`）；
 * - 而 `filterProjects` 只能表达「与」（多个条件取交集）
 *   ⇒ 把关键词同时塞给 `name` 与 `code` 会变成「名称**与**编码都要命中」
 *   ⇒ 「搜名字搜不到」（名字里有、编码里没有的项目全被筛掉了）。
 * - 卡片视图早就是「命中任一个」的口径（见 `ProjectCardView` 的 `matchesKeyword`）
 *   ⇒ 两个视图对同一个关键词给出同一个结果。
 *
 * ⚠️ **语义仍然只有 `filterProjects` 一份**：这里做两次调用（一次按名称、一次按编码）
 *    再取**并集** ⇒ LIKE / eq 的口径没有第二份实现，`filterProjects.ts` 一行未改。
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

/**
 * 项目列表视图。
 *
 * 骨架逻辑（状态机 / 操作列 / 分页）在共享脚手架 `@/components/CrudTable` 里，
 * 这里只留「列定义 + service 调用 + 声明式 JSX」，与 module_system 各页同范式。
 * 状态/优先级/可见性是字典驱动：表格标签用 DictTag，下拉提交的是线上码。
 */
export function ProjectListView(): React.ReactElement {
  const access = useAccess();

  /*
    **搜索与筛选的状态**（工具栏上的搜索框 + 筛选面板）。
    ⚠️ 关键词与筛选条件各有「草稿 / 已生效」两段：
    点「查询」/ 回车才应用关键词，点「确定」才应用筛选条件 ⇒ 见 ./useProjectFilters。
  */
  const filters = useProjectFilters();

  /*
    **共享项目数据集** —— 与卡片视图读的是同一份数据。
    ⇒ 切视图不用重新取数；写操作后重新取数，两个视图立刻一致。
  */
  const dataset = useProjectDataset();

  const crud = useCrudTable<ProjectOut, ProjectCreateParams>({
    create: createProject,
    update: updateProject,
    remove: deleteProjects,
    // ⚠️ 写操作后要**重新取全量**（本地筛选的数据源变了），
    //    而不是刷 ProTable（刷了也只是把同一份数据重新切一遍）。
    reload: dataset.reload,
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

  /**
   * 列表的取数：**在本地做**（过滤 + 分页）。
   *
   * ⚠️ 筛选语义照后端（LIKE / eq 的区别）—— 见 ./filterProjects。
   */
  const requestLocal = useCallback(
    async (params: {
      current?: number;
      pageSize?: number;
      [key: string]: unknown;
    }) => {
      /*
        ⚠️ `keyword`（关键词）与 `conditions`（面板的条件）**分开**：
        关键词要命中「名称**或**编码」（见 narrowByKeyword），
        面板的条件照旧交给 `filterProjects`（语义只有这一份）。
        ⚠️ `__v` 是数据集的版本号 ⇒ 不在白名单里 ⇒ 本来就不会被当成筛选条件，
           这里显式摘掉，免得以后有人以为它是条件。
      */
      const { current, pageSize, keyword, __v, ...conditions } = params;
      const filtered = filterProjects(
        narrowByKeyword(dataset.projects, keyword),
        conditions,
      );
      const size = pageSize ?? 10;
      const start = ((current ?? 1) - 1) * size;
      return {
        data: filtered.slice(start, start + size),
        total: filtered.length,
        success: true,
      };
    },
    [dataset.projects],
  );

  const columns: ProColumns<ProjectOut>[] = [
    { title: 'ID', dataIndex: 'id', width: 80, search: false },
    {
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

  const operationColumns = useCrudColumns<ProjectOut>({
    onEdit: crud.openEdit,
    onDelete: crud.handleDelete,
    editPerm: 'module_pm_project:pm_project:update',
    deletePerm: 'module_pm_project:pm_project:delete',
    entityName: '项目',
  });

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
        columns={[...columns, ...operationColumns]}
        request={requestLocal}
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
    </>
  );
}
