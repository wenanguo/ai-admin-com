import type {
  ActionType,
  ProColumns,
  ProTableProps,
} from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { Button, Popconfirm, theme } from 'antd';
import type React from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  DELETE_CONFIRM_CANCEL_TEXT,
  DELETE_CONFIRM_OK_TEXT,
  deleteBatchConfirmContent,
  deleteBatchConfirmTitle,
  deleteConfirmTitle,
} from './deleteConfirmText';

/**
 * 共享 CRUD 脚手架。
 *
 * 8 个系统管理模块的页面从这里取这些东西:
 *
 * - `useCrudTable`: 弹窗开关 / 编辑对象 / 删除 / 提交 的状态机
 * - `useCrudColumns`: 带权限门控的「操作」列(编辑入口成对给 ⇒ 只读页也能用)
 * - `useDeleteHandler`: 删除 → 刷新 → 吞异常(没有状态机的页面用)
 * - `CRUD_PAGINATION`: 分页配置(page_size 上限 100 是后端约束,只能定义一次)
 *
 * 声明式的部分(ProTable props、工具栏「新增」按钮、弹窗元素)刻意留在每个页面 ——
 * 8 个模块的页面形态差异很大(树形 / 主从分栏 / 双 tab / 多一个授权弹窗),
 * 硬凑一个通用 wrapper 只会让 props 面变大。
 *
 * 规格见 docs/superpowers/specs/2026-11-02-ai-admin-system-modules-design.md §5.3。
 */

/** 列表行必须有 id —— 删除与编辑都要用它 */
export interface CrudRecord {
  id?: number | null;
}

/**
 * **批量删除的配置**（可选 · issue #472）。
 *
 * ⚠️ **不给就完全没有批量删除**（没有多选、没有「批量删除」按钮）
 *    ⇒ 系统管理模块那些页面**一行都不用改**、行为一模一样。
 */
export interface CrudBatchOptions {
  /**
   * 批量删除的**权限码**。
   *
   * ⚠️ 与**单条删除是同一个码**（各域的 `:delete`）⇒ 两种入口的权限一致。
   */
  deletePerm: string;
  /** 实体中文名（任务 / 里程碑 / 项目 / 风险）—— 二次确认文案里用 */
  entityName: string;
  /**
   * 删除**成功**后的额外回调（可选）——
   * 例如风险页要重拉热力图（热力图统计的是全量风险）。
   */
  onDeleted?: () => void;
}

/** 页面注入的三个写操作 */
export interface CrudActions<V> {
  /** 新增 */
  create: (values: V) => Promise<unknown>;
  /** 更新(id 是行主键) */
  update: (id: number, values: V) => Promise<unknown>;
  /** 删除(批量,请求体是裸数组) */
  remove: (ids: number[]) => Promise<unknown>;
  /**
   * 写操作成功后的刷新回调(可选)。
   *
   * 不给就刷 **ProTable**(actionRef.reload())—— 列表页不用管。
   *
   * ⚠️ **没有 ProTable 的页面必须传**(甘特视图就是):甘特的数据在
   * `useGanttTasks` 里,ProTable 的 actionRef 根本没人调 ⇒ 不传的话
   * 删完/改完页面纹丝不动 ⇒ 看着像「没生效」。
   */
  reload?: () => void;
  /**
   * **批量删除**（可选 · issue #472）。
   *
   * ⚠️ **不给就没有多选、也没有「批量删除」按钮**（默认关闭）
   *    ⇒ 共享脚手架的既有使用者**行为一个字都没变**。
   */
  batch?: CrudBatchOptions;
}

