import { ReloadOutlined } from '@ant-design/icons';
import { useAccess } from '@umijs/max';
import { Alert, Button, Descriptions, Drawer } from 'antd';
import type { DescriptionsProps } from 'antd';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { CommentsPanel } from '@/components/pm/comment/CommentsPanel';
import type { CommentTargetTypeCode } from '@/components/pm/comment/CommentsPanel';
import { PM_COMMENT_PERMS } from '@/components/pm/comment/commentPerms';

/**
 * **只读详情抽屉的公共骨架**（issue #433）。
 *
 * ## 为什么抽出来
 *
 * 里程碑 / 风险 / 项目三个抽屉的**口径一字不差**（照 `../task/TaskDetailDrawer.tsx`）：
 *
 * 1. **只读** —— 只有 `Descriptions`（纯展示）⇒ **可编辑控件数 = 0**
 *    （它**不是**第二个编辑弹窗；要改就去点「编辑」）；
 * 2. **数据来自列表行** —— **打开时不请求** detail 接口
 *    ⇒ 看到的是所在视图取数时的那一份（可能不是最新）
 *    ⇒ 顶部**显式标注「数据来自当前视图快照」**（不静默给旧数据）；
 * 3. **「刷新」按钮按 `detail` 权限门控** —— 权限码就是**后端 detail 接口要的那个码**
 *    ⇒ **没权限 ⇒ 按钮根本不渲染**（不是 disabled）
 *    ⇒ 抽屉其余功能**完全不受影响** ⇒ **不会出现「点了就报错」**；
 * 4. **点「刷新」只更新抽屉** ⇒ **不刷新列表**（列表各有自己的数据源）；
 * 5. 刷新失败 ⇒ 抽屉里给一条**错误 `Alert`** ⇒ **其余内容仍可看**
 *    （不把整个抽屉变成错误页）。
 *
 * ⚠️ **三个域各有自己的抽屉**（`MilestoneDetailDrawer` / `RiskDetailDrawer` /
 *    `ProjectDetailDrawer`）—— 它们只负责**字段清单**（各自 `xxxOut` 的字段）
 *    ⇒ 口径（上面五条）在这里**只有一份实现** ⇒ 三个域不会各自漂走。
 */

/** 抽屉里那次「刷新」的结果（**只更新抽屉**，不刷列表） */
interface RefreshState {
  /** 这一份结果对应哪一条（换一条 ⇒ 结果作废） */
  id: number;
  /** 刷新回来的最新数据（失败时没有） */
  data?: unknown;
  /** 失败原因（成功时没有） */
  error?: string;
}

/** 抽屉的 props（泛型：`T` 是那一行的形状） */
export interface DetailDrawerProps<T> {
  /** 抽屉是否打开 */
  open: boolean;
  /** 抽屉标题（如「里程碑详情」） */
  title: string;
  /** 抽屉里的数据（**列表行** ⇒ 打开时不请求详情接口） */
  record?: T;
  /** 关抽屉 */
  onClose: () => void;
  /**
   * 「刷新」按钮要的权限码。
   *
   * ⚠️ **不是新造的码** —— 后端 detail 接口要的就是它
   *    （例：里程碑 `module_pm_project:pm_milestone:detail`）。
   */
  detailPermission: string;
  /** 刷新：请求 detail 接口（**返回最新的一行**；没有数据就返回 `undefined`） */
  refresh: (id: number) => Promise<unknown>;
  /** 展示的字段（按各自的 `xxxOut` 生成） */
  buildItems: (row: T | undefined) => DescriptionsProps['items'];
  /** 抽屉的 `data-testid` 前缀（如 `milestone-detail`） */
  testIdPrefix: string;
  /** 实体中文名（错误提示与说明文案用） */
  entityName: string;
  /**
   * 抽屉标题栏右侧的**附加内容**（如 issue #493 的「评论」入口）。
   *
   * ⚠️ 抽屉**依然是只读的**（这里只是加一个**入口按钮**，不是可编辑控件）。
   */
  extra?: React.ReactNode;
  /**
   * ⭐ **抽屉内嵌的评论**（issue #591）—— 里程碑 / 风险照任务那样把评论**并进抽屉**。
   *
   * - 布局与 `TaskDetailDrawer` **完全一致**：上半详情（自己可滚）·
   *   中评论列表（自己滚）· 下固定输入框；
   * - ⛔ **不传 ⇒ 抽屉里没有评论**（项目抽屉就是这种）。
   */
  comments?: {
    /** 评论的目标类型（白名单里的：task / milestone / risk） */
    targetTypeCode: CommentTargetTypeCode;
    /** 评论的目标 id（**跟抽屉里那一条**走 ⇒ 换一条就重新取数） */
    targetId?: number | null;
    /** 测试 id 前缀（里程碑 / 风险各自的） */
    testIdPrefix?: string;
  };
}

