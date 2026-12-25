# 项目成员优化：创建人自动是管理者 + 负责人不可移除（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #593 · PR （本单）
- **一句话**：**创建项目**时负责人默认是**我**，创建成功后**自动把创建人加进成员**（角色 = 管理者）；**项目负责人那一行不渲染「移除」**（谁都删不了）。

## 状态

**已完成**（分支 `feat/593-project-member-owner` · 提交 `0d7d8604`）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `0d7d8604` | `frontend/src/utils/…`（无）—— 见下：① 新增 `frontend/src/components/pm/project/createProjectWithOwner.ts`：**创建项目 ⇒ 自动加创建人为 `manager`**（两次请求 + 失败兜底 ⇒ 抽成模块才好测）② `ProjectModalForm.tsx`：新增态 `owner_id` **默认当前登录用户**（`useModel('@@initialState')`）· 编辑态**不覆盖** ③ `ProjectListView.tsx`：`create` 换成 `createProjectWithOwnerAsMember` ④ `MembersTab.tsx`：新增 `ownerId` prop ⇒ **负责人那一行不渲染「移除」**（渲染一个「负责人」提示）⑤ `detail.tsx`：把 `project.owner_id` 传给 `MembersTab` ⑥ `requestErrorConfig.ts`：**新增 `skipSuccessMessage`**（按请求的开关）⑦ `services/api/pm/project.ts`：`addProjectMember` 可传 `options`（`skipSuccessMessage` / `skipErrorHandler`） |
| `0d7d8604` | 测试：`createProjectWithOwner.test.ts`（**新增** 4 条）· `ProjectModalForm.test.tsx`（+2 条：默认当前用户 / 编辑态不覆盖 · 顺带把 `@umijs/max` 掉）· `MembersTab.test.tsx`（+3 条：负责人行无移除 / 其他行有 / 无权限仍无操作列）· e2e `pm-project.spec.ts`（成员那组：初始成员可传 · 移除改成移除**李四** · **新增**「负责人那一行没有移除按钮」） |

**下一步**：无（本单做完；合并与关 issue 由协调者做）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **「创建 + 加成员」抽成 `createProjectWithOwner.ts`** | 里面有**两次请求** + **一条失败兜底** ⇒ 塞在视图组件里既难读又难测（点表单才能触发）⇒ ⇒ 抽成模块 ⇒ 单测直接调 | 写在组件里 ⇒ 只能靠点表单测（脆）或者**没测试** |
| **请求层新增 `skipSuccessMessage`**（按请求的开关） | 「一次用户操作 ⇒ 两个 POST」⇒ 请求层会弹**两条成功提示** ⇒ issue 明确要求「不要弹两个成功提示」⇒ ⇒ 已有 `skipUnauthorized` 这个同款开关 ⇒ 加一个同款的最省事 | 弹两条「成功」⇒ 用户懵 ⇒ 或者自己造一套「静默提示」的机制 ⇒ **两份** |
| **加成员失败时 `skipErrorHandler` + 自己给可读提示** | 请求层的通用错误文案（「请求失败」）不够可读 ⇒ ⇒ 自己说「项目已创建，但把创建人加入成员失败…」⇒ ⇒ **只一条**错误提示 | 两条错误提示 ⇒ 或者静默失败（用户以为加上了） |
| **加成员失败 ≠ 项目没创建成功** | 项目**确实建出来了** ⇒ ⇒ **不抛**、照常返回后端那份响应 ⇒ 弹窗正常关闭 | 抛出去 ⇒ 弹窗不关 ⇒ 用户以为项目没建成 ⇒ **再点一次创建 ⇒ 建两个项目** |
| **负责人判据是 `record.user_id === ownerId`**（**不是**「是不是我」） | 人澄清：「项目负责人是不能删除的，**谁都**删除不了」⇒ ⇒ 判据必须是**项目负责人**，与当前登录用户无关 | 用「是不是我」⇒ 别人（管理员）照样能把负责人删掉 ⇒ 没解决问题 |
| **那一行**不渲染**「移除」**（不是 disabled） | 与仓里既有的口径一致（「没有权限 ⇒ 整个按钮不渲染」，不是 disabled） | disabled ⇒ 用户点了没反应 ⇒ 以为坏了 |
| **那一行显示一个「负责人」提示** | 光秃秃没有按钮 ⇒ 用户不知道是**规则**还是**坏了** ⇒ ⇒ 一行小字说明 | 没有提示 ⇒ 用户以为按钮丢了 |
| **负责人 id 由详情页传入**（`MembersTab` 不自己取详情） | 成员页签**只管成员** ⇒ 负责人是**项目**的属性 ⇒ ⇒ 由 `detail.tsx` 传（它已经有项目数据）⇒ ⇒ 组件不重复请求 | 组件自己再取一遍详情 ⇒ 多一个请求 ⇒ 两处口径 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/dev-593

# ① 单测
cd frontend && npx vitest run src/components/pm/project src/pages/module_pm/project

# ② 类型 + lint + 静态守卫
cd .. && npm run lint && npm run e2e:static

# ③ e2e（先 build）
cd frontend && npm run build && npx playwright test e2e/pm-project.spec.ts
```

实测（本地）：单测 **1285 条全绿** · `npm run lint` 通过 · `npm run e2e:static` **40 条全绿** · e2e `pm-project` **27 条全绿**。

## 坑与提醒

- ⚠️ **工作区里 `npm run build` 会失败**（1063 个 `Module not found`）：工作区的 `frontend/node_modules` 是**指向主 checkout 的 junction** ⇒ **utoopack 解析不过** ⇒ ⇒ 构建冒烟要在**主 checkout** 里做（签出分支文件 → build → 拷 `dist` 回工作区 → 跑 e2e）。
- ⚠️ **签出分支文件会「暂存」它们** ⇒ 收尾要 `git restore --staged <路径>`；**新增**的文件（`createProjectWithOwner.ts` 等）`git checkout main -- …` **不会**删 ⇒ **记得手动删**（否则主 checkout 脏）。
- ⚠️ **e2e 里项目的 `owner_id` 是 1、张三的 `user_id` 也是 1** ⇒ ⇒ 张三**就是负责人** ⇒ ⇒ 原来那条「移除成员」用例（移除张三）**必须改成移除李四**（否则新口径下那条用例必红）。
- ⚠️ **`ProjectModalForm` 现在用了 `useModel`** ⇒ ⇒ 它的单测**必须把 `@umijs/max` 掉**（不然会把 umi 的整个 CLI 拖进浏览器测试环境）。
- 📌 **范围外的发现**：`ModuleModalForm` 里那个「所有者 / owner」角色档**没被用到**（本单用的是 `manager`）⇒ 字典里五档（浏览者/成员/执行者/管理者/所有者）里的「所有者」档目前是空的角色 ⇒ 以后要么用起来、要么跟需求人员确认能不能删。