/** useCrudTable 的返回值 */
export interface CrudTable<T extends CrudRecord, V> {
  /** 传给 ProTable 的 actionRef,用于 reload */
  actionRef: React.RefObject<ActionType | undefined>;
  /** 弹窗是否打开 */
  modalOpen: boolean;
  /** 正在编辑的行(undefined = 新增) */
  editing: T | undefined;
  /** 打开「新增」弹窗 */
  openCreate: () => void;
  /** 打开「编辑」弹窗 */
  openEdit: (record: T) => void;
  /** 弹窗开关变化(接 ModalForm 的 onOpenChange) */
  closeModal: (open: boolean) => void;
  /** 删除一行 */
  handleDelete: (record: T) => Promise<void>;
  /** 提交表单:成功 true / 失败 false(决定弹窗是否关闭) */
  handleSubmit: (values: V) => Promise<boolean>;
  /**
   * **多选配置**（传给 ProTable 的 `rowSelection`）。
   *
   * ⚠️ **默认是 `undefined`** ⇒ 没启用批量删除的页面
   *    **连勾选框都不渲染** ⇒ 既有页面行为一模一样。
   */
  rowSelection?: CrudRowSelection;
  /**
   * **「批量删除」按钮**（放进 ProTable 的工具栏）。
   *
   * - 没启用批量删除 ⇒ `null`
   * - 没有 `:delete` 权限 ⇒ `null`（**整个按钮不渲染**，不是 disabled）
   * - 没勾选任何行 ⇒ `null`（勾选后才出现）
   */
  batchDeleteButton: React.ReactElement | null;
}

/** 分页配置。page_size 上限 100 是后端约束(C2),集中定义避免各页面各写各的 */
export const CRUD_PAGINATION = {
  defaultPageSize: 10,
  pageSizeOptions: [10, 20, 50, 100],
  showSizeChanger: true,
};

/**
 * 删除处理器的公共实现:删除 → 刷新列表 → 吞掉异常。
 *
 * `useCrudTable.handleDelete` 与只读页的删除走的是**同一段逻辑**
 * (刷新那一步漏了页面就不会更新,异常不吞掉会变成未处理的 rejection),
 * 所以必须只有一份实现。
 *
 * @param remove 删除接口(入参是 id 数组)
 * @param reload 刷新列表的回调
 * @returns 绑定到操作列 `onDelete` 的处理函数
 */
function useDeleteHandlerCore<T extends CrudRecord>(
  remove: (ids: number[]) => Promise<unknown>,
  reload: () => void,
): (record: T) => Promise<void> {
  return useCallback(
    async (record: T) => {
      if (!record.id) return;
      try {
        await remove([record.id]);
        // 成功提示由请求层统一弹(后端信封里的 msg),这里不要再弹一次
        reload();
      } catch {
        // 失败提示也由请求层统一弹,这里只需要把异常消化掉
      }
    },
    [reload, remove],
  );
}

/**
 * 删除处理器:删除 → 刷新列表 → 吞掉异常。
 *
 * ⚠️ `actionRef` **必填** —— 少了它就退化成「删完不刷新表格」:
 * 接口报错了、页面却像没反应,是最难发现的一类 bug。
 *
 * @param remove 删除接口(入参是 id 数组)
 * @param actionRef ProTable 的 actionRef;删除成功后调用它的 reload 刷新列表
 * @returns 绑定到操作列 `onDelete` 的处理函数
 */
export function useDeleteHandler<T extends CrudRecord>(
  remove: (ids: number[]) => Promise<unknown>,
  actionRef: React.RefObject<ActionType | undefined>,
): (record: T) => Promise<void> {
  const reload = useCallback(() => {
    actionRef.current?.reload();
  }, [actionRef]);
  return useDeleteHandlerCore<T>(remove, reload);
}

/**
 * CRUD 状态机:把「弹窗开关 / 编辑对象 / 删除 / 提交」这套逻辑集中到一处。
 *
 * 页面只剩列定义 + service 调用 + 声明式 JSX。
 */
