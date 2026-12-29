# 发布脚本（Windows）

对外发布**一条命令**：构建 → 自检 → 打包 → 上传 → 解包。

```cmd
REM 只要构建 + 自检（本地）
scripts\release\release.cmd /web2/

REM 构建 + 自检 + 部署到服务器
scripts\release\release.cmd /web2/ -Server 1.2.3.4 -User root ^
    -RemoteDir /usr/local/app/AiAdmin/docker/nginx/web/dist2
```

> `release.cmd` 只是 3 行的转发壳，**真正的实现是 `release.ps1`**（PowerShell 5.1 就够，不用 WSL / Git Bash）。

## 它做的五件事

| 步 | 做什么 |
| --- | --- |
| ① | 检查 Node（**≥ 24.9**） |
| ② | 用 `PUBLIC_PATH=<子路径>` 构建（cmd 语义 ⇒ **没有** Git Bash 那个 MSYS 路径转换的坑）⇒ 产物在 `frontend\dist\` |
| ③ | **自检**：`dist\index.html` 里每个 js/css 引用都必须带子路径前缀 ⇒ 不过就红 ⇒ **不许发布** |
| ④ | 打包成一个 `tar.gz` → `scp` 上传（密码走 `SSH_ASKPASS` ⇒ 不出现在命令行、不进 git） |
| ⑤ | 远端先落到 `<RemoteDir>.new`，再切换，旧的留成 `<RemoteDir>.old`（可回退） |

不给 `-Server` ⇒ 只做 ①②③（本地构建 + 自检）。

## 参数

| 参数 | 含义 | 例 |
| ---- | ---- | ---- |
| （位置参数 1） | **URL 前缀**（构建时的 `PUBLIC_PATH` + nginx 的 location） | `/web2/` |
| `-Server` / `-Port` / `-User` | 服务器 | `1.2.3.4` / `22` / `root` |
| `-RemoteDir` | 服务器上**放文件**的目录（nginx 用 `alias` 指过去） | `/usr/local/app/AiAdmin/docker/nginx/web/dist2` |
| `-KeyFile` | SSH key（**优先**，就不用密码了） | `C:\Users\me\.ssh\id_ed25519` |
| `-PasswordFile` | 密码文件（默认 `scripts\release\.deploy-password.txt`，**已被 gitignore**） | |
| `-SkipBuild` / `-DryRun` | 跳过构建 / 只打印将执行的命令 | |

⚠️ **URL 前缀与服务器目录不是一回事**：本站就是「URL 是 `/web2/` ⇒ 落到 `web/dist2` 这个目录」。

## 认证

- 优先 **SSH key**（`-KeyFile`）；
- 否则用**密码**：放在**本地未跟踪**的文件 `scripts\release\.deploy-password.txt`
  （已被 `.gitignore` 覆盖），脚本用 `SSH_ASKPASS` 把它交给 OpenSSH
  ⇒ **密码不会出现在命令行、不会进 git、不会进提交历史**。

## 服务器侧（nginx）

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

- ⚠️ **`.bat` / `.cmd` 必须是 CRLF 行尾**（LF 会让 cmd 解析错乱）；
- ⚠️ **`.ps1` 必须是纯 ASCII**（Windows PowerShell 5.1 按 ANSI 读无 BOM 的文件
  ⇒ 里面的中文注释会把脚本读坏）⇒ 脚本里的注释一律英文；
- ⚠️ **`.bat` 里不要在 `call npm run build` 之后紧跟 `if ... ( ... )` 块**
  ⇒ cmd 会把后面的行吞掉 ⇒ 本脚本改用 PowerShell 实现，没有这个坑；
- ⚠️ **别在 Git Bash 里跑 `PUBLIC_PATH=/web2/ npm run build`**
  （MSYS 会把 `/web2/` 转成 `C:/Program Files/Git/web2/`）
  ⇒ 本脚本用 PowerShell 起 npm，没有这个问题；
- ⚠️ **打包要用 Windows 的 `C:\Windows\System32\tar.exe`**（Git 的 tar 会把 `C:\...`
  当成**远程主机** ⇒ 报 `Cannot connect to C:`）。
