# PM 工作台并进 home 页（2026-12-23）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #539 · PR #554（`feat(dashboard): PM 工作台并进 home 页（总销售额→活跃项目数 · 访问量→任务完成率）`）
- **一句话**：把 #490 做的 **PM 工作台并进 home 页**（`/dashboard/analysis`）⇒ ⇒ 按 home 页原有的卡片形态改（**总销售额 → 活跃项目数** · **访问量 → 任务完成率** · 支付笔数 → 里程碑达成率 · 运营活动效果 → 红灯项目数）⇒ ⇒ **进入系统就能看到工作台** ⇒ ⇒ `/pm/dashboard` 这条路由**删掉**（不许两张工作台）。

## 状态

**已合并**（2026-12-23 合并进 `main`，squash 提交 `be1e0e30`；PR #554 · issue #539 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `be1e0e3` | **顶部四张卡**换成 PM 的四个 KPI（形态照抄原 home 页：`ChartCard` + `total` + `footer` + 内容区）⇒ 数据全部来自 #490 的 `loadDashboardSnapshot()` |
| `be1e0e3` | **下方模块**换成：健康度分布（`HealthBoard`）+ 任务状态分布（饼图）+ 项目进度概览（`ProjectProgressTable`· 按延期率倒序）+ 近期逾期里程碑清单 |
| `be1e0e3` | **删掉 eCommerce 演示数据**（`service.ts` / `demoData.ts` / `_mock.ts` / `SalesCard` / `ProportionSales` / `TopSearch` / `OfflineData` / `NumberInfo` / `Trend` / `utils`）⇒ home 页**零 mock** |
| `be1e0e3` | **删掉 `/pm/dashboard` 路由**与页面壳（`frontend/src/pages/module_pm/dashboard/`）⇒ 项目列表页工具栏与项目详情页的回链**改指 `/dashboard/analysis`** |
| `be1e0e3` | **数据层扩展**（`dashboardData.ts`）：快照多带 `projectStatusCounts` / `taskStatusCounts` / `milestoneStatusCounts` / `overdueMilestones` ⇒ ⇒ home 页的分布图与逾期清单**有真数据** |
| `be1e0e3` | **页面标题 / 面包屑**改「工作台」（`menu.dashboard.analysis`：分析页 → 工作台 / Analysis → Workbench） |
| `be1e0e3` | **两个静态守卫**：`scripts/e2e/home-pm-workbench.static.cjs`（新）+ `scripts/e2e/pm-dashboard.static.cjs`（按新事实改写） |

**下一步（具体到文件与命令）**：

```
例：若主人要求「保留 /pm/dashboard 作项目维度工作台」
    ⇒ 在 frontend/config/routes.ts 的 /pm 分组里加回那条路由（组件 './module_pm/dashboard'）
    ⇒ 恢复 frontend/src/pages/module_pm/dashboard/index.tsx（壳里渲染 <Workspace />）
    ⇒ 改 scripts/e2e/pm-dashboard.static.cjs 的 ① 段（路由存在）与 home-pm-workbench.static.cjs 的 ③ 段
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **删掉 `/pm/dashboard` 路由**（按 issue 里 PM 的建议；owner 未另行回复 ⇒ 已在 PR #554 正文写明） | 同一个系统**两张工作台** ⇒ 数据可能不一致；且 home 页本来就是菜单默认页 ⇒ ⇒ 「进入系统就能看到」自动成立 ⇒ 侧边栏入口问题（菜单由后端下发）**顺带消失** | 想保留「项目维度工作台」的人得再提一条单（改回来只要 4 处，见上面的「下一步」） |
| **⭐ 偏离 issue 的一处：把 `TopSearch` 也删了**（issue 写的是「保留不动」） | 核过代码：它 **100% 是 eCommerce mock**（标题「线上热门搜索」· 硬编码「搜索用户数 12321」·「人均搜索次数 2.7」·「周涨幅」）⇒ ⇒ 保留它 = home 页上仍有假数据 ⇒ ⇒ 与验收标准「home 页上没有 eCommerce mock 数字」直接冲突 ⇒ ⇒ **保留 = 违反验收** | 若主人确实想要一个「搜索」模块 ⇒ 需另做**真·PM 搜索**（按项目名搜索 ⇒ 进详情）⇒ 那是新功能 ⇒ 该另开单 |
| **删掉「离线数据」块**（issue 给的两个选项之一） | PM 没有「离线」概念 ⇒ ⇒ 换成**近期逾期里程碑清单**（真数据 · 与延期率分子同源）⇒ ⇒ 页面下方的表格模块不至于空掉 | 无 |
| **趋势位不编同比**（原版是「周同比 12% / 日同比 11%」） | PM 侧**没有历史快照**（后端也没有）⇒ ⇒ 编不出来 ⇒ ⇒ **宁可写当前可算的量**：活跃项目卡写「规划中 N · 进行中 M」· 任务/里程碑卡写进度条 · 红灯卡写「占活跃项目 X%」 | 无 |
| **扩展 `dashboardData.ts` 的快照**（加四份分布/清单）而不是在页面里另算 | 分布/逾期清单**只数个数**（不是口径）⇒ ⇒ 仍从共享的 `health.ts` 取判据（`isMilestoneDue` / `isMilestoneDone` / `daysBetween`）⇒ ⇒ **不构成第二份算法** ⇒ `progress-health-single-source.static.cjs` 仍绿 | 无 |
| **取数失败显示「—」而不是 0** | 0 与「没数据」含义不同（#490 已定）⇒ ⇒ home 页四张卡 **null ⇒ 「—」**（连进度条也不画 ⇒ 免得出现「0%」） | 无 |
| **`HealthBoard` 加一个 `showTitle` prop** | home 页把它放进 `Card`（标题「项目健康度分布」）⇒ ⇒ 不再画一遍块内标题（默认 `true` ⇒ #490 的页面行为**一字不变**） | 无 |

## 怎么验

```bash
# ① 前端单测（本单 #539 相关）
cd frontend && npx vitest run src/pages/dashboard/analysis src/components/pm/dashboard