export function useCrudTable<T extends CrudRecord, V>(
  actions: CrudActions<V>,
): CrudTable<T, V> {
  const { create, update, remove } = actions;
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<T | undefined>(undefined);

  /*
    **批量删除**（可选 · issue #472）。

    ⚠️ **默认关闭**：`actions.batch` 不给 ⇒ `enabled` 是 false
      ⇒ **没有多选（`rowSelection` 是 `undefined`）、也没有「批量删除」按钮**
      ⇒ 共享脚手架的既有使用者（系统管理模块那些页面）**行为一个字都没变**。
  */
  const batch = useCrudBatchDelete({
    enabled: actions.batch != null,
    remove,
    deletePerm: actions.batch?.deletePerm ?? '',
    entityName: actions.batch?.entityName ?? '',
    actionRef,
    reload: actions.reload,
    onDeleted: actions.batch?.onDeleted,
  });

  // 刷新:默认刷 ProTable;页面自带数据源(甘特)就用自己的
  const reload = useCallback(() => {
    if (actions.reload) {
      actions.reload();
      return;
    }
    actionRef.current?.reload();
  }, [actions.reload]);

  const openCreate = useCallback(() => {
    setEditing(undefined);
    setModalOpen(true);
  }, []);

  const openEdit = useCallback((record: T) => {
    setEditing(record);
    setModalOpen(true);
  }, []);

  const closeModal = useCallback((open: boolean) => {
    setModalOpen(open);
  }, []);

  // 删除走共享的 useDeleteHandler —— 只有一份实现
  const handleDelete = useDeleteHandlerCore<T>(remove, reload);

  const handleSubmit = useCallback(
    async (values: V) => {
      try {
        if (editing?.id) {
          await update(editing.id, values);
        } else {
          await create(values);
        }
        reload();
        return true;
      } catch {
        // 失败提示由请求层统一弹;返回 false 让弹窗保持打开
        return false;
      }
    },
    [create, editing, reload, update],
  );

  return {
    actionRef,
    modalOpen,
    editing,
    openCreate,
    openEdit,
    closeModal,
    handleDelete,
    handleSubmit,
    // ⚠️ **默认是 `undefined` / `null`** ⇒ 没启用批量删除的页面不受影响
    rowSelection: batch.rowSelection,
    batchDeleteButton: batch.batchDeleteButton,
  };
}

/* -------------------------------------------------------------------------- */
/* 批量删除（可选能力 · issue #472）                                          */
/* -------------------------------------------------------------------------- */

/**
 * **多选配置**（传给 ProTable 的 `rowSelection`）。
 *
 * ⚠️ 只有**调用了 `useCrudBatchDelete`** 的页面才有这个东西
 *    ⇒ 系统管理模块那些页面**一行都不用改**、行为一模一样。
 */
export type CrudRowSelection = Exclude<
  NonNullable<ProTableProps<CrudRecord, CrudRecord>['rowSelection']>,
  false
>;

/** `useCrudBatchDelete` 的入参 */
export interface CrudBatchDeleteOptions extends CrudBatchOptions {
  /**
   * 删除接口（入参是 **id 数组**）。
   *
   * ⚠️ 后端的批量删除端点收的是**裸数组**（不是 `{ ids }`）
   *    ⇒ 现有的 `deleteTasks(ids)` / `deleteMilestones(ids)` … 形状正好对得上
   *    ⇒ 纯前端就能做，**不用改后端**。
   */
  remove: (ids: number[]) => Promise<unknown>;
  /** ProTable 的 actionRef（刷新 + 分页回退要用它） */
  actionRef: React.RefObject<ActionType | undefined>;
  /**
   * 刷新回调（可选）。
   *
   * ⚠️ **本地切片的列表要传自己的刷新**（数据源变了 ⇒ 重新取全量），
   *    与 `useCrudTable` 的 `reload` 同一个口径。
   *    不传就刷 ProTable（`actionRef.reload()`）。
   */
  reload?: () => void;
  /** 「批量删除」按钮的 `data-testid`（可选）—— e2e / 组件测试按它找按钮 */
  testId?: string;
  /**
   * **要不要启用**（可选，默认 `true`）。
   *
   * ⚠️ `false` ⇒ **没有多选、也没有按钮** ⇒ 这就是「默认关闭」的实现。
   */
  enabled?: boolean;
}

/** `useCrudBatchDelete` 的返回值 */
export interface CrudBatchDelete {
  /**
   * 传给 ProTable 的 `rowSelection`。
   *
   * ⚠️ **没启用时是 `undefined`** ⇒ ProTable **不渲染勾选框**。
   */
  rowSelection: CrudRowSelection | undefined;
  /** 当前勾选的行 id */
  selectedRowKeys: number[];
  /**
   * 「批量删除」按钮。
   *
   * - **没启用 / 没有 `:delete` 权限 ⇒ `null`**（整个按钮**不渲染**，不是 disabled）
   * - **没勾选任何行 ⇒ `null`**（勾选后才出现）
   */
  batchDeleteButton: React.ReactElement | null;
}

