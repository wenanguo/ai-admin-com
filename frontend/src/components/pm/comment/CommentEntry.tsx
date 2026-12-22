import { useAccess } from '@umijs/max';
import { Button } from 'antd';
import { useState } from 'react';
import {
  CommentsPanel,
  isSupportedTargetType,
  PM_COMMENT_PERMS,
} from './CommentsPanel';

/**
 * **评论入口**（issue #493）—— 一个「评论」按钮 + 点开后的评论面板。
 *
 * ## 为什么单独抽出来
 *
 * 里程碑 / 风险 / 会议三处都要「详情抽屉里有一个评论入口」
 * ⇒ ⇒ 三处**同一套口径**（权限门控 / 打开 / 关闭 / 请求参数）
 * ⇒ ⇒ 只有一份实现（别三处各抄一遍）。
 *
 * ## 权限门控
 *
 * ⛔ 没有 `module_pm_comment:pm_comment:query` ⇒ **按钮整个不渲染**
 * （不是 disabled）—— 与 CrudTable 的「详情 / 评论」入口同一口径。
 *
 * ## 目标类型白名单
 *
 * ⛔ 不在五类里（task / milestone / project / risk / meeting）⇒ **不渲染入口**
 * ⇒ ⇒ 一个请求都不发。
 */

/** 评论入口的 props */
export interface CommentEntryProps {
  /** 目标类型（白名单里的五类之一） */
  targetTypeCode: string;
  /** 目标 id */
  targetId?: number | null;
  /** 抽屉标题（默认「评论」） */
  title?: React.ReactNode;
  /** 按钮的 `data-testid` */
  testId?: string;
  /** 按钮大小 */
  size?: 'small' | 'middle';
  /**
   * **面板**测试 id 的前缀（默认空串）。
   *
   * ⚠️ 叫 `panelTestIdPrefix` 而不是 `testIdPrefix` ⇒ **不与 `DetailDrawer`
   *    自己的 `testIdPrefix` 混淆**（两个都在同一个抽屉里出现）。
   */
  panelTestIdPrefix?: string;
}

/**
 * 评论入口按钮（+ 点开后的评论面板）。
 *
 * @param props `targetTypeCode` 目标类型 · `targetId` 目标 id · `title` 面板标题
 */
export function CommentEntry({
  targetTypeCode,
  targetId,
  title = '评论',
  testId = 'comment-entry',
  size = 'small',
  panelTestIdPrefix = '',
}: CommentEntryProps): React.ReactElement | null {
  const access = useAccess();
  const canQuery = access.hasPermission(PM_COMMENT_PERMS.query);
  const [open, setOpen] = useState(false);

  // ⛔ 白名单之外的类型 ⇒ 不渲染入口（也就不会发请求）
  if (!isSupportedTargetType(targetTypeCode)) return null;
  // ⛔ 没有查看评论的权限 ⇒ 入口整个不渲染（不是 disabled）
  if (!canQuery) return null;

  return (
    <>
      <Button size={size} data-testid={testId} onClick={() => setOpen(true)}>
        评论
      </Button>
      <CommentsPanel
        open={open}
        targetTypeCode={targetTypeCode}
        targetId={targetId}
        onClose={() => setOpen(false)}
        title={title}
        testIdPrefix={panelTestIdPrefix}
      />
    </>
  );
}

export default CommentEntry;
