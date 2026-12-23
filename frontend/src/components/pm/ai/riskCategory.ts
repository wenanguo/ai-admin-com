/**
 * **风险分类的映射**（issue #523）—— AI 给的英文名/中文名 ⇒ 字典真实值。
 *
 * ## 为什么必须有这一层
 *
 * - 后端 `category_code` 要的是字典 `module_pm_risk_category` 的**线上码**
 *   （PRD §6.5：`schedule` / `scope` / `quality` / `resource` / `compliance`）；
 * - 模型给的可能是**英文码**（`schedule`），也可能是**中文**（`进度`）；
 * - 字典没加载出来时，任何「猜出来的值」建出来的风险都是**字典不认**的
 *   ⇒ 显示不出来 ⇒ ⇒ **映射不到就不许落库**。
 *
 * ## 口径（`mapRiskCategory`）
 *
 * 1. 命中字典**线上码**（大小写不敏感）⇒ 用它；
 * 2. 命中字典**中文标签** ⇒ 用它的线上码；
 * 3. 命中**别名表**（中文说法 ⇒ 五个分类）⇒ 再去字典里找这个分类
 *    （线上码 = 该分类，或标签含该分类的英文名）；
 * 4. 字典**整个没加载出来**时 ⇒ 退回 PRD §6.5 的线上码（枚举的五个值）；
 * 5. 都不行 ⇒ `null` ⇒ **这一条不许落库**（⇒ 整批不落库，见 `buildRiskCreateParams`）。
 */
import type { DictOption } from '@/components/pm/useDictOptions';

/** PRD §6.5 的五个合法分类（**线上码**）。 */
export const CANONICAL_RISK_CATEGORIES = [
  'schedule',
  'scope',
  'quality',
  'resource',
  'compliance',
] as const;

/**
 * 别名表 —— **中文说法 ⇒ 分类**。
 *
 * ⚠️ 键是 PRD §6.5 的线上码；值是这个分类的常见说法（英文码 + 中文）。
 */
export const RISK_CATEGORY_ALIASES: Record<string, string[]> = {
  schedule: ['schedule', '进度', '延期', '工期', '时间', '进度风险', '延期风险'],
  scope: ['scope', '范围', '需求蔓延', '范围蔓延', '范围风险', '需求'],
  quality: ['quality', '质量', '质量风险', '缺陷'],
  resource: ['resource', '资源', '人力', '人手', '资源不足', '资源风险', '过载'],
  compliance: ['compliance', '合规', '合规风险', '流程', '审计', '法规'],
};

/**
 * 把 AI 给的分类映射成**字典里的真实值**。
 *
 * @param raw AI 给的分类（英文码或中文）。
 * @param options 字典 `module_pm_risk_category` 的选项。
 * @returns 字典线上码；映射不到 ⇒ `null`（⇒ 不许落库）。
 */
export function mapRiskCategory(
  raw: string | undefined | null,
  options: DictOption[],
): string | null {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (!normalized) return null;

  // ① 字典线上码
  const byValue = options.find(
    (option) => option.value.trim().toLowerCase() === normalized,
  );
  if (byValue) return byValue.value;

  // ② 字典中文标签
  const byLabel = options.find(
    (option) => option.label.trim().toLowerCase() === normalized,
  );
  if (byLabel) return byLabel.value;

  // ③ 别名表
  //
  // ⚠️ 中文说法常常是**多出来的两个字**（「人手不足」里有「人手」）⇒
  //   先按**完全相等**找，再按**包含**找（别名至少两个字 ⇒ 不会误伤单字）。
  const candidates: { canonical: string; alias: string }[] = [];
  for (const [canonical, aliases] of Object.entries(RISK_CATEGORY_ALIASES)) {
    const exact = aliases.find((item) => item.toLowerCase() === normalized);
    if (exact) {
      candidates.push({ canonical, alias: exact });
      continue;
    }
    const partial = aliases.find(
      (item) => item.length >= 2 && normalized.includes(item.toLowerCase()),
    );
    if (partial) candidates.push({ canonical, alias: partial });
  }
  if (candidates.length > 0) {
    for (const candidate of candidates) {
      const hit = options.find(
        (option) =>
          option.value.trim().toLowerCase() === candidate.canonical ||
          option.label.trim().toLowerCase() === candidate.alias.toLowerCase() ||
          option.label.toLowerCase().includes(candidate.canonical),
      );
      if (hit) return hit.value;
    }
    // 字典整个没加载出来 ⇒ 退回 PRD §6.5 的线上码
    if (options.length === 0) return candidates[0].canonical;
    // 字典里有选项但**没有这一类** ⇒ 不许瞎猜
    return null;
  }

  return null;
}

/**
 * 把概率/影响规整成 **1..5 的整数**。
 *
 * @param value 模型给的值。
 * @returns 合法值；不合法 ⇒ `null`。
 */
export function normalizeScale(value: unknown): number | null {
  const numeric =
    typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  if (!Number.isFinite(numeric)) return null;
  if (!Number.isInteger(numeric)) return null;
  if (numeric < 1 || numeric > 5) return null;
  return numeric;
}

/**
 * 算**展示用**的分数（= 概率 × 影响 · PRD §6.5 / INV-08）。
 *
 * ⚠️ **只是给人看的** ⇒ ⛔ **不进 create 入参** —— 按 INV-08，这个值由**后端**算
 * ⇒ ⇒ 前端传了会覆盖后端算出来的值（issue #523 · 需求人员的合并前确认）。
 *
 * @param probability 概率 1-5。
 * @param impact 影响 1-5。
 * @returns 分数；入参不合法 ⇒ `null`。
 */
export function computeRiskScore(
  probability: number | null | undefined,
  impact: number | null | undefined,
): number | null {
  const p = normalizeScale(probability);
  const i = normalizeScale(impact);
  if (p == null || i == null) return null;
  return p * i;
}

/** PRD §6.5 的默认状态（`identified`）。 */
export const DEFAULT_RISK_STATUS_CODE = 'identified';

/**
 * 风险的默认状态码。
 *
 * @param options 字典 `module_pm_risk_status` 的选项。
 * @returns 字典里的真实值（优先 `identified` ⇒ PRD §6.5 的默认值）。
 */
export function resolveRiskStatusCode(options: DictOption[]): string {
  const hit = options.find(
    (option) => option.value.trim() === DEFAULT_RISK_STATUS_CODE,
  );
  if (hit) return hit.value;
  return options[0]?.value ?? DEFAULT_RISK_STATUS_CODE;
}