/**
 * **批量删除**（可选能力 · issue #472）。
 *
 * ## 为什么是**可选**的
 *
 * `CrudTable` 是**共享组件**（系统管理模块的 8 个页面也在用）
 * ⇒ 多选与批量删除**默认不启用**
 * ⇒ **不调用这个 hook 的页面，行为一个字都没变**。
 *
 * ## 它做什么
 *
 * 1. 给出 `rowSelection`（表头勾选框 + 行勾选框）；
 * 2. 勾选后给出「批量删除」按钮（**没权限就不渲染**）；
 * 3. 二次确认的**文案里带数量**（与单条删除共用 `deleteConfirmText.ts`）；
 * 4. 删除成功 ⇒ **刷新列表 + 清空勾选 + 分页回到有效页**
 *    （删完最后一条 ⇒ 回到**上一页**，不停在空页上）；
 * 5. 删除失败 ⇒ **不刷新 + 保留勾选**（用户改选后可以直接重试）。
 */
export function useCrudBatchDelete(
  options: CrudBatchDeleteOptions,
): CrudBatchDelete {
  const access = useAccess();
  const {
    remove,
    deletePerm,
    entityName,
    actionRef,
    reload,
    onDeleted,
    testId,
    enabled = true,
  } = options;

  /** 当前勾选的行 id（只留数字 id —— 批量删除要的就是 id 数组） */
  const [selectedRowKeys, setSelectedRowKeys] = useState<number[]>([]);

  const handleSelectionChange = useCallback((keys: React.Key[]) => {
    setSelectedRowKeys(
      keys.filter((key): key is number => typeof key === 'number'),
    );
  }, []);

  const rowSelection = useMemo<CrudRowSelection | undefined>(
    () =>
      // ⚠️ **没启用 ⇒ `undefined`** ⇒ ProTable **连勾选框都不渲染**
      enabled
        ? { selectedRowKeys, onChange: handleSelectionChange }
        : undefined,
    [enabled, handleSelectionChange, selectedRowKeys],
  );

  /** 批量删除本体 */
  const handleBatchDelete = useCallback(async () => {
    const ids = selectedRowKeys;
    if (ids.length === 0) return;

    /*
      ⚠️ **分页信息要在删之前取**（`pageInfo` 是删除前的快照）
      ⇒ 删完之后才知道「新的最后一页是第几页」。
    */
    const pageInfo = actionRef.current?.pageInfo;
    const current = pageInfo?.current ?? 1;
    const pageSize = pageInfo?.pageSize ?? CRUD_PAGINATION.defaultPageSize;
    const total = pageInfo?.total ?? 0;

    try {
      await remove(ids);
    } catch {
      /*
        ⛔ **失败：不刷新列表、保留勾选**（issue #472 的验收标准）
        ⇒ 用户可以改选之后直接重试。
        （失败提示由请求层统一弹，这里只消化异常）
      */
      return;
    }

    /* ---- 成功：清空勾选 + 刷新 + 分页回到有效页 ---- */

    // 勾选清空（两处都要：我们的 state + ProTable 内部的选中行缓存）
    setSelectedRowKeys([]);
    actionRef.current?.clearSelected?.();

    /*
      **分页回到有效页**：删完之后总数少了 ⇒ 最后一页可能变了
      ⇒ 当前页超过新的最后一页 ⇒ 回到新的最后一页
      （典型场景：删完**最后一页的最后一条** ⇒ 回到**上一页**，不停在空页上）。
    */
    const newTotal = Math.max(0, total - ids.length);
    const lastPage = Math.max(1, Math.ceil(newTotal / pageSize));
    const targetPage = Math.min(current, lastPage);
    if (targetPage !== current) {
      actionRef.current?.setPageInfo?.({ current: targetPage });
    }

    if (reload) {
      reload();
    } else {
      actionRef.current?.reload();
    }

    onDeleted?.();
  }, [actionRef, onDeleted, reload, remove, selectedRowKeys]);

  const batchDeleteButton = useMemo(() => {
    // ⚠️ **没启用 ⇒ 不渲染**（默认关闭：共享脚手架的既有页面没有这个能力）
    if (!enabled) return null;
    // ⛔ 没有 `:delete` 权限 ⇒ **整个按钮不渲染**（不是 disabled）
    //    ⚠️ `access` 在没有 Access 上下文时是 `null` ⇒ 兜底成「没权限」
    const canDelete = Boolean(access?.hasPermission?.(deletePerm));
    if (!canDelete) return null;
    // 没勾选 ⇒ 按钮**不出现**（勾选后才出现）
    if (selectedRowKeys.length === 0) return null;

    const count = selectedRowKeys.length;
    return (
      <Popconfirm
        // ⚠️ **要 key**：按钮是放在 ProTable 工具栏的**数组**里的
        //    ⇒ 没有 key React 会告警（“each child in a list should have a unique key”）
        key="crud-batch-delete"
        title={deleteBatchConfirmTitle(entityName, count)}
        description={deleteBatchConfirmContent(entityName, count)}
        okText={DELETE_CONFIRM_OK_TEXT}
        okButtonProps={{ danger: true }}
        cancelText={DELETE_CONFIRM_CANCEL_TEXT}
        onConfirm={handleBatchDelete}
      >
        <Button danger data-testid={testId}>
          批量删除
        </Button>
      </Popconfirm>
    );
  }, [
    access,
    deletePerm,
    enabled,
    entityName,
    handleBatchDelete,
    selectedRowKeys.length,
    testId,
  ]);

  return { rowSelection, selectedRowKeys, batchDeleteButton };
}

