import { Button } from 'antd';
import { useState } from 'react';
import type React from 'react';
import type { ProjectOut } from '@/services/api/pm/project';
import ProjectTransitionModal from './ProjectTransitionModal';

/**
 * **「推进状态」入口**（issue #436）—— 按钮 + 弹窗的**一对**。
 *
 * ## 为什么单独一个组件
 *
 * 推进弹窗需要两样状态：**开没开** + **推进的是哪一行**。
 *
 * ⚠️ **卡片视图（`ProjectCardView.tsx`）不许自己持有 `useState`** ——
 * 守卫 `scripts/e2e/pm-domain-details-filters.static.cjs` 钉着这一条
 * （#433：两个视图**共用同一份筛选** ⇒ 卡片视图一旦自己持有状态
 * ⇒ 切视图条件就丢 ⇒ 守卫会红）。
 *
 * ⇒ 把这两个状态**收进本组件** ⇒ 卡片视图只管渲染
 * `<ProjectTransitionEntry record={...} />` ⇒ 它自己那份源码里**一个 `useState` 都没有**。
 *
 * ## 门控在**外面**
 *
 * ⚠️ `module_pm_project:pm_project:transition` 的判断在**调用方**做
 * （列表视图 / 卡片视图 / 详情页各判各的）⇒ **没有这个码 ⇒ 整个按钮不渲染**
 * （不是 disabled）。
 *
 * ## 失败提示只弹一次
 *
 * ⚠️ 失败提示由**弹窗自己**弹（`skipErrorHandler: true` ⇒ 全局 errorHandler 不弹）
 * ⇒ 调用方**不要**再弹一次。
 */
export type ProjectTransitionEntryProps = {
  /** 被推进的项目 */
  record: ProjectOut;
  /** 按钮样式：列表视图用 `link`，卡片视图用 `text` */
  buttonType?: 'link' | 'text';
  /** 推进成功后的回调（由调用方刷新数据） */
  onSuccess?: () => void;
};

export default function ProjectTransitionEntry({
  record,
  buttonType = 'link',
  onSuccess,
}: ProjectTransitionEntryProps): React.ReactElement {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button type={buttonType} size="small" onClick={() => setOpen(true)}>
        推进状态
      </Button>
      <ProjectTransitionModal
        open={open}
        record={record}
        onOpenChange={setOpen}
        onSuccess={onSuccess}
      />
    </>
  );
}
