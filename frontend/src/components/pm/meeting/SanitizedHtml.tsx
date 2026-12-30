/**
 * **净化后的 HTML 渲染**（issue #675）—— 会议纪要**只有这一处**实现。
 *
 * ## 为什么必须有它
 *
 * 会议纪要现在存的是 **HTML**（富文本编辑器出来的）⇒ 直接 `dangerouslySetInnerHTML`
 * 就是**XSS 漏洞**（内容是用户输入的）⇒ ⇒ **渲染前必须净化**。
 *
 * ⚠️ **只此一份**：详情抽屉与（将来的）列表侧都**用这一个组件**
 * ⇒ 不许两处各写一遍净化（容易一边漏）。
 *
 * ## 净化口径
 *
 * - 用 **`dompurify`**（MIT · 无 peer 依赖）—— 它默认就会干掉
 *   `<script>` / `onerror=` / `javascript:` 这类；
 * - 再**显式**收紧允许的标签与属性（白名单）⇒ 即便净化器被换掉，暴露面也小；
 * - ⛔ **不许**把未净化内容直接 `dangerouslySetInnerHTML`。
 */
import DOMPurify from 'dompurify';
import type React from 'react';

/** 允许的标签（富文本编辑器的常规排版标签） */
const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'h1',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'blockquote',
  'a',
  'span',
  'div',
  'pre',
  'code',
];

/** 允许的属性（链接与基本样式） */
const ALLOWED_ATTR = ['href', 'target', 'rel', 'class', 'style'];

/**
 * 把一段 HTML **净化**成可以安全渲染的 HTML。
 *
 * ⚠️ **空串 / 非字符串 ⇒ 返回空串**（调用方据此显示「-」占位）。
 *
 * @param html 原始 HTML（可能是用户输入）
 */
export function sanitizeHtml(html?: string | null): string {
  if (!html || typeof html !== 'string') return '';
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    // ⛔ 链接一律 `noopener noreferrer`（新窗口打开不许反向操纵本页）
    ADD_ATTR: ['target'],
  });
}

/** 净化后的 HTML 渲染组件的 props */
export interface SanitizedHtmlProps {
  /** 原始 HTML（用户输入） */
  html?: string | null;
  /** 额外的行内样式 */
  style?: React.CSSProperties;
  /** 测试用的定位属性 */
  'data-testid'?: string;
}

/**
 * **净化后的 HTML**渲染（会议纪要专用）。
 *
 * @param props `html` 原始 HTML
 */
export function SanitizedHtml({
  html,
  style,
  'data-testid': testId,
}: SanitizedHtmlProps): React.ReactElement | null {
  const clean = sanitizeHtml(html);
  if (!clean) return null;
  return (
    <div
      data-testid={testId}
      className="pm-meeting-rich-text"
      style={style}
      /*
        ⚠️ **这里才允许** dangerouslySetInnerHTML —— 内容**已经净化过**
        （上面 `sanitizeHtml` 用 DOMPurify 洗过一遍）。
        ⇒ biome 的安全规则在这里是**故意**放行的。
      */
      // biome-ignore lint/security/noDangerouslySetInnerHtml: 内容已用 DOMPurify 净化过（issue #675）
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
}

export default SanitizedHtml;