/**
 * **额外的操作按钮**（issue #470 的「评论」入口用它）。
 *
 * 为什么要一个插槽而不是让调用方自己拼 `ReactNode[]`：
 * - **hover 底色**要跟「详情 / 编辑 / 删除」一致（issue #417 的口径）⇒
 *   在脚手架里渲染就一定一致；
 * - **权限门控**也在脚手架里（没有权限 ⇒ 整个按钮**不渲染**）。
 */
export interface CrudExtraAction<T> {
  /** 按钮文案（如「评论」） */
  label: string;
  /** 权限码（没有这个码 ⇒ 按钮不渲染） */
  perm: string;
  /** 点击回调 */
  onClick: (record: T) => void;
  /** e2e 用的测试标记（可选） */
  testId?: string;
}

/** 操作列里与「有没有编辑入口」无关的部分 */
export interface CrudColumnCommon<T> {
  /** 点「删除」(二次确认后触发) */
  onDelete: (record: T) => void | Promise<void>;
  /** 删除按钮的权限码 */
  deletePerm: string;
  /** 实体中文名,用于删除二次确认的文案 */
  entityName: string;
  /**
   * 点「详情」(只读入口,issue #359)。
   *
   * ⚠️ **可选**：不给就**不渲染**「详情」按钮(别的模块还是老样子)。
   *    给了就必须**成对**给 `detailPerm` —— 缺一个都不渲染(见 `useCrudColumns`)。
   */
  onDetail?: (record: T) => void;
  /**
   * 「详情」按钮的权限码。
   *
   * ⚠️ **只读入口也要门控**：没有权限就别给人一个点不开的按钮。
   *    但**不许为此新造权限码** —— 用**已有的**查询权限
   *    (如 `module_pm_project:pm_task:query`)。
   */
  detailPerm?: string;
  /**
   * 删除二次确认的**内容**（可选 · issue #417）。
   *
   * ⚠️ **不给就没有内容**（只有标题）—— 老页面维持原样。
   *    给了就调 `deleteConfirmContent` 拿到**逐字一致**的那句
   *    ⇒ 列表与甘特（`modal.confirm`）说的是同一句话。
   */
  deleteContent?: (record: T) => string;
  /**
   * **额外的操作按钮**（可选 · issue #470 的「评论」入口）。
   *
   * ⚠️ 渲染在「详情 / 编辑」**之后**、「删除」**之前**
   *    ⇒ 写操作仍然聚在右边。
   * ⚠️ 权限门控在**脚手架里**（没有 `perm` ⇒ 按钮**不渲染**，不是 disabled）
   *    ⇒ 与「详情」入口同一个口径。
   */
  extraActions?: CrudExtraAction<T>[];
}

/** 有编辑入口的形态:`onEdit` 与 `editPerm` **必须成对**出现 */
export interface CrudColumnEditOptions<T> {
  /**
   * 点「编辑」。
   *
   * 与 `editPerm` **必须同时给** —— 只给 `onEdit` 编译不过(见 `CrudColumnOptions`)。
   */
  onEdit: (record: T) => void;
  /** 编辑按钮的权限码。与 `onEdit` 必须成对出现 */
  editPerm: string;
}

