# 发布脚本（Windows）

对外发布的两步：**构建** + **部署**。两个脚本都在本目录，**纯 Windows**（cmd + PowerShell 5.1 即可，不需要 WSL / Git Bash）。

## 1. 构建

```cmd
scripts\release\build-release.bat            :: 根路径部署（/）
scripts\release\build-release.bat /web2/     :: 子路径部署（/web2/）
scripts\release\build-release.bat web2       :: 同上（自动规范化成 /web2/）
```

产物固定在 **`frontend\dist\`**。

脚本做三件事：

1. 检查 Node（**≥ 24.9**）；
2. 用 `PUBLIC_PATH=<子路径>` 构建（cmd 语义 ⇒ **没有** Git Bash 那个 MSYS 路径转换的坑）；
3. **自检**：`dist\index.html` 里每个 js/css 引用都必须带子路径前缀 ⇒ 不过就红 ⇒ **不许发布**。

> ⚠️ **为什么必须带 `PUBLIC_PATH`**：不带 ⇒ 产物里资源引用是**根路径**
> （`/_project__frontend_xxx.css`）⇒ 站点在 `/web2/` 时浏览器去**根路径**要资源
> ⇒ nginx 回退 `index.html`（`text/html`）⇒ 浏览器报
> **「MIME type ('text/html') is not executable」**。

## 2. 部署（给我服务器信息，我来做）

```powershell
powershell -File scriptseleasedeploy-release.ps1 `
  -Server 1.2.3.4 -User root -SubPath /web2/ -RemoteDir /usr/local/app/AiAdmin/docker/nginx/web/dist2
```

⚠️ **两个路径不是一回事**：

| 参数 | 含义 | 例 |
| ---- | ---- | ---- |
| `-SubPath` | **URL 前缀**（构建时的 `PUBLIC_PATH` + nginx 的 location） | `/web2/` |
| `-RemoteDir` | 服务器上**放文件**的目录（nginx 用 `alias` 指过去） | `/usr/local/app/AiAdmin/docker/nginx/web/dist2` |

⇒ 两者可以完全不一样（本站就是：URL 是 `/web2/` ⇒ 落到 `web/dist2` 这个目录）。

- **认证**：优先用 **SSH key**（`-KeyFile`）；没有 key 就用**密码**
  —— 密码放在**本地未跟踪**的文件 `scriptselease.deploy-password.txt`
  （已被 `.gitignore` 覆盖），脚本用 `SSH_ASKPASS` 把它交给 OpenSSH
  ⇒ **密码不会出现在命令行、不会进 git**。
- 做的事：打包 `frontenddist` → `scp` 到服务器 → 远端解包到
  `<RemoteDir>`（**先落旁边再切换**，旧的留作回退）⇒ 打印结果。
- `-DryRun` 只打印将执行的命令，不动手。

## 3. 服务器侧（nginx）

本仓**没有**服务器上的 nginx 配置（它在服务器上，随站点维护）。本站的写法是
**`alias` + 子路径**：

```nginx
location /web2 {
    alias /usr/share/nginx/html/web/dist2;
    try_files $uri $uri/ /web2/index.html;   # ⚠️ 回退必须指回 /web2/index.html
}
```

⚠️ **回退路径必须指回自己的子路径**（`/web2/index.html`）：
写成 `/web/index.html` 时，**深路由刷新会返回另一个站点的首页**
⇒ 浏览器于是按那份首页去**根路径**要资源 ⇒ 404 ⇒ 又回退成 `index.html`
⇒ **浏览器报「MIME type ('text/html') is not executable」**。
（本站就是这个坑：nginx 的 `location /web2` 曾写成 `try_files ... /web/index.html`。）

⚠️ `alias` 与磁盘路径是**叠加**的：`location /web2` + `alias .../web/dist2`
⇒ `/web2/x.css` ⇒ `.../web/dist2/x.css` ⇒ ⇒ 上传时要传到 **`dist2` 目录里**。

## 坑（都是真踩过的）

- ⚠️ **`.bat` 必须是 CRLF 行尾**（LF 会让 cmd 解析错乱）；
- ⚠️ **`.ps1` 必须是纯 ASCII**（Windows PowerShell 5.1 按 ANSI 读无 BOM 的文件
  ⇒ 里面的中文注释会把脚本读坏）；
- ⚠️ **`build-release.bat` 里不要用 `if ... ( ... )` 块**（尤其是紧跟在
  `call npm run build` 之后）⇒ cmd 会把后面的行吞掉 ⇒ 本脚本改用 `goto` 标签；
- ⚠️ **别在 Git Bash 里跑 `PUBLIC_PATH=/web2/ npm run build`**
  （MSYS 会把 `/web2/` 转成 `C:/Program Files/Git/web2/`）。
