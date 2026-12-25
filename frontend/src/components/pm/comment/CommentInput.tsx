import { Mentions } from 'antd';

/**
 * **评论输入框**（issue #584）—— **一个**输入框，**输入框内 `@` 选人**。
 *
 * ## 为什么不再有「@ 某人」那个下拉
 *
 * 人 2026-12-24 原话：「我直接在一个输入框里面就可以@」
 * ⇒ ⇒ 以前是「一个文本框 + 下面一个独立的『@ 某人』多选下拉」⇒
 *   ⇒ **那个下拉删掉**（`…comment-mention-select` 这个 testid 也随之没了）
 *   ⇒ ⇒ 改成 antd 的 **`Mentions`**（输入 `@` ⇒ 弹出候选人 ⇒ 选中后插入 `@姓名`）。
 *
 * ## 为什么单独一个组件（issue #584）
 *
 * ⛔ **回复输入框**与**底部输入框**必须是**同一个组件**
 *    （以前是两个各写一遍的 `Input.TextArea` ⇒ 改一处要改两处）
 * ⇒ ⇒ 这个文件只管「输入框本身」，按钮与状态都在外面。
 *
 * ## @ 的人怎么记
 *
 * - `onSelectUser` ⇒ 把选中的 `{ id, name }` 交给上层记着；
 * - ⚠️ **删掉文字里的 `@某人` ⇒ 那个人就不该再被算作被 @**
 *   ⇒ ⇒ **上层**在发送前按「文字里还有没有 `@名字`」过滤（见 `useCommentPanel`）
 *   ⇒ ⇒ 这里**只管插入文本**，不做过滤。
 *
 * ## 候选人从哪来
 *
 * 复用**项目编辑弹窗「负责人」**那套 `loadAssigneeOptions`（远程搜索）
 * ⇒ ⇒ **不另写一个用户搜索**。
 *
 * ## mentions 的形状
 *
 * ⛔ 这里**不发**任何请求体 ⇒ 形状由 `./mentionShape` 管（`{"user_ids": [...]}`）。
 */

/** 候选人的形状（`label` = 姓名给人看，`value` = 用户 id） */
export interface CommentMentionOption {
  /** 姓名（给人看） */
  label: string;
  /** 用户 id */
  value: number;
}

/** 被 @ 的人（id + 名字） */
export interface CommentMentionedUser {
  /** 用户 id */
  id: number;
  /** 姓名（写进内容里的那个 `@名字`） */
  name: string;
}

/** 评论输入框的 props */
export interface CommentInputProps {
  /** 测试 id（带前缀的完整值，例如 `task-comment-editor`） */
  testId: string;
  /** 输入框的内容 */
  value: string;
  /** 内容变了 */
  onChange: (value: string) => void;
  /** @ 的候选人（远程搜索的结果） */
  userOptions: CommentMentionOption[];
  /** @ 的远程搜索 */
  onSearch: (keyword: string) => void;
  /** 选中了一个 @ 的人 */
  onSelectUser: (user: CommentMentionedUser) => void;
  /** 占位文案 */
  placeholder?: string;
  /** 最少几行 */
  minRows?: number;
  /** 无障碍标签 */
  ariaLabel?: string;
}

/**
 * **评论输入框**（antd `Mentions` —— 输入 `@` 触发候选人）。
 *
 * @param props 见 `CommentInputProps`
 */
export function CommentInput({
  testId,
  value,
  onChange,
  userOptions,
  onSearch,
  onSelectUser,
  placeholder = '说点什么…（支持 Markdown，输入 @ 可选人）',
  minRows = 3,
  ariaLabel = '评论内容',
}: CommentInputProps): React.ReactElement {
  /**
   * 选中了一个候选人。
   *
   * ⚠️ **rc-mentions 插进文本的是 `option.value`** ⇒
   *    ⇒ 我们把 **`value` 设成姓名**（插进去就是 `@姓名`）
   *    ⇒ ⇒ 用户 id **从候选列表里反查**（`value` 只能是字符串）。
   */
  const handleSelect = (option: { value?: string | number }) => {
    const name = String(option?.value ?? '');
    if (!name) return;
    const found = userOptions.find((item) => item.label === name);
    if (!found) return;
    onSelectUser({ id: found.value, name: found.label });
  };

  return (
    <div data-testid={testId}>
      <Mentions
        value={value}
        onChange={onChange}
        onSearch={onSearch}
        onSelect={handleSelect}
        // ⚠️ **不许本地再过滤**：候选是**远程搜索**的结果 ⇒ 过滤交给后端
        filterOption={false}
        options={userOptions.map((item) => ({
          // ⭐ 插进文本的**就是姓名**（rc-mentions 用 `option.value` 当插入文本）
          value: item.label,
          label: item.label,
          key: String(item.value),
        }))}
        placeholder={placeholder}
        autoSize={{ minRows, maxRows: 8 }}
        aria-label={ariaLabel}
      />
    </div>
  );
}

export default CommentInput;
