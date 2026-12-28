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
powershell -File scripts\release\deploy-release.ps1 `
  -Server 1.2.3.4 -User root -RemoteRoot /var/www/pmdict -SubPath /web2/
```

- **认证**：优先用 **SSH key**（`-KeyFile`）；没有 key 就用**密码**
  —— 密码放在**本地未跟踪**的文件 `scripts\release\.deploy-password.txt`
  （已被 `.gitignore` 覆盖），脚本用 `SSH_ASKPASS` 把它交给 OpenSSH
  ⇒ **密码不会出现在命令行、不会进 git**。
- 做的事：打包 `frontend\dist` → `scp` 到服务器 → 远端解包到
  `<RemoteRoot><SubPath>`（**先放旁边再切换**，旧的留作回退）⇒ 打印结果。
- `-DryRun` 只打印将要执行的命令，不动手。

## 3. 服务器侧（nginx）

```nginx
location /web2/ {
    root /var/www/pmdict;                      # dist 的内容放在 web2/ 子目录下
    try_files $uri $uri/ /web2/index.html;     # SPA 回退要指到 /web2/index.html
}
```

⚠️ `location` 的路径与磁盘路径是**叠加**的：`location /web2/` + `root /var/www/pmdict`
⇒ 实际文件在 `/var/www/pmdict/web2/` ⇒ 所以上传时要传到 `web2/` **子目录**里。

## 坑（都是真踩过的）

- ⚠️ **`.bat` 必须是 CRLF 行尾**（LF 会让 cmd 解析错乱）；
- ⚠️ **`.ps1` 必须是纯 ASCII**（Windows PowerShell 5.1 按 ANSI 读无 BOM 的文件
  ⇒ 里面的中文注释会把脚本读坏）；
- ⚠️ **`build-release.bat` 里不要用 `if ... ( ... )` 块**（尤其是紧跟在
  `call npm run build` 之后）⇒ cmd 会把后面的行吞掉 ⇒ 本脚本改用 `goto` 标签；
- ⚠️ **别在 Git Bash 里跑 `PUBLIC_PATH=/web2/ npm run build`**
  （MSYS 会把 `/web2/` 转成 `C:/Program Files/Git/web2/`）。
