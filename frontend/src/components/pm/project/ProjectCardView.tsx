/**
 * **项目卡片视图**（紧凑看板卡）。
 *
 * ## 视图家族
 *
 * 项目清单有两种视图：
 * - 表格 —— `ProjectListView`；
 * - 卡片 —— **本组件**。
 *
 * ⚠️ 两个视图**共用同一份数据**（`useProjectDataset`）⇒ 切视图零请求，
 *    两边看到的永远是同一批项目。
 *
 * ## 卡片长什么样（紧凑卡）
 *
 * ```
 * ┌──────────────────────────────┐
 * │ AIPM 核心项目                 │  名称（进详情页）
 * │ 规划中 · 高 · 张三 · 2026-12-31 │  状态 · 优先级 · 负责人 · 计划截止（缺失显示 `-`）
 * └──────────────────────────────┘
 * ```
 *
 * ## 筛选行
 *
 * ⚠️ **筛选状态是共享的**（issue #433）—— 卡片视图**不再自己持有**筛选的
 *    `useState` ⇒ 它与**列表视图共用同一份**条件（状态住在两个视图之上的
 *    `SharedProjectFiltersProvider`）⇒ 切视图不丢条件。
 *
 * ⚠️ **关键词口径以列表视图为准**（`narrowByKeyword` 的并集：命中名称**或**编码）
 *    ⇒ 卡片视图以前那份自己的 `matchesKeyword` **已删**（两份语义迟早漂走）。
 */
import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { Link, useAccess } from '@umijs/max';
import {
  Button,
  Card,
  Col,
  Empty,
  Input,
  Popconfirm,
  Row,
  Select,
  Spin,
} from 'antd';
import type React from 'react';
import { useCallback, useMemo, useState } from 'react';
import { useCrudTable } from '@/components/CrudTable';
import { DictTag } from '@/components/pm/DictTag';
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
import ProjectModalForm from './ProjectModalForm';
import ProjectTransitionModal, {
  PROJECT_TRANSITION_PERMISSION,
} from './ProjectTransitionModal';
import { ProjectTruncationNotice } from './ProjectTruncationNotice';
import { useProjectDataset } from './useProjectDataset';
import { useSharedProjectFilters } from './useSharedProjectFilters';

/**
 * 项目卡片视图。
 *
 * 与表格视图同款：同一份数据集、同一套 CRUD、同一套字典、**同一份筛选条件**。
 */