/** 只读形态:不渲染「编辑」按钮(只剩删除按钮) */
export interface CrudColumnReadOnlyOptions {
  /** 只读形态:不渲染「编辑」按钮 */
  onEdit?: never;
  /** 只读形态:不渲染「编辑」按钮 */
  editPerm?: never;
}

/**
 * useCrudColumns 的入参 —— **联合类型**,`onEdit` 与 `editPerm` 要么同时给、
 * 要么同时不给。
 *
 * 为什么要做成联合类型而不是两个可选属性:可选属性会把
 * 「忘了传 `editPerm`」从**编译错误**变成**静默少一个「编辑」按钮** ——
 * 而权限码写错恰恰是脚手架注释里警告的「最难发现的一类 bug」。
 * 联合类型把这个坑挪回编译期:
 *
 * - `onEdit` + `editPerm` ⇒ 渲染「编辑」按钮
 * - 两个都不给 ⇒ 不渲染「编辑」按钮(只读页,如日志管理)
 * - 只给一个 ⇒ **编译报错**
 *
 * 只读页(如日志管理)没有编辑入口,但删除按钮的权限门控必须与其它模块
 * 走同一份实现 —— 所以这里加一个分支,而不是让页面另抄一份。
 */
export type CrudColumnOptions<T> =
  | (CrudColumnCommon<T> & CrudColumnEditOptions<T>)
  | (CrudColumnCommon<T> & CrudColumnReadOnlyOptions);

/**
 * 标准的「操作」列:编辑按钮 + 删除按钮(删除包在 Popconfirm 里)。
 *
 * 两个按钮都按权限码门控 —— 权限码写错会**静默禁用**按钮,是最难发现的一类 bug,
 * 所以这段必须只有一份实现。
 *
 * `onEdit` / `editPerm` 都不给时**不渲染「编辑」按钮** —— 只读页(只有删除)走同一份实现,
 * 页面不用再抄一遍权限门控;只给一个则在**编译期**就报错。
 *
 * ## 为什么 `fixed: 'right'`
 *
 * 列一多就要横向滚 ⇒ 操作列(编辑/删除)会被滚出屏幕 ⇒ 用户得先滚回去才能改一行。
 * ⇒ 把它**钉在右边**:表格横滚时它一直���着。
 *
 * ⚠️ antd 的 `fixed` 列**必须配 `scroll.x`** 才有粘性效果
 *    （没配的话只是普通的列,还会报 warning）
 *    ⇒ 用到本列的每个 `ProTable` 都要设 `scroll={{ x: 'max-content' }}`。
 */