/**
 * 只读详情抽屉的公共骨架。
 *
 * @param props `record` 是**列表行**（打开时不请求详情接口）
 */
export function DetailDrawer<T extends { id?: number | null }>({
  open,
  title,
  record,
  onClose,
  detailPermission,
  refresh,
  buildItems,
  testIdPrefix,
  entityName,
  extra,
  comments,
}: DetailDrawerProps<T>): React.ReactElement {
  const access = useAccess();

  /**
   * 「刷新」按钮**只给**有 `…:detail` 权限的角色。
   *
   * ⚠️ **没权限 ⇒ 按钮不渲染**（不是 disabled）
   *    ⇒ 抽屉其余功能**完全不受影响** ⇒ **不会出现「点了就报错」**。
   */
  const canRefresh = access.hasPermission(detailPermission);

  /**
   * ⭐ **能不能看评论**（issue #591）——
   *
   * ⚠️ 以前「评论」是抽屉里的**独立入口按钮** ⇒ 按 `…:query` 门控
   * ⇒ ⇒ 现在评论**并进抽屉** ⇒ ⇒ 那一层门控搬到这里
   * ⇒ ⇒ **没有 `…:query` 权限 ⇒ 抽屉里根本不渲染评论那一段**
   * （不是渲染一个空壳）。
   */
  const canQueryComments = access.hasPermission(PM_COMMENT_PERMS.query);

  /** 抽屉正在刷的那一条（没有就是没在刷） */
  const [refreshing, setRefreshing] = useState(false);

  /** 上一次「刷新」的结果（**只更新抽屉**） */
  const [refreshed, setRefreshed] = useState<RefreshState | undefined>(
    undefined,
  );

  /**
   * 换一条（或者关掉再打开）⇒ **丢掉上一条的刷新结果**。
   *
   * ⚠️ 不这样做 ⇒ 刷新过 A ⇒ 关掉 ⇒ 再打开 A ⇒ 还会看到 A 那次的
   *    「已按最新数据刷新」⇒ 用户以为这一次也刷新过了。
   */
  useEffect(() => {
    setRefreshed(undefined);
  }, [record?.id]);

  /** 这次刷新对应的那一条的结果（换了一条 ⇒ 结果作废） */
  const refreshState =
    refreshed && refreshed.id === record?.id ? refreshed : undefined;

  /** 抽屉里显示的那一行：刷新过就用最新的，否则用传进来的那一行 */
  const row = (refreshState?.data ?? record) as T | undefined;

  /**
   * 点「刷新」⇒ 请求 detail 接口 ⇒ 用返回的数据替换抽屉里那一行。
   *
   * ⚠️ **只更新抽屉** ⇒ 列表仍是自己取数时的那一份。
   * ⚠️ **失败不抛** ⇒ 抽屉里给一条错误提示，其余内容**仍可看**。
   */
  const handleRefresh = useCallback(async () => {
    const id = record?.id;
    if (id == null || refreshing) return;
    setRefreshing(true);
    try {
      const fresh = await refresh(id);
      if (!fresh) {
        setRefreshed({ id, error: `后端没有返回${entityName}数据` });
        return;
      }
      setRefreshed({ id, data: fresh });
    } catch (error) {
      setRefreshed({
        id,
        error:
          error instanceof Error && error.message
            ? error.message
            : '刷新失败（未知错误）',
      });
    } finally {
      setRefreshing(false);
    }
  }, [entityName, record?.id, refresh, refreshing]);

  return (
    <Drawer
      title={title}
      open={open}
      onClose={onClose}
      width={560}
      destroyOnHidden
      extra={extra}
      /*
        ⚠️ **body 不许自己滚**（issue #591）——
        里面有评论时（里程碑 / 风险）结构是「详情（上）· 评论（中，自己滚）· 输入框（下，固定）」
        ⇒ ⇒ 滚动条**只在评论列表里** ⇒ ⇒ body 必须 `overflow: hidden`（否则两条滚动条）。
        ⚠️ **没有评论时**（项目抽屉）⇒ 保持原来的普通布局（**不**多一条滚动条）。
      */
      styles={
        comments
          ? { body: { padding: 12, overflow: 'hidden', display: 'flex' } }
          : undefined
      }
    >
      <div
        data-testid={`${testIdPrefix}-drawer`}
        style={
          comments
            ? {
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                minHeight: 0,
                flex: 1,
              }
            : undefined
        }
      >
        {/*
          ⚠️ **数据来自当前视图快照**（打开时不请求 detail 接口的代价）：
          ⇒ 可能不是最新 ⇒ **显式标注**，不静默给旧数据。
          ⇒ 刷新过之后改成「已按最新数据刷新」—— 但**只更新抽屉**。
        */}
        <div
          style={{
            marginBottom: 16,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
          }}
        >
          <Alert
            type="info"
            showIcon
            message={
              refreshState?.data
                ? '已按最新数据刷新'
                : '数据来自当前视图快照'
            }
            description={
              refreshState?.data
                ? `这一条已按后端返回的最新数据刷新；列表仍是它自己取数时的那一份（没有跟着刷新）。要改请点「编辑」。`
                : `抽屉不请求${entityName}详情接口，看到的是所在视图取数时的那一份数据（可能不是最新）。要改请点「编辑」。`
            }
            style={{ flex: 1 }}
          />
          {/* ⚠️ **「刷新」按钮按权限显示** ⇒ 没权限的角色**看不到**它。 */}
          {canRefresh && record?.id != null ? (
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={refreshing}
              onClick={handleRefresh}
              data-testid={`${testIdPrefix}-refresh`}
            >
              刷新
            </Button>
          ) : null}
        </div>
        {/*
          ⚠️ **刷新失败 ⇒ 抽屉里给一条错误提示**，**其余内容仍可看**
          （不把整个抽屉变成错误页）。
        */}
        {refreshState?.error ? (
          <Alert
            type="error"
            showIcon
            message="刷新失败"
            description={refreshState.error}
            style={{ marginBottom: 16 }}
            data-testid={`${testIdPrefix}-refresh-error`}
          />
        ) : null}
        {/*
          ⚠️ **只读**：这里只有 `Descriptions`（纯展示）⇒ 没有任何可编辑控件。
          ⭐ **issue #591**：有评论时 ⇒ 详情区**自己可滚**（`maxHeight: 40%`）
          ⇒ ⇒ 详情很长也看得完 ⇒ ⇒ 不会把评论区挤没。
        */}
        <div
          data-testid={`${testIdPrefix}-details`}
          style={
            comments
              ? {
                  flex: '0 1 auto',
                  maxHeight: '40%',
                  overflow: 'auto',
                  minHeight: 0,
                }
              : undefined
          }
        >
          <Descriptions
            size="small"
            column={1}
            items={buildItems(row)}
            data-testid={`${testIdPrefix}-descriptions`}
          />
        </div>
        {/*
          ⭐ **评论并进抽屉**（issue #591）——
          里程碑 / 风险照任务那样：详情在上 · 评论列表自己滚 · **输入框固定底部**。
          ⛔ **没有 `…:query` 权限 ⇒ 整段不渲染**（面板自己判）。
        */}
        {comments && canQueryComments ? (
          <div
            data-testid={`${testIdPrefix}-comments`}
            style={{
              flex: '1 1 auto',
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              marginTop: 16,
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
              评论
            </div>
            <CommentsPanel
              embedded
              fill
              targetTypeCode={comments.targetTypeCode}
              targetId={comments.targetId ?? null}
              testIdPrefix={comments.testIdPrefix}
            />
          </div>
        ) : null}
      </div>
    </Drawer>
  );
}

export default DetailDrawer;
