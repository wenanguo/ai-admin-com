import { SearchOutlined } from '@ant-design/icons';
import { Button, Input, Space } from 'antd';
import { RiskFilterPopover } from './RiskFilterPopover';
import type { RiskFilterValues } from './useRiskFilters';

/**
 * 风险列表的工具栏：**搜索框（右侧放大镜按钮）+ 筛选**（issue #342）。
 *
 * ⚠️ **这是从任务列表复制来的**（`../task/TaskToolbar.tsx`）——改动前先看那份。
 *
 * ⚠️ **为什么搜索与筛选分成两个控件**（与任务列表同一口径）：
 * - 搜索框（**点右侧放大镜**或**回车**）只管**关键词**（点按钮或回车才生效）；
 * - 「筛选」管**其它条件**（点开面板 → 选 → 点「确定」才生效）。
 * 两类条件的生效时机不同 ⇒ 不揉成一个「搜索」按钮（揉在一起 ⇒ 用户不知道
 * 改的是关键词还是条件 ⇒ 「查出来的结果不对」）。
 *
 * ⚠️ **为什么用 `Input.Search` 而不是 `Input` + 一个「查询」按钮**（issue #342）：
 * 人要的是「**输入框 + 右侧放大镜按钮**（带竖分隔线）」那个形态 ⇒ antd 的
 * `Input.Search` 正好是这个样子 ⇒ 独立的「查询」按钮**没有位置**（它的职责被
 * 右侧那个放大镜接管了）⇒ 去掉。
 *
 * ⚠️ **antd 6 的 `onSearch` 在「×」清空时**也会触发**（`source === 'clear'`）：
 * 不分流 ⇒ 点「×」会「既清空、又触发一次查询」⇒ **破坏 #246 定的语义**
 * （「×」只清空，不查询）⇒ 下面 `onSearch` 里**必须**按 `source` 分流。
 */
export interface RiskToolbarProps {
  /** 搜索框里的草稿关键词（还没生效） */
  keyword: string;
  onKeywordChange(next: string): void;
  /** 点右侧放大镜 / 回车 ⇒ 把关键词应用上去 */
  onQuery(): void;
  /** 点搜索框的「×」⇒ 草稿与已生效的关键词一起清（**不**触发查询） */
  onClearKeyword(): void;
  /** 筛选面板里的草稿条件（还没生效） */
  draft: RiskFilterValues;
  onDraftChange(next: RiskFilterValues): void;
  /** 点「确定」⇒ 把筛选条件应用上去 */
  onApplyFilters(): void;
  /** 点「重置」⇒ 草稿与已生效一起清（立即生效） */
  onResetFilters(): void;
  /** 所属项目的候选（侧载的项目列表） */
  projectOptions: { label: string; value: number }[];
  /** 分类的字典枚举（`module_pm_risk_category`） */
  categoryValueEnum: Record<string, { text: string }>;
  /** 状态的字典枚举（`module_pm_risk_status`） */
  statusValueEnum: Record<string, { text: string }>;
}

export function RiskToolbar(props: RiskToolbarProps) {
  const {
    keyword,
    onKeywordChange,
    onQuery,
    onClearKeyword,
    draft,
    onDraftChange,
    onApplyFilters,
    onResetFilters,
    projectOptions,
    categoryValueEnum,
    statusValueEnum,
  } = props;

  return (
    <Space size={8}>
      {/*
        ⚠️ **宽度 260**（issue #342）：加了右侧那个放大镜按钮 ⇒ 输入区会被占掉
        一截 ⇒ 总宽从 220 提到 260 ⇒ **输入区的可用宽度不比原来窄**。
        （四个列表页一致。）
      */}
      <Input.Search
        data-testid="risk-search-input"
        allowClear
        /*
          ⚠️ **必须显式传 `enterButton`**（antd 默认是 `false` ⇒ 默认**没有**按钮）。
          ⇒ 传一个 **antd 的 `Button`**（不是裸图标）：
          - 裸图标（`enterButton={<SearchOutlined />}`）⇒ antd 6 把它画成
            **实心蓝底**的方块 ⇒ **没有竖分隔线** ⇒ 不是人截图里那个样子；
          - 传 `Button` ⇒ 走 antd 的 `isAntdButton` 分支 ⇒ 保留默认的
            **描边**样式 ⇒ 输入框与按钮之间有**竖分隔线**（= 截图）。
        */
        enterButton={
          <Button
            data-testid="risk-search-button"
            aria-label="搜索"
            icon={<SearchOutlined />}
          />
        }
        placeholder="搜索风险标题"
        aria-label="搜索风险标题"
        style={{ width: 260 }}
        value={keyword}
        onChange={(event) => onKeywordChange(event.target.value)}
        /*
          ⚠️ **按 `source` 分流**（antd 6）：
          - 点右侧放大镜 / 回车 ⇒ `source === 'input'` ⇒ 查询；
          - 点「×」清空 ⇒ `source === 'clear'` ⇒ **只清空，不查询**（#246 的语义）。

          ⚠️ **不要再挂 `onPressEnter` / `onClear`**：
          antd 的 `Input.Search` 自己会把回车与「×」都转到 `onSearch` ⇒
          再挂一份就会**触发两次**（回车查两次 / 「×」清空两次）。
        */
        onSearch={(_value, _event, info) => {
          if (info?.source === 'clear') {
            onClearKeyword();
            return;
          }
          onQuery();
        }}
      />
      <RiskFilterPopover
        draft={draft}
        onDraftChange={onDraftChange}
        onApply={onApplyFilters}
        onReset={onResetFilters}
        projectOptions={projectOptions}
        categoryValueEnum={categoryValueEnum}
        statusValueEnum={statusValueEnum}
      />
    </Space>
  );
}
