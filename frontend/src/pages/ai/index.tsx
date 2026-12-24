/**
 * AI 页 —— 路由 `/ai`（issue #484 建 · issue #524 扩成「项目助理」）。
 *
 * ## 两种形态（同一个组件）
 *
 * - **不带 `project_id`** ⇒ 就是 v3.0 的那个聊天页（自由对话）⇒
 *   ⇒ **既有行为与既有 testid 一字不动**（`ai-chat-input` / `ai-chat-send` / …）；
 * - **带 `?project_id=12`** ⇒ **项目助理** ⇒ 意图分类 ⇒ 前端按意图取数 ⇒ 带引用的回答。
 *
 * ## ⭐ 为什么 `project_id` 从 URL 上读（而不是 router hook）
 *
 * ⛔ `useLocation` / `useSearchParams` 需要 **Router 上下文**
 * ⇒ ⇒ 既有单测是**直接渲染组件**的（没有 Router）⇒ 用 router hook 会把既有测试**炸掉**。
 * ⇒ ⇒ 这里读 `window.location.search`（浏览器里一样准 ⇒ 且不引 router 依赖）。
 *
 * ## 入口不依赖侧边栏
 *
 * ⚠️ **侧边栏没有 AI 入口**（菜单由后端下发 ⇒ 那条菜单在 AiAdmin 那个仓）
 * ⇒ ⇒ **项目详情页自带「问本项目」按钮**（issue #524 的要求）
 * ⇒ ⇒ 本页只是「也能手敲 URL 用」的那条路。
 *
 * ## 文案为什么是硬编码的中文
 *
 * ⚠️ issue #484 明写「前端只碰三处」⇒ ⇒ 不引入 i18n key（要国际化时另起一条单）。
 */
import { useState } from 'react';
import AssistantChat from '@/components/pm/assistant/AssistantChat';

/**
 * 从 URL 上读 `project_id`（`/ai?project_id=12`）。
 *
 * @returns 项目 id（没有 / 不合法 ⇒ `null` ⇒ 自由对话模式）。
 */
function readProjectIdFromLocation(): number | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const raw = new URLSearchParams(window.location.search).get('project_id');
  if (!raw) {
    return null;
  }
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * AI 页。
 *
 * @returns 页面。
 */
export default function AiChatPage() {
  /** 带上了 `project_id` ⇒ 项目助理模式。 */
  const [projectId] = useState<number | null>(readProjectIdFromLocation);

  return (
    <div className="flex h-full flex-col">
      {projectId ? null : (
        <div className="px-4 pt-4 text-xs text-gray-500">
          提示：在项目详情页点「问本项目」，或访问 /ai?project_id=12，即可带上项目上下文
          （意图识别 ⇒ 按意图取数 ⇒ 带引用的回答）。
        </div>
      )}
      <AssistantChat projectId={projectId} />
    </div>
  );
}