export function ProjectCardView(): React.ReactElement {
  const access = useAccess();

  /*
    **共享项目数据集** —— 与表格视图读的是同一份数据。
    ⇒ 切视图不用重新取数；写操作后重新取数，两个视图立刻一致。
  */
  const dataset = useProjectDataset();

  /*
    **共享的筛选状态**（issue #433）—— 与列表视图**同一份**。
    ⚠️ 没有 Provider 时（单测单独渲染）会兜一份本地的。
  */
  const shared = useSharedProjectFilters();
  const filters = shared.filters;

  const crud = useCrudTable<ProjectOut, ProjectCreateParams>({
    create: createProject,
    update: updateProject,
    remove: deleteProjects,
    // ⚠️ 写操作后要**重新取全量**（本地筛选的数据源变了）——
    //    卡片自己不再维护筛选态 ⇒ 刷卡片没有意义。
    reload: dataset.reload,
  });


  // 字典选项：与表格共用同一套字典 ⇒ 标签与筛选项的文案一致
  const { options: statusOptions } = useDictOptions('module_pm_project_status');
  const { options: priorityOptions } = useDictOptions('module_pm_priority');

  /**
   * 筛完的项目。
   *
   * ⚠️ **走共享的那一个过滤入口**（已绑定共享条件）⇒ 与列表视图**筛的是同一份**
   *    （关键词的并集口径 + 面板的全部条件）。
   */
  const filtered = useMemo(
    () => shared.filterProjects(dataset.projects),
    [dataset.projects, shared],
  );

  /** 状态 / 优先级下拉：改的是**共享的已生效条件**（立即生效） */
  const appliedStatus = filters.applied.status_code;
  const appliedPriority = filters.applied.priority_code;

  const onStatusChange = (value?: string) => {
    filters.applyValues({ ...filters.applied, status_code: value });
  };
  const onPriorityChange = (value?: string) => {
    filters.applyValues({ ...filters.applied, priority_code: value });
  };

  // 权限码与表格视图**同一套**（见 ProjectListView）
  const canCreate = access.hasPermission('module_pm_project:pm_project:create');
  const canEdit = access.hasPermission('module_pm_project:pm_project:update');
  const canDelete = access.hasPermission('module_pm_project:pm_project:delete');
  /*
    **「推进状态」**（issue #436）——
    ⚠️ **权限码与 `update` 是两个码** ⇒ 「能编辑项目」**不等于**「能推进状态」。
    ⚠️ 没有这个码 ⇒ **整个按钮不渲染**（不是 disabled）⇒ 与列表视图同一口径。
  */
  const canTransition = access.hasPermission(PROJECT_TRANSITION_PERMISSION);

  /*
    **推进状态弹窗的状态**（issue #436）——
    ⚠️ 弹窗自己按 `record.status_code` 置灰「当前状态」那一个选项。
  */
  const [transitionRecord, setTransitionRecord] = useState<
    ProjectOut | undefined
  >(undefined);
  const [transitionOpen, setTransitionOpen] = useState(false);

  /** 打开推进弹窗（记下是哪一张卡） */
  const openTransition = useCallback((record: ProjectOut) => {
    setTransitionRecord(record);
    setTransitionOpen(true);
  }, []);
  /** 弹窗关掉 ⇒ 顺手清掉记录 */
  const closeTransition = useCallback((open: boolean) => {
    setTransitionOpen(open);
    if (!open) setTransitionRecord(undefined);
  }, []);

  return (
    <div className="flex flex-col gap-4">
      {/*
        取数有上限（10 页 × 100 条 = 1000 条）⇒ 被截断时**显式提示**，
        不静默。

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

      {/* 筛选行 + 「新增」（新增按钮放在筛选行右边,与甘特图自己带一个「新增任务」同款） */}
      <div className="flex flex-wrap items-center gap-2">
        <Input.Search
          data-testid="project-card-search-input"
          allowClear
          /*
            ⚠️ **必须显式传 `enterButton`**（antd 默认 `false` ⇒ 默认**没有**按钮）
              ⇒ 与列表的工具栏**同款**（同一个形态：输入框 + 右侧放大镜按钮）。
          */
          enterButton={
            <Button
              data-testid="project-card-search-button"
              aria-label="搜索"
              icon={<SearchOutlined />}
            />
          }
          placeholder="搜索项目名称/编码"
          aria-label="搜索项目名称或编码"
          value={filters.keyword}
          onChange={(event) => {
            filters.setKeyword(event.target.value);
          }}
          /*
            ⚠️ **按 `source` 分流**（antd 6 · 与列表的工具栏同一口径）：
            - 点右侧放大镜 / 回车 ⇒ `source === 'input'` ⇒ **查询**（应用关键词）；
            - 点「×」清空 ⇒ `source === 'clear'` ⇒ **只清空，不查询**。
          */
          onSearch={(value, _event, info) => {
            if (info?.source === 'clear') {
              filters.clearKeyword();
              return;
            }
            filters.queryValue(value);
          }}
          style={{ width: 240 }}
        />
        <Select
          allowClear
          placeholder="状态"
          aria-label="按状态筛选"
          value={appliedStatus}
          onChange={onStatusChange}
          options={statusOptions.map((option) => ({
            label: option.label,
            value: option.value,
          }))}
          style={{ width: 140 }}
        />
        <Select
          allowClear
          placeholder="优先级"
          aria-label="按优先级筛选"
          value={appliedPriority}
          onChange={onPriorityChange}
          options={priorityOptions.map((option) => ({
            label: option.label,
            value: option.value,
          }))}
          style={{ width: 140 }}
        />
        <Button
          type="primary"
          icon={<PlusOutlined />}
          className="ml-auto"
          disabled={!canCreate}
          onClick={crud.openCreate}
        >
          新增
        </Button>
      </div>

      {dataset.loading ? (
        <div className="flex justify-center py-10">
          <Spin />
        </div>
      ) : filtered.length === 0 ? (
        <Empty description="没有符合条件的项目" />
      ) : (
        <Row gutter={[16, 16]}>
          {filtered.map((project) => (
            <Col
              key={String(project.id ?? project.code ?? project.name ?? '')}
              xs={24}
              sm={12}
              lg={8}
              xl={6}
            >
              <Card
                size="small"
                // ⚠️ e2e 靠它数卡片（与表格的行数对比）
                data-project-id={project.id}
                className="group h-full"
                title={
                  project.id == null ? (
                    (project.name ?? '-')
                  ) : (
                    <Link to={`/pm/project/${project.id}`}>
                      {project.name ?? '-'}
                    </Link>
                  )
                }
              >
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <DictTag
                      dictType="module_pm_project_status"
                      value={project.status_code}
                    />
                    <DictTag
                      dictType="module_pm_priority"
                      value={project.priority_code}
                    />
                    <span>{project.owner_by?.name ?? '-'}</span>
                    {/* 计划截止：缺失时显示 `-`（与表格的「计划区间」列一致） */}
                    <span>{project.due_date ?? '-'}</span>
                  </div>
                  {/*
                    编辑 / 删除：右下角，**hover 才出现**（鼠标不在卡片上时收起）。
                    权限码与表格视图同一套 ⇒ 少了权限就点不动。

                    ⚠️ **opacity-0 不会把元素移出命中测试** ⇒ 只藏起来的话，
                       在**没有 hover 的设备**（手机 / 平板）上这行永远透明，
                       却仍然占位、仍然接点击 ⇒ 在卡片右下角误点一下就弹出
                       「确认删除该项目?」。
                       ⇒ 命中测试也一起关掉（pointer-events-none），
                         触屏设备上则**常驻显示**（`[@media(hover:none)]`）。
                  */}
                  <div
                    data-role="card-actions"
                    className="flex justify-end gap-1 opacity-0 transition-opacity pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto"
                  >
                    {/*
                      **「推进状态」**（issue #436）——
                      ⚠️ 没有 transition 权限 ⇒ **整个按钮不渲染**（不是 disabled）。
                    */}
                    {canTransition ? (
                      <Button
                        type="text"
                        size="small"
                        onClick={() => {
                          openTransition(project);
                        }}
                      >
                        推进状态
                      </Button>
                    ) : null}
                    <Button
                      type="text"
                      size="small"
                      disabled={!canEdit}
                      onClick={() => {
                        crud.openEdit(project);
                      }}
                    >
                      编辑
                    </Button>
                    <Popconfirm
                      title="确认删除该项目?"
                      onConfirm={() => {
                        crud.handleDelete(project);
                      }}
                      disabled={!canDelete}
                    >
                      <Button
                        type="text"
                        size="small"
                        danger
                        disabled={!canDelete}
                      >
                        删除
                      </Button>
                    </Popconfirm>
                  </div>
                </div>
              </Card>
            </Col>
          ))}
        </Row>
      )}

      <ProjectModalForm
        open={crud.modalOpen}
        record={crud.editing}
        onOpenChange={crud.closeModal}
        onSubmit={crud.handleSubmit}
      />
      {/*
        **推进状态弹窗**（issue #436）。
        ⚠️ 失败提示由**弹窗自己**弹 ⇒ 这里不再弹一次。
        ✅ 成功 ⇒ `dataset.reload()`（列表与卡片**共用同一份数据** ⇒ 两个视图同时刷新）。
      */}
      <ProjectTransitionModal
        open={transitionOpen}
        record={transitionRecord}
        onOpenChange={closeTransition}
        onSuccess={() => {
          dataset.reload();
        }}
      />
    </div>
  );
}
