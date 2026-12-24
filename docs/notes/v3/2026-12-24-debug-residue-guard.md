# 加「探测残留」静态守卫 + 清掉主干里的 `frontend/probe-gan.cjs`（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #531 · PR （本单）
- **一句话**：加一条静态守卫（`scripts/e2e/no-debug-residue.static.cjs`）⇒ **「探测 / 调试残留」文件不许进仓** ⇒ 并把主干里那个一次性调试脚本 `frontend/probe-gan.cjs` 删掉。

## 状态

**已合并**（2026-12-24 合并进 `main`，squash 提交 `ecbc541`；PR #556 · issue #531 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `（本单）` | 新增 `scripts/e2e/no-debug-residue.static.cjs`（守卫 · 进 `npm run e2e:static` ⇒ 进 CI） |
| `（本单）` | 删除 `frontend/probe-gan.cjs`（一次性调试脚本 · 引入于 `a65fa0e`）⇒ 副本留在仓外 `D:/tmp/probe-gan.cjs` |
| `（本单）` | 新增本 note + `docs/notes/INDEX.md` 登记（篇数按磁盘实数修正） |

**下一步（具体到文件与命令）**：无（单子已收尾）。若日后要改守卫的模式，改 `scripts/e2e/no-debug-residue.static.cjs` 顶部的三个常量即可。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **做成独立守卫文件**（`no-debug-residue.static.cjs`）⇒ **不**并进 `directory-structure.static.cjs` | 那份守的是「**文档**与目录结构一致」；本条守的是「**文件该不该存在**」⇒ 关注点不同 ⇒ 混在一起 ⇒ 以后有人改目录结构文档的断言 ⇒ 顺手把这条也改了 | 两条守卫耦合 ⇒ 一条被改坏 ⇒ 另一条跟着失守 |
| **只看文件名 / 路径**，⛔ **不扫内容** | 内容扫描（找敏感词 / 找 `console.log`）误报率极高 ⇒ 守卫一旦常红就等于没有守卫 | 守卫变噪声 ⇒ 被人加白名单 ⇒ 慢慢就废了 |
| 规则 ③「文件名含 `probe`」**限扩展名**（`.js` / `.cjs` / `.mjs` / `.ts` / `.tsx`） | `probe` 是个普通英文词 ⇒ 不限扩展名会把 `docs/probe-notes.md` 这种**正经文档**误伤 | 误伤一次 ⇒ 有人加白名单 ⇒ 守卫名存实亡 |
| **扫文件系统**（不是 `git ls-files`） | 验收要求「**故意造**一个探测文件 ⇒ 守卫必须红」⇒ 未入库的临时文件也要能被抓到（那正是最容易漏进 PR 的那一类） | 只扫入库文件 ⇒ 工作区里的探测文件没人管 ⇒ 下一次照样混进 PR |
| **生成物目录整段跳过**（`node_modules` / `dist` / `.umi` / `build` / `coverage` / …） | 本地与 CI 的生成物里可能有大量带 `probe` 的第三方文件名 ⇒ 不跳就是误报满屏。⚠️ CI 的 checkout 里**没有**这些目录 ⇒ 所以只能「扫不到就当没有」，**不能**写成「必须存在」 | 守卫在 CI 上常红 ⇒ 被关掉 ⇒ 白做 |
| ⭐ **守卫与 note 的文件名都刻意**不含 `probe`（`no-debug-residue.static.cjs`）⇒ ⇒ **零豁免**（守卫自己也会被自己抓出来 ⇒ 哪天改名成 `probe-*.static.cjs` ⇒ 它会把自己点出来） | 守卫若叫 `no-probe-files.static.cjs` ⇒ 它自己会被规则 ③ 命中 ⇒ 要么永远红、要么加豁免名单 ⇒ 而 issue #531 的验收标准是 **`git ls-files \| grep -i probe` 为空** ⇒ ⇒ 改名 ⇒ 零豁免 + 验收标准成立 | 守卫带着豁免名单 ⇒ 豁免会被越加越多 ⇒ 慢慢形同虚设 |
| **删文件而不是「改造成正式工具」** | `probe-gan.cjs` 是**一次性**调试脚本（起 chromium · 打 `D:/tmp/gantt-now.png` · 点「新增」看弹窗）⇒ 它的价值只对作者本人那一次调试有意义 | 把它「工具化」留在仓里 ⇒ 变成第二套要维护的脚本 ⇒ 还得配 CI / 文档 ⇒ 纯负担 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/feat-531

# ① 守卫正向（应绿）
npm run e2e:static

# ② 反向验「有牙」：故意造一个探测文件 ⇒ 守卫必须红 ⇒ 删掉 ⇒ 回绿
touch frontend/src/__debug_probe.test.tsx
node scripts/e2e/no-debug-residue.static.cjs
rm frontend/src/__debug_probe.test.tsx

# ③ lint
npm run lint

# ④ 主干里 probe 残留（应为空）
git ls-files | grep -i probe
```

### 反向验证的**真实输出**（有牙）

```
$ touch frontend/src/__debug_probe.test.tsx
$ node scripts/e2e/no-debug-residue.static.cjs
② 全仓扫描（已排除生成物目录）
  ✗ 探测残留：`frontend/src/__debug_probe.test.tsx` —— 路径段 `__debug_probe.test.tsx` 以 `__debug` 开头 / 文件名 `__debug_probe.test.tsx` 含 `probe`

❌ 「探测残留不许进仓」验收断言失败：1 项（通过 12 项）
   - 探测残留：`frontend/src/__debug_probe.test.tsx` —— 路径段 `__debug_probe.test.tsx` 以 `__debug` 开头 / 文件名 `__debug_probe.test.tsx` 含 `probe`

   ⇒ 处置：删掉这些文件（或移到仓外，例如 `D:/tmp/`）⇒ 探测文件不许进主干。
$ echo $?
1
```

⇒ 删掉后回绿（`✅ 「探测残留不许进仓」验收断言全部通过（13 项）` · 退出码 `0`）。

⚠️ **守卫的判定逻辑还带一组「自检」断言**（脚本里的 ① 段 ⇒ 12 条）
⇒ 「该拦的拦下 / 不该拦的放行」**在零命中时也验得到** ⇒ ⇒ 绿的时候也能看出它没坏。

## 坑与提醒

- ⚠️ **新工作区里 `npm run lint` 会因为 `frontend/src/.umi` 没生成而报一堆 `TS2305`** ⇒ 先跑一次 `cd frontend && npx max setup` ⇒ 再 `npm run lint`（退出码 0 · 只剩 7 个既有 warning）。
- ⚠️ `frontend/login4.cjs` **也是**一次性调试脚本（真实登录 · 把 token 写进 `D:/tmp/token.txt`）⇒ **但它的文件名不含 `probe`** ⇒ 本单的模式**抓不到它** ⇒ **范围外的发现**（见下）⇒ 建议另开单处理。
- ⚠️ 守卫**不是**「扫内容找敏感词」那种 ⇒ 它**只管「这个文件该不该存在」** ⇒ 以后想加模式，改脚本顶部三个常量即可。
