import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { Button, Popconfirm, theme } from 'antd';
import type React from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  DELETE_CONFIRM_CANCEL_TEXT,
  DELETE_CONFIRM_OK_TEXT,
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
  };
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

  return [
    {
      title: '操作',
      valueType: 'option',
      // ⚠️ **有「详情」时留宽一点**(三个按钮:详情 / 编辑 / 删除)
      //    —— 没给详情入口的模块还是老宽度(别把别的模块的列宽带走)
      width: hasDetail ? 200 : 160,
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
