# 风险弹窗：「所属项目」挪到「风险标题」右边（2026-12-29）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #671 · PR #676
- **一句话**：风险弹窗的**「所属项目」挪到「风险标题」的右边**（同一行）⇒ 第一行变成 **左 = 风险标题 · 右 = 所属项目**（与里程碑弹窗 #618 的口径一致）。

## 状态

**已合并**（PR #676 · issue #671 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `feat(frontend): 风险弹窗「所属项目」挪到「风险标题」右边` | `frontend/src/components/pm/risk/RiskModalForm.tsx`：把 `<ProFormText name="title" label="风险标题">` **移到前面**，把 `{lockProject ? <LockedProjectSelect …/> : <ProFormSelect name="project_id" …/>}` 那一块**挪到它后面** ⇒ 两列栅格（`colProps={{ span: 12 }}`）⇒ **先渲染的占左边** ⇒ 第一行 = 风险标题（左）· 所属项目（右）。**字段本身、校验、提交口径一个字没改**；⛔ `LockedProjectSelect`（三个弹窗共用）**没动** |
| 同上 | `frontend/src/components/pm/risk/RiskModalForm.test.tsx`：**新增** `describe('风险弹窗：字段顺序（issue #671）')` 2 条 —— 菜单页模式 · 项目详情模式（那条是 disabled 的）**都是「风险标题」在左、「所属项目」在右，且两者挨着** |
| 同上 | `frontend/e2e/pm-risk.spec.ts`：**新增 1 条**（真实浏览器里按 DOM 顺序断言：第一行 = 风险标题 → 所属项目，且挨着） |

**下一步（具体到文件与命令）**：

```
本单已完结。任务弹窗（TaskModalForm）**还没有**同样的口径
  ⇒ 若要一起对齐（人可能接着提）：抄 RiskModalForm.tsx 这一处调换即可
  ⇒ 但**先问需求侧**：任务弹窗的「所属项目」在 #621/#659 之后是 disabled 的
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只调渲染顺序，不动字段本身** | issue 明确「只调位置」⇒ 校验文案、`request`（远程搜索）、`rules`、提交逻辑**一字不改** | 顺手改校验/候选来源 ⇒ 超出 issue 范围 |
| **`LockedProjectSelect` 不动** | 它是**任务 / 里程碑 / 风险三个弹窗共用**的共享组件 ⇒ 里面加/删字段会**连带影响另外两个** | 里程碑与任务的弹窗被带偏 |
| **判据用「DOM 顺序 + 两者挨着」**（不是「有没有这两个字段」） | 只断言「存在」⇒ 挪回原位也照样绿 ⇒ 钉不住需求 | 需求回退无人察觉 |
| **项目详情模式（disabled 那条）也单独断言一遍** | 那一行走的是**另一个组件**（`LockedProjectSelect` 而不是 `ProFormSelect`）⇒ 两处渲染路径都要钉 | 详情页那行悄悄回到左边 |

## 怎么验

```bash
cd frontend
npx vitest run src/components/pm/risk/RiskModalForm.test.tsx   # 12 passed
npx playwright test e2e/pm-risk.spec.ts                        # 16 passed（先 npm run build）
npm run lint                                                    # biome + tsc
cd .. && npm run e2e:static                                     # 44 个脚本全绿
```

**反向验证**（撤掉实现 ⇒ 必须红）：

```bash
git stash push frontend/src/components/pm/risk/RiskModalForm.tsx
cd frontend && npx vitest run src/components/pm/risk/RiskModalForm.test.tsx
#   FAIL 菜单页模式：第一行是「风险标题」在左 ·「所属项目」在右
#   FAIL 项目详情模式：第一行同样是「风险标题」在左 ·「所属项目」在右（那条是 disabled 的）
#   Tests  2 failed | 10 passed
cd .. && git stash pop
```

## 坑与提醒

- ⚠️ **antd v6 的单选下拉把选中项渲染成 `.ant-select-content-value`**（不是 `.ant-select-selection-item`）—— 与 #644 / #662 同款。
- ⚠️ 断言「字段顺序」时用 **DOM 顺序**（`formItems()` / `.ant-form-item label` 的顺序），⛔ 不要用像素坐标（窄屏会换行 ⇒ flaky）。
- 📌 **范围外的发现**：**任务弹窗（`TaskModalForm`）的「所属项目」还在第一行左边**（里程碑 #618 与风险 #671 都已经改成「名称/标题在左 · 所属项目在右」）⇒ 三个弹窗**目前不统一** ⇒ 需求侧可能接着提一条 ⇒ 本单**没动**它（不在 issue 范围里）。
