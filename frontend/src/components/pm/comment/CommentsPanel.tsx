import { Drawer } from 'antd';
import { CommentEditor } from './CommentEditor';
import { CommentList } from './CommentList';
import { PM_COMMENT_PERMS } from './commentPerms';
import { useCommentPanel } from './useCommentPanel';
import './CommentsPanel.css';

/**
 * **评论面板**（通用）—— issue #470（任务评论）泛化而来，issue #493 扩到 5 类目标，
 * issue #564 改成**卡片式 + 嵌套回复**。
 *
 * ## 为什么是**独立面板**而不是详情抽屉的一个页签
 *
 * ⚠️ **`TaskDetailDrawer` 保持严格只读**（issue #359 的既定口径，测试里钉着
 *    「输入框数为 0」）⇒ ⇒ 评论**不做进抽屉** ⇒ ⇒ 这里是**另一个抽屉**。
 *    ⛔ 不许把输入框塞进 `TaskDetailDrawer`（那条断言一个字都不许动）。
 *
 * ## 泛化（issue #493）
 *
 * 组件**不再依赖 task 对象** ⇒ props 是 `{ open, targetTypeCode, targetId, onClose }`
 * ⇒ ⇒ 同一个实现服务 5 类目标（task / milestone / project / risk / meeting）
 * ⇒ ⇒ **任务侧行为一个字没变**（任务那边只是把 `task.id` 传成 `targetId`）。
 *
 * ## 目标类型**白名单**（⛔ 别的值不发请求）
 *
 * 后端字典 `module_pm_comment_target_type` 只有五类 ⇒ ⇒ 前端也只认这五类
 * ⇒ ⇒ 传其它值 ⇒ **不发任何请求**（不查列表、不发创建）—— 防止误查。
 *
 * ## 权限门控（issue #470 的验收标准，#493 沿用）
 *
 * | 能力 | 权限码 | 没有时 |
 * | ---- | ------ | ------ |
 * | 看评论 | `module_pm_comment:pm_comment:query` | 入口按钮不渲染 |
 * | 发评论 | `module_pm_comment:pm_comment:create` | **不渲染输入框**（只读列表） |
 * | 改评论 | `module_pm_comment:pm_comment:update` | 「编辑」按钮不渲染 |
 * | 删评论 | `module_pm_comment:pm_comment:delete` | 「删除」按钮不渲染 |
 *
 * ⚠️ 「编辑 / 删除」还要**是自己的评论**（`created_id === 当前用户 id`）
 *    ⇒ **别人的评论一律只读**（没有那两个按钮）。
 *    ⇒ 「回复」也要 `create` 权限（**没有 create ⇒ 连回复都不给**）。
 *
 * ## 评论列表**不分页**
 *
 * 后端 `list` 虽分页，但按 `target_id` 过滤后量很小 ⇒ **一次全取**
 * ⇒ ⇒ 面板里**没有翻页控件**（这是明确口径，不是漏了）。
 *
 * ## 卡片式 + 嵌套回复（issue #564）
 *
 * - **一条评论 = 一张卡片**（头像 · 姓名 · 时间 · 内容 · 底部操作行）⇒ 见 `./CommentCard`；
 * - **回复**：点「回复」⇒ 就地展开输入框 ⇒ 发送时 `parent_id` = 该条评论的 id
 *   ⇒ ⇒ 子回复**缩进**显示（每层 24px）；
 * - ⭐ **孤儿回复**：父评论被**软删** ⇒ 子回复**照样返回**（`parent_id` 指向不存在的 id）
 *   ⇒ ⇒ 前端**当根显示**（**不丢数据**、**不崩**）⇒ 组树见 `./commentThread`。
 *
 * ## @ 的人怎么选
 *
 * 复用**项目编辑弹窗「负责人」那套** `listUsers({ name: keyword })` 远程搜索
 * ⇒ ⇒ **不另写一个用户搜索**。
 *
 * ## mentions 的形状
 *
 * ⛔ **绝不发数组** ⇒ 一律经 `toMentionsPayload` 转成 `{"user_ids": [...]}`（见
 *    `./mentionShape`）—— 发数组后端 pydantic 直接 422。
 *
 * ## ⛔ 不显示 AI 相关字段
 *
 * `ai_summary` / `ai_action_items` 是 PRD §6.6 的 AI 能力（留 v3.3）
 * ⇒ ⇒ 这里**一个都不渲染**（也不留占位）。
 *
 * ## 这个文件为什么这么短（issue #564）
 *
 * - **权限码** ⇒ `./commentPerms`（`useCommentPanel` 也要用 ⇒ 不做循环依赖）；
 * - **逻辑**（状态 + 取数 + 增删改 + 回复）⇒ `./useCommentPanel`；
 * - **列表** ⇒ `./CommentList` · **卡片** ⇒ `./CommentCard` · **输入区** ⇒ `./CommentEditor`。
 *
 * ⇒ ⇒ 每个文件都短 ⇒ ⇒ react-doctor 的 `no-giant-component` 不报警。
 */

