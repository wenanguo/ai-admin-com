/**
 * **富文本编辑器**（issue #675）—— 会议纪要用。
 *
 * ## ⭐ 为什么**自己写 wrapper**而不是直接装 `react-quill`
 *
 * `react-quill@2.0.0` 与**本仓的 React 19 不兼容**（PM 实查 `npm pack` 读过源码）：
 *
 * 1. 它的 `getEditingArea()` 里是 `ReactDOM.findDOMNode(this.editingArea)`
 *    ⇒ **React 19 移除了 `ReactDOM.findDOMNode`** ⇒ 装上去直接抛
 *    `ReactDOM.findDOMNode is not a function`；
 * 2. 它的 peer 是 `react ^16 || ^17 || ^18`，本仓是 `react ^19.3.1`
 *    ⇒ npm 也会报 peer 冲突。
 *
 * ⇒ ⇒ 这里走 **B1 路线**：直接用 **`quill@2.0.3`（无 React 绑定）** 自己写一层薄壳：
 * `useRef` + `useEffect` 里 `new Quill(el, options)` + 卸载时 `destroy()`
 * + `value` 变化时同步内容。⇒ **没有 `findDOMNode` 问题**。
 *
 * ⚠️ **不许改回 `react-quill`**（静态守卫 `meeting-rich-text.static.cjs` 盯着）。
 */
import Quill from 'quill';
import 'quill/dist/quill.snow.css';
import type React from 'react';
import { useEffect, useRef } from 'react';

/** 编辑区高度（issue #675：≈320px · 比原来的 textarea rows=4 大得多） */
export const RICH_TEXT_HEIGHT = 320;

/** 富文本编辑器的 props */
export interface RichTextEditorProps {
  /** 当前内容（HTML） */
  value?: string | null;
  /** 内容变了（HTML） */
  onChange?: (html: string) => void;
  /** 编辑区高度（px） */
  height?: number;
  /** 占位文字 */
  placeholder?: string;
  /** 测试用的定位属性 */
  'data-testid'?: string;
}

/**
 * 富文本编辑器（Quill 薄壳）。
 *
 * @param props `value` 当前 HTML · `onChange` 内容变化
 */
export function RichTextEditor({
  value,
  onChange,
  height = RICH_TEXT_HEIGHT,
  placeholder = '会议纪要（可选）',
  'data-testid': testId,
}: RichTextEditorProps): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const quillRef = useRef<Quill | null>(null);
  /** 记住最新的 onChange（Quill 的事件回调不该闭包住旧的 props） */
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const quill = new Quill(host, {
      theme: 'snow',
      placeholder,
      modules: {
        toolbar: [
          [{ header: [1, 2, 3, false] }],
          ['bold', 'italic', 'underline'],
          [{ list: 'ordered' }, { list: 'bullet' }],
          ['blockquote'],
          ['link'],
          ['clean'],
        ],
      },
    });
    quillRef.current = quill;

    // 初次内容（编辑时回填已有的 HTML）
    if (value) quill.clipboard.dangerouslyPasteHTML(value, 'silent');

    const handleChange = () => {
      onChangeRef.current?.(quill.root.innerHTML);
    };
    quill.on('text-change', handleChange);

    return () => {
      quill.off('text-change', handleChange);
      quillRef.current = null;
      // ⚠️ **Quill 2 没有 `destroy()`**（那是 Quill 1 的 API）
      // ⇒ ⇒ 取消监听 + 清空容器内容（React 卸载时容器本身也会被移除）
      host.innerHTML = '';
    };
    // ⚠️ 只在**挂载时**建一次编辑器（值的变化由下面的另一个 effect 同步）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 外部值变化 ⇒ 同步进编辑器（编辑时回填 / 弹窗复用）
  useEffect(() => {
    const quill = quillRef.current;
    if (!quill) return;
    const next = value ?? '';
    // ⚠️ **别把光标跳回开头**：内容一样就什么都不做
    if (quill.root.innerHTML === next) return;
    quill.clipboard.dangerouslyPasteHTML(next, 'silent');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div
      data-testid={testId}
      data-rich-text="quill"
      className="pm-meeting-rich-text-editor"
      style={{ minHeight: height }}
    >
      <div ref={hostRef} />
    </div>
  );
}

export default RichTextEditor;