export function useCrudColumns<T>(
  options: CrudColumnOptions<T>,
): ProColumns<T>[] {
  // 内部要读 access 做权限门控,所以这是一个 hook —— 名字必须以 use 开头
  // (Rules of Hooks 的命名约定,biome 的 useHookAtTopLevel 规则也是这么判的)
  const access = useAccess();
  const { onEdit, onDelete, editPerm, deletePerm, entityName } = options;
  const { onDetail, detailPerm, deleteContent } = options;
  const { extraActions } = options;

  /**
   * **链接按钮的 hover 底色**（issue #417）。
   *
   * ⚠️ antd v6 的链接按钮 hover **默认没有底色**（`linkHoverBg` 默认
   *    `transparent`）⇒ 甘特的操作按钮若照抄,两边 hover 时观感一致,
   *    但**都不满足「hover 有浅色底」** ⇒ 这里给两者**同一个**浅色底
   *    ⇒ 甘特与列表**逐项一致**（e2e 用 computed style 钉住）。
   *
   * ⚠️ 改的是 antd 按钮自己的 CSS 变量（`--ant-btn-bg-color-hover`）
   *    ⇒ 不碰 antd 的内部类名与优先级 ⇒ 亮/暗主题都跟着 token 走。
   *
   * ⚠️ **不用 `colorFillTertiary`** —— 那是「表单控件灰底」那个 token
   *    （issue #322）⇒ `scripts/e2e/form-control-variant.static.cjs` 守着它。
   */
  const { token } = theme.useToken();
  const linkHoverStyle = useMemo(
    () =>
      ({
        '--ant-btn-bg-color-hover': token.colorPrimaryBg,
      }) as React.CSSProperties,
    [token.colorPrimaryBg],
  );
  /**
   * **危险按钮**的 hover 底色（浅红底）—— 与甘特的删除按钮同一个值。
   */
  const dangerLinkHoverStyle = useMemo(
    () =>
      ({
        '--ant-btn-bg-color-hover': token.colorErrorBg,
      }) as React.CSSProperties,
    [token.colorErrorBg],
  );

  /*
    「详情」按钮(只读入口,issue #359)。

    ⚠️ **缺一不渲染**(`onDetail` 与 `detailPerm` 必须成对)—— 与「编辑」同一个口径:
      忘了给权限码就**静默少一个按钮**,是最难发现的一类 bug ⇒ 宁可不渲染。
    ⚠️ **没有权限就整个不渲染**(不是 disabled):「详情」是**只读**入口,
      没有它只是少看一个抽屉 ⇒ 不给人一个点不开的按钮。
      (「编辑 / 删除」不一样:它们是写操作入口,惯例是**禁用**而不是消失。)
  */
  const detailHandler = onDetail;
  const detailPermission = detailPerm;
  const hasDetail = detailHandler != null && detailPermission != null;

  /*
    **额外的操作按钮**（issue #470 的「评论」入口）。

    ⚠️ **没有权限就整个不渲染**（与「详情」同一个口径）
      —— 写操作的入口（编辑 / 删除）是**禁用**，只读入口（详情 / 评论）是**消失**
      ⇒ 「评论」是只读入口（只是打开一个面板）⇒ 消失。
  */
  const renderedExtraActions = (extraActions ?? []).filter((action) =>
    access.hasPermission(action.perm),
  );

  return [
    {
      title: '操作',
      valueType: 'option',
      // ⚠️ **有「详情」时留宽一点**(三个按钮:详情 / 编辑 / 删除)
      //    —— 没给详情入口的模块还是老宽度(别把别的模块的列宽带走)
      // ⚠️ 额外的操作按钮（issue #470 的「评论」）再各加一格
      width: (hasDetail ? 200 : 160) + renderedExtraActions.length * 40,
      // ⚠️ 钉在右边(见上面的注释)。页面若改了这一列的宽度,
      //    记得也留够宽度,否则按钮会被挤掉。
      fixed: 'right',
      render: (_, record) => [
        // 「详情」在「编辑」**左边**(只读入口在前,写操作在后)
        ...(detailHandler &&
        detailPermission &&
        access.hasPermission(detailPermission)
          ? [
              <Button
                key="detail"
                type="link"
                size="small"
                style={linkHoverStyle}
                onClick={() => detailHandler(record)}
              >
                详情
              </Button>,
            ]
          : []),
        // 类型上已保证 onEdit / editPerm 成对(见 CrudColumnOptions),
        // 这里再兜一层:万一有人用 as 绕过类型,缺一也不渲染(只读页)
        ...(onEdit && editPerm
          ? [
              <Button
                key="edit"
                type="link"
                size="small"
                style={linkHoverStyle}
                disabled={!access.hasPermission(editPerm)}
                onClick={() => onEdit(record)}
              >
                编辑
              </Button>,
            ]
          : []),
        // 额外的操作按钮（issue #470 的「评论」）—— 在写操作之前
        ...renderedExtraActions.map((action) => (
          <Button
            key={`extra-${action.label}`}
            type="link"
            size="small"
            style={linkHoverStyle}
            data-testid={action.testId}
            onClick={() => action.onClick(record)}
          >
            {action.label}
          </Button>
        )),
        /*
          删除二次确认：**文案与按钮语义**由 `deleteConfirmText.ts` 统一
          （issue #417）⇒ 列表（Popconfirm）与甘特（modal.confirm）逐字一致。
        */
        <Popconfirm
          key="delete"
          title={deleteConfirmTitle(entityName)}
          description={deleteContent?.(record)}
          okText={DELETE_CONFIRM_OK_TEXT}
          okButtonProps={{ danger: true }}
          cancelText={DELETE_CONFIRM_CANCEL_TEXT}
          onConfirm={() => onDelete(record)}
          disabled={!access.hasPermission(deletePerm)}
        >
          <Button
            type="link"
            size="small"
            danger
            style={dangerLinkHoverStyle}
            disabled={!access.hasPermission(deletePerm)}
          >
            删除
          </Button>
        </Popconfirm>,
      ],
    },
  ];
}