/** 权限码（后端 `module_pm_comment` 的按钮权限，与 controller 里的逐字一致） */
export { PM_COMMENT_PERMS };

/**
 * **允许的目标类型**（issue #591：只留 **3 类**）。
 *
 * ⛔ **从 5 类收窄到 3 类**（人 2026-12-24 原话：「评论只做 任务，里程碑，风险 三个维度，
 *    不用做项目的评论」）⇒ ⇒ `project` 与 `meeting` **不再支持**
 *    ⇒ ⇒ 传它们 ⇒ **一个请求都不发**（组件不渲染内容）。
 * ⛔ **后端已有数据不动**（本仓纯前端 ⇒ 只是不再展示入口）。
 */
export const COMMENT_TARGET_TYPES = ['task', 'milestone', 'risk'] as const;

/** 目标类型（白名单里的五个之一） */
export type CommentTargetTypeCode = (typeof COMMENT_TARGET_TYPES)[number];

/**
 * 这个目标类型**受支持**吗（白名单判定）。
 *
 * @param value 传进来的 `target_type_code`
 */
export function isSupportedTargetType(
  value: string | null | undefined,
): value is CommentTargetTypeCode {
  return (
    typeof value === 'string' &&
    (COMMENT_TARGET_TYPES as readonly string[]).includes(value)
  );
}

/** 面板的 props */
export interface CommentsPanelProps {
  /**
   * 抽屉是否打开。
   *
   * ⚠️ **内嵌形态（`embedded`）不传这个** ⇒ 不套抽屉，直接在页签里显示。
   */
  open?: boolean;
  /**
   * 目标类型（**白名单里的五类之一**）。
   *
   * ⛔ 传别的值 ⇒ **不发任何请求**（组件不渲染内容）。
   */
  targetTypeCode: string;
  /** 目标 id（多态，无 FK） */
  targetId?: number | null;
  /** 关面板（抽屉形态用） */
  onClose?: () => void;
  /** 抽屉标题（默认「评论」） */
  title?: React.ReactNode;
  /**
   * **内嵌形态**（页签里用）—— 不套抽屉，直接渲染面板内容。
   *
   * ⚠️ 内嵌形态下 `open` / `onClose` **无意义**（页面自己管显隐）。
   */
  embedded?: boolean;
  /**
   * ⭐ **填满高度**（issue #584）—— 面板自己是**纵向 flex**：
   *   - **评论列表自己滚**（`flex: 1` + `overflow: auto`）；
   *   - **输入框固定在底部**（不随列表滚走）。
   *
   * ⛔ 只在**内嵌形态**下有意义（抽屉形态外面本来就套着抽屉）。
   */
  fill?: boolean;
  /**
   * **测试 id 的前缀**（默认空串）。
   *
   * ⭐ **为什么有它**：任务侧（issue #470）的**既有 e2e 脚本**
   *   （`frontend/e2e/pm-task-comments.spec.ts`）靠 `task-comments-panel` /
   *   `task-comment-item` 这些 id 定位 ⇒ ⇒ 任务侧传 `testIdPrefix="task"`
   *   ⇒ ⇒ **既有 e2e 脚本一个字不用改**（泛化**不改变**任务侧行为）。
   *
   * - 不传 ⇒ `comments-panel` / `comment-item` / `comment-send` …
   * - 传 `'task'` ⇒ `task-comments-panel` / `task-comment-item` …
   */
  testIdPrefix?: string;
}

/**
 * **评论面板**（通用）。
 *
 * - 抽屉形态（默认）：`open` + `onClose` ⇒ 另一个抽屉（⛔ 不塞进详情抽屉）。
 * - 内嵌形态（`embedded`）：直接渲染内容（项目详情页的「评论」页签用）。
 *
 * @param props `targetTypeCode` 目标类型 · `targetId` 目标 id · `open` / `onClose` 抽屉形态 · `embedded` 内嵌形态
 */
/**
 * ⭐ `fill`（issue #584）时用的**样式** —— 提到模块作用域
 * （react-doctor 的 `prefer-module-scope-static-value`：它不依赖任何 state
 * ⇒ ⇒ 不该每次渲染都重建一份）。
 */
