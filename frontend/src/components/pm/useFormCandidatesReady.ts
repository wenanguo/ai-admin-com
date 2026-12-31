/**
 * **候选就绪门**（issue #691）—— 「候选没到齐 ⇒ 只显示载入态，不渲染表单」。
 *
 * ## 为什么需要它
 *
 * antd `Select` 在「有值、但还没有匹配的 option」时**默认就把原始值显示出来**
 * ⇒ 弹窗一打开，状态列先显示 `in_progress`、负责人先显示 `123`
 * ⇒ 候选到达后才换成中文 / 名字 ⇒ 主人在界面上看到「先一变再一变」。
 *
 * ⇒ 这里把「候选到齐」这件事收成**一个门**：门没开 ⇒ **一个字段都不渲染**
 * ⇒ 用户只看到载入态 ⇒ 打开就是中文 / 名字。
 *
 * ## 口径（两条最容易做错的）
 *
 * 1. ⭐ **`ready` = 候选「都回来了」，不是「都成功」**
 *    ⇒ 候选**失败**也算「回来了」⇒ 门会开 ⇒ 表单照常渲染（值可能显示为线上码 / id）
 *    ⇒ ⇒ **不会永远转圈**（失败兜底沿用 `useDictOptions` 的口径：warn + 空候选，不抛异常）。
 * 2. ⭐ **不许双请求**：预加载与 `ProFormSelect` 的 `request` **共用同一个缓存键**
 *    ⇒ 同一类候选**只发一次首屏请求**（远程搜索仍照旧打网络）。
 *    ⇒ ⚠️ 预加载的 `load` 与 `request` **必须用同一个 `key`**（缓存靠 key 命中）。
 *
 * 用法：
 *
 * ```tsx
 * const { ready } = useFormCandidatesReady([
 *   { key: 'dict:module_pm_task_status', load: () => toProSelectRequest('module_pm_task_status')() },
 *   { key: 'users', load: () => fetchFirstPage('users', () => listUsers(...)) },
 * ]);
 * // ⇒ 门没开时：<Spin tip="正在加载候选项…" />（不渲染任何字段）
 * ```
 */
import { useEffect, useState } from 'react';

/** 一条候选（`key` 是**缓存键**：预加载与 `request` 靠它命中同一个 Promise）。 */
export interface CandidateSpec {
  /** 缓存键（例如 `users` / `milestones:7` / `dict:module_pm_task_status`） */
  key: string;
  /** 拉这条候选的函数（**必须不抛异常**：失败也要算「回来了」） */
  load: () => Promise<unknown>;
}

/**
 * 候选就绪门。
 *
 * @param specs 这个弹窗需要的候选清单（**内容变了会重新拉**）
 * @returns `ready` = 全部首屏候选都回来了（**成功或失败都算**）
 */
export function useFormCandidatesReady(specs: CandidateSpec[]): {
  ready: boolean;
} {
  const [ready, setReady] = useState(false);
  // ⚠️ 用**内容**当依赖（数组每次渲染都是新的 ⇒ 拿对象当依赖会无限重拉）
  const specsKey = JSON.stringify(specs.map((spec) => spec.key));

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    Promise.all(
      specs.map((spec) =>
        Promise.resolve()
          .then(() => spec.load())
          .catch(() => undefined),
      ),
    ).then(() => {
      // ⚠️ 失败也算「回来了」⇒ 门会开 ⇒ 表单照常渲染（**不会永远转圈**）
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specsKey]);

  return { ready };
}
