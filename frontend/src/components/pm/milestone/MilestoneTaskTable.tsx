import { useAccess } from '@umijs/max';
import { Alert, Button, Empty, Table, type TableProps } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { DictTag } from '@/components/pm/DictTag';
import { renderJsonTags } from '@/components/pm/JsonTags';
import { TaskDetailDrawer } from '@/components/pm/task/TaskDetailDrawer';
import type { TaskOut } from '@/services/api/pm/task';
import { listTasks } from '@/services/api/pm/task';

/**
 * **里程碑行展开后的任务子表**（issue #602）—— **只读**。
 *
 * 人 2026-12-24 原话：「我想优化里程碑这个界面，在现在的里程碑里面放入当前里程碑
 * 相关的任务（**里程碑界面不支持任务的新增和修改，只能查看详情**）」
 *
 * ## 口径
 *
 * - ⛔ **只读**：子表里**没有**新增 / 编辑 / 删除任务的入口
 *   （**只有一个「详情」按钮** ⇒ 打开现有的 `TaskDetailDrawer`，只读查看）；
 * - ⛔ **不做「依赖」列**（后端没有任务依赖接口 · #499）；
 * - 每行里程碑**各自**按自己的 `id` 取数（`listTasks` 带 `milestone_id`）
 *   ⇒ 展开谁取谁 ⇒ **互不干扰**；
 * - 取数中 / 空（暂无任务）/ 失败，**三态都要有**。
 *
 * ## 为什么子表是**独立组件**
 *
 * 它有自己的取数状态 ⇒ 塞进列表组件会让那个组件变成「巨型组件」
 * ⇒ ⇒ 抽出来 ⇒ 列表组件只负责「展开时渲染它」。
 */

/** 「详情」入口的权限码（**照抄任务列表的详情入口**：同一个口径） */
const TASK_DETAIL_PERMISSION = 'module_pm_project:pm_task:query';

/** 空值占位（与任务详情抽屉一个口径） */
const DASH = '—';

/** 任务子表的 props */
export interface MilestoneTaskTableProps {
  /** 里程碑 id（取数用它过滤） */
  milestoneId: number;
}

/**
 * **里程碑的任务子表**（只读）。
 *
 * @param props `milestoneId` 里程碑 id
 */
export function MilestoneTaskTable({
  milestoneId,
}: MilestoneTaskTableProps): React.ReactElement {
  const access = useAccess();
  /** 能不能点「详情」（照任务列表的详情入口口径） */
  const canDetail = access.hasPermission(TASK_DETAIL_PERMISSION);

  /** 该里程碑的任务 */
  const [tasks, setTasks] = useState<TaskOut[]>([]);
  /** 取数中 */
  const [loading, setLoading] = useState(true);
  /** 取数失败（可读提示） */
  const [error, setError] = useState<string | null>(null);
  /** 打开详情抽屉的那一行（**列表行的快照** ⇒ 抽屉不请求 detail 接口） */
  const [detailRecord, setDetailRecord] = useState<TaskOut | undefined>(
    undefined,
  );

  /**
   * 取这个里程碑的任务。
   *
   * ⚠️ **一次全取**（`page_size: 100` = 后端上限）⇒ 子表**不分页**
   *    （里程碑下的任务不会多到要翻页；真多了再说）。
   */
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listTasks({ milestone_id: milestoneId, page_no: 1, page_size: 100 })
      .then((res) => {
        if (cancelled) return;
        setTasks(res?.data?.items ?? []);
      })
      .catch(() => {
        if (cancelled) return;
        setTasks([]);
        setError('任务列表加载失败，请稍后重试');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [milestoneId]);

  const columns: TableProps<TaskOut>['columns'] = [
    {
      title: '任务',
      dataIndex: 'title',
      render: (_, record) => (
        <span>
          <span style={{ color: 'rgba(0, 0, 0, 0.45)', marginRight: 8 }}>
            #{record.id}
          </span>
          {record.title ?? DASH}
        </span>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status_code',
      render: (_, record) =>
        record.status_code ? (
          <DictTag dictType="module_pm_task_status" value={record.status_code} />
        ) : (
          DASH
        ),
    },
    {
      title: '负责人',
      dataIndex: 'assignee_by',
      render: (_, record) =>
        record.assignee_by?.name ??
        record.assignee_by?.username ??
        DASH,
    },
    {
      title: '估时/实际',
      key: 'hours',
      render: (_, record) =>
        `${record.estimate_hours ?? DASH} / ${record.actual_hours ?? DASH}`,
    },
    {
      title: '截止',
      dataIndex: 'due_date',
      render: (_, record) => record.due_date ?? DASH,
    },
    {
      title: '标签',
      dataIndex: 'labels',
      render: (_, record) => renderJsonTags(record.labels) ?? DASH,
    },
    ...(canDetail
      ? [
          {
            title: '操作',
            key: 'actions',
            width: 80,
            render: (_: unknown, record: TaskOut) => (
              <Button
                type="link"
                size="small"
                onClick={() => setDetailRecord(record)}
                data-testid={`milestone-task-detail-${record.id}`}
              >
                详情
              </Button>
            ),
          },
        ]
      : []),
  ];

  const closeDetail = useCallback(() => setDetailRecord(undefined), []);

  return (
    <div data-testid={`milestone-task-table-${milestoneId}`}>
      {error ? (
        <Alert
          type="error"
          showIcon
          title="任务列表加载失败"
          description={error}
          className="mb-3"
        />
      ) : null}
      {tasks.length === 0 && !loading ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="暂无任务"
        />
      ) : (
        <Table<TaskOut>
          rowKey="id"
          size="small"
          columns={columns}
          dataSource={tasks}
          loading={loading}
          pagination={false}
        />
      )}
      {/*
        ⭐ **任务详情抽屉**（**现有**那个 · 只读查看 · #584 起含评论）
        ⇒ ⛔ 子表里**没有**任何新增 / 编辑 / 删除任务的入口。
      */}
      <TaskDetailDrawer
        open={detailRecord != null}
        record={detailRecord}
        onClose={closeDetail}
      />
    </div>
  );
}

export default MilestoneTaskTable;