const FILL_STYLE = {
  flex: '1 1 auto',
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
} as const;

export function CommentsPanel({
  open,
  targetTypeCode,
  targetId,
  onClose,
  title = '评论',
  embedded = false,
  fill = false,
  testIdPrefix = '',
}: CommentsPanelProps): React.ReactElement | null {
  // ⛔ **白名单**：不受支持的目标类型 ⇒ 一个请求都不发（连面板都不渲染）
  if (!isSupportedTargetType(targetTypeCode)) return null;

  /**
   * 面板「活着」的标志（决定要不要取数）。
   *
   * ⚠️ 抽屉形态：**没打开就不取数**（issue #470 的既有行为，一个字没变）；
   *    内嵌形态：一直活着（页签里的面板）。
   */
  const active = embedded ? true : open === true;

  /** 测试 id 前缀（带连字符；不传 ⇒ 空串） */
  const tp = testIdPrefix ? `${testIdPrefix}-` : '';

  const body = (
    <CommentsPanelBody
      active={active}
      targetTypeCode={targetTypeCode}
      targetId={targetId ?? null}
      testIdPrefix={testIdPrefix}
      fill={fill}
    />
  );

  if (embedded) {
    // ⭐ `fill`（issue #584）：把高度**一路传下去** ⇒ 列表能拿到可算的高度
    return (
      <div
        data-testid={`${tp}comments-panel-embedded`}
        style={fill ? FILL_STYLE : undefined}
      >
        <div
          data-testid={`${tp}comments-panel`}
          style={fill ? FILL_STYLE : undefined}
        >
          {body}
        </div>
      </div>
    );
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={520}
      title={title}
      destroyOnHidden
    >
      <div data-testid={`${tp}comments-panel`}>{body}</div>
    </Drawer>
  );
}

/** 面板内容（抽屉与内嵌两种形态共用 ⇒ ⇒ 只有一份实现） */
interface CommentsPanelBodyProps {
  /** 面板是不是「活着」的（false ⇒ 不取数） */
  active: boolean;
  /** 目标类型（**已过白名单**） */
  targetTypeCode: CommentTargetTypeCode;
  /** 目标 id（null ⇒ 不取数） */
  targetId: number | null;
  /** 测试 id 的前缀（默认空串） */
  testIdPrefix: string;
  /** ⭐ **填满高度**（issue #584）：列表自己滚 · 输入框固定底部 */
  fill?: boolean;
}

/**
 * 评论面板的**内容**（列表 + 输入区）。
 *
 * @param props `active` 是否活着 · `targetTypeCode` 目标类型 · `targetId` 目标 id
 */
function CommentsPanelBody({
  active,
  targetTypeCode,
  targetId,
  testIdPrefix,
  fill = false,
}: CommentsPanelBodyProps): React.ReactElement {
  /** 测试 id 前缀（带连字符；不传 ⇒ 空串） */
  const tp = testIdPrefix ? `${testIdPrefix}-` : '';

  /** 面板的全部逻辑（状态 + 取数 + 增删改 + 回复） */
  const panel = useCommentPanel({
    active,
    targetTypeCode,
    targetId,
    testIdPrefix,
  });

  return (
    <div
      data-testid={`${tp}comments-panel-body`}
      style={
        fill
          ? {
              display: 'flex',
              flexDirection: 'column',
              flex: '1 1 auto',
              minHeight: 0,
            }
          : undefined
      }
    >
      {/* 列表（**卡片式** ⇒ 一条评论一张卡片 ⇒ 子回复缩进） */}
      <div
        style={
          fill
            ? { flex: '1 1 auto', minHeight: 0, overflow: 'auto' }
            : undefined
        }
      >
        <CommentList
          tree={panel.tree}
          loading={panel.loading}
          total={panel.total}
          tp={tp}
          currentUserId={panel.currentUserId}
          actions={panel.cardActions}
        />
      </div>

      {/* 输入区：没有 create 权限 ⇒ 整个不渲染（只读列表） */}
      {panel.canCreate ? (
        <CommentEditor
          tp={tp}
          content={panel.content}
          onContentChange={panel.setContent}
          userOptions={panel.userOptions}
          onMentionSearch={panel.handleMentionSearch}
          onMentionSelect={panel.handleMentionSelect}
          editing={panel.editing}
          submitting={panel.submitting}
          onCancelEdit={panel.handleCancelEdit}
          onSave={panel.handleSaveEdit}
          onSend={panel.handleSend}
        />
      ) : null}
    </div>
  );
}

export default CommentsPanel;