# ② 整仓前端单测（133 个文件 / 1198 条）
cd frontend && npx vitest run

# ③ lint（Biome + tsc）
cd frontend && npm run lint

# ④ 静态守卫（本单 #539 新增 + 改写的）
node scripts/e2e/home-pm-workbench.static.cjs
node scripts/e2e/pm-dashboard.static.cjs
node scripts/e2e/progress-health-single-source.static.cjs

# ⑤ 全部静态守卫
npm run e2e:static
```

## 坑与提醒

- **本地要先 `npx max setup`**（worktree 里 `frontend/src/.umi` 不存在 ⇒ `tsc` 会报一堆「`@umijs/max` 没有导出 XXX」的假错 ⇒ **不是**代码坏了）。
- **`@ant-design/plots` 的饼图在 vitest 浏览器模式里能画**（本单 #539 只断言 DOM 文案 ⇒ 别去断言 canvas 里的字）。
- **`/pm/dashboard` 这个字符串**：仓里**曾经**有很多处（路由 · 项目列表页 · 详情页 · 旧守卫）⇒ 本单 #539 全部清干净 ⇒ 新守卫 `home-pm-workbench.static.cjs` 会盯着「前端不再有 `'/pm/dashboard'` 这个路由字面量」（⚠️ 认的是**带引号的路由字面量** ⇒ `@/components/pm/dashboard/…` 的 import **不算**）。
- **别把 eCommerce 的词写回 home 页的代码里**（注释里写对照说明是可以的 ⇒ 守卫只看**真代码** ⇒ 见守卫里的 `stripComments`）。
- ⭐ **e2e：home 页现在会发请求**（项目 / 任务 / 里程碑三个 list）⇒ ⇒ 真后端不在时它们会 **401 ⇒ 全局跳登录页** ⇒ ⇒ 打桩的 spec（`home-menu` / `auth-flow` / `mobile-drawer-mask` / `notify-my-stats` / `task-workspace`）都加了 `mockPmWorkbenchLists(page)`（`e2e/helpers.ts`）。
  ⚠️ **`task-workspace` 那条「载入时显示 loading」用例有个坑**：闸门拦的是任务列表接口 ⇒ **home 页也会请求它**（`page_no=1&page_size=100`）⇒ ⇒ 闸门会在首页上跑断言 ⇒ ⇒ 用 **`order_by=` 有没有**来区分（任务页的 ProTable 请求带 `order_by` · 工作台的不带）⚠️ **不能用 `page_size` 区分**（任务页也是 100）。
- **工作台的数据层是共用的** ⇒ ⇒ 改 `dashboardData.ts` 的快照结构 ⇒ **记得同步 `Workspace.test.tsx` 里的快照夹具**（否则 `tsc` 报缺字段）。
- ⛔ **`docs/pm/log.md` 没动**（那是需求人员的账本）。
