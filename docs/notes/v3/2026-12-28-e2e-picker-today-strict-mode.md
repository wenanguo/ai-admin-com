# main 上 e2e 月末红：antd 双面板让「今天」匹配到 2 个（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #611 · PR （本单）
- **一句话**：main 上 e2e 必过检查在 **2026-12-28** 红了两条（`pm-task`）⇒ 根因是 **antd 范围选择器渲染两个月份面板**，**下月面板的前置占位格里也带 `ant-picker-cell-today`** ⇒ ⇒ 定位器匹配到 2 个 ⇒ **Playwright 严格模式**报错 ⇒ ⇒ **这是 e2e 定位器的 bug，不是功能 bug**。

## 状态

**已完成**（修复合进 main · 必过检查回绿）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| （本单） | `frontend/e2e/helpers.ts` · `frontend/e2e/pm-risk.spec.ts` · `frontend/e2e/pm-task.spec.ts` · 本 note · `docs/notes/INDEX.md` |

**下一步（具体到文件与命令）**：

```
例：以后再遇到「月末红」，先看是不是「今天」这类**依赖当前日期**的定位器
    ⇒ 在依赖 antd 面板的定位器上加 `ant-picker-cell-in-view`（本月面板里的真格子）
    ⇒ 并用 page.clock.setFixedTime 把时钟钉到月末，做成确定性回归
```

## 决策记录（★ 最值钱的部分）

> 每个关键决定：**定了什么 / 为什么 / 错了的代价**。

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只改 e2e 定位器，不动功能代码** | 两个候选格子 `title` 都是 `2026-12-28` ⇒ **功能上点哪个都是今天** ⇒ ⇒ 功能没坏；坏的是「定位器不唯一」⇒ ⇒ 改功能等于**把测试问题改成产品问题** | 改功能 ⇒ 掩盖根因、还可能引入真实回归（两个面板的点击语义本来就不该动） |
| **定位器加 `ant-picker-cell-in-view`** | DOM 实测：**本月面板**里的真「今天」class = `ant-picker-cell ant-picker-cell-in-view ant-picker-cell-today`；**下月面板的占位格** = `ant-picker-cell ant-picker-cell-today`（**没有** `in-view`）⇒ ⇒ 加了必然唯一 | 用 `.first()` / `.nth(0)` ⇒ 靠 DOM 顺序，antd 换版本就静默点错格子 |
| **回归用例用 `page.clock.setFixedTime` 钉到 2026-12-28** | 缺陷**只在月末窗口**出现 ⇒ ⇒ 不钉时钟 ⇒ 这条用例会变成「**随日期失效的假回归**」（过了窗口就永远绿） | 只写「今天也是今天」这种用例 ⇒ 过了这个月就再也测不到 |
| **回归用例断言「预估工时 = 8」**（今天~今天 = 1 天） | 断言**行为**（选出来的日期被正确带进表单）⇒ ⇒ 不是只断言「没报错」 | 只断言「不抛 strict mode」⇒ 定位器改成随便一个格子也能过 |

## 怎么验

```bash
cd frontend

# ① 回归用例（钉住月末时钟）
npx playwright test e2e/pm-task.spec.ts -g "月末时选「今天」不歧义"

# ② 原来红的两条 + 整份 pm-task
npx playwright test e2e/pm-task.spec.ts

# ③ 其它用到日期面板的 spec
npx playwright test e2e/pm-risk.spec.ts e2e/pm-milestone.spec.ts e2e/pm-project.spec.ts

# ④ 类型 + lint
npx max setup && npx tsc --noEmit && npm run lint
```

实测（2026-12-28 本机）：

- ① `1 passed`
- ② `16 passed`
- ③ `54 passed`
- ④ `tsc exit=0` · `lint` 无 error
- ⭐ **反证**：把 `TODAY_CELL_SELECTOR` 改回旧的（去掉 `in-view`）⇒ ① **必红**（`strict mode violation: … resolved to 2 elements`）⇒ ⇒ 这条回归用例**真的咬得住**。

## 坑（下次别再踩）

1. ⛔ **antd 范围选择器 = 两个月份面板**（本月 + 下月）⇒ ⇒ 面板里**同一天可能出现两次**（本月真格子 + 下月前置占位格）。
2. ⛔ **antd 会给「前置占位格」也标 `ant-picker-cell-today`**（当今天落在月末那几天）⇒ ⇒ **`.ant-picker-cell-today` 在月末不唯一**。
3. ⛔ 缺陷窗口 = **每月最后几天** ⇒ ⇒ 这类「按今天取值」的 e2e **每个月末都会红一次** ⇒ ⇒ 别再把它当偶发抖动 rerun 掉。
4. ⚠️ antd 版本相关的 class 变更历史上踩过两次：`ant-picker-ok` 的位置（antd 6.7.2 起从「wrapper 带 class」变成「class 直接在按钮上」）⇒ 本单又用到 `ant-picker-cell-in-view` ⇒ **升级 antd 时要重跑所有日期面板的用例**。
5. ⚠️ `npx tsc --noEmit` 报 `'@umijs/max' has no exported member 'request'` ⇒ 是缺 `frontend/src/.umi`（gitignore）⇒ 跑 `npx max setup` ⇒ **不是代码问题**。

## 关联

- issue #611（本次修复）· #607（v3.5 标签输入框，另一条活）
