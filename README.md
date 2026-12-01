# 大纲 · 纯文本笔记

手机端用的纯文本大纲笔记。单文件、零依赖、离线可用：**你写的每一行就是大纲的一项，缩进用 2 个空格**，没有隐藏数据库，随时导出成 `.txt` / `.md`。

在线版：**https://lzh0394.github.io/outliner/**（源码：https://github.com/lzh0394/outliner）

![手机端界面](shots/05-light-folded.png)

## 快速开始

**直接在电脑上打开**：双击 `index.html` 即可（数据存在当前浏览器）。

**在手机上用（推荐）**：电脑和手机连同一个 Wi-Fi，然后：

```bash
node serve.mjs          # 或 npm start
```

终端会打印局域网地址，例如 `http://192.168.1.8:4173/`，在手机浏览器输入即可。想固定下来就用手机浏览器的「添加到主屏幕」。

**部署**：把整个目录丢到任意静态托管（GitHub Pages、Vercel、Cloudflare Pages 等）。HTTPS 下会自动注册 Service Worker，断网也能打开，并可安装为 PWA。

## GitHub Pages 部署

当前仓库已经启用 Pages：`main` 分支根目录，带 `.nojekyll`，HTTPS 强制开启。重新发布只需推送 `main`：

```bash
git push origin main
```

首次从零部署时（本仓库实际使用的命令）：

```bash
git init -b main
git add -A && git commit -m "init"
gh repo create outliner --public --source=. --remote=origin --push
gh api --method POST repos/lzh0394/outliner/pages -f "source[branch]=main" -f "source[path]=/"
```

注意：GitHub 默认开启邮箱隐私保护，提交作者必须使用 `ID+用户名@users.noreply.github.com`，否则推送会被 `GH007` 拒绝。本项目已在仓库内配置 noreply 邮箱。

设置页底部会显示构建时间，可用来确认主屏幕上的 App 是否已经更新；Service Worker 的缓存版本号变更时会自动清理旧缓存。

## 怎么用

| 操作 | 效果 |
| --- | --- |
| 回车 | 新建同级一项；空行回车不新建，嵌套空行只退回上一级 |
| 行首按空格 | 缩进一级（手机上不用找 Tab；空格不会写进正文） |
| Tab / Shift+Tab | 增加 / 减少缩进（L1–L10，最多 10 级） |
| 行首退格 | 先退一级；已在最外层则并入上一行 |
| 点左侧圆点 | 折叠 / 展开这一支；折叠后显示子孙项数 |
| 底部 ⤺ ⤻ | 撤销 / 重做 |
| 底部 ⇤ ⇥ | 减少 / 增加缩进（对选中多行同时生效） |
| 底部 ⌃⌄ | 折叠全部 / 展开全部 |
| 顶部 🔍 | 查找，回车跳下一个 |
| Alt+↑ / Alt+↓ | 整块上移 / 下移（桌面端） |

行首的空格不会被写进正文，缩进只由层级表示。把光标放在行首按空格：这一行还能缩进时就直接缩进一级，和 Tab 等价；继续按空格会继续逐级缩进，直到结构允许的上限（上一行深度 + 1，最多 10 级）。不能缩进时（第一行、已到上限）空格被直接吞掉，不会留下任何字符。空行和有内容的行都适用。

顶栏的标题来自**第一行文字**，改第一行就是改名。左上角 ☰ 管理多篇笔记；右上角 ⋯ 里可以分享、导出、导入、整理格式和调主题字号。

## 数据格式

就是纯文本，2 空格一级：

```text
周计划
  工作
    完成大纲笔记
    评审设计稿
  生活
    跑步三次
```

- 第一行即标题，空行在保存时会被去掉尾部空白。
- 行首不允许空格，避免正文和层级互相污染；导入时行首空格会被换算成层级。
- 导入时兼容 `-`、`*`、`1.` 等 Markdown 列表符号，4 空格缩进也能识别。
- 导出 `.md` 会写成标准 Markdown 列表。
- 每篇笔记是一个独立的纯文本记录，按文档 id 存在浏览器 `localStorage` 里。

## 文件说明

| 文件 | 作用 |
| --- | --- |
| `index.html` | 全部界面与逻辑，单文件、无构建 |
| `manifest.webmanifest` / `sw.js` | PWA 安装与离线缓存 |
| `icon.svg` / `icon-*.png` | 图标 |
| `serve.mjs` | 零依赖局域网静态服务器 |
| `tools/cdp.mjs` | 极简 Chrome DevTools 协议驱动 |
| `tools/test.mjs` | 手机视口端到端测试 |
| `tools/file-smoke.mjs` | `file://` 直开冒烟测试 |
| `tools/offline-smoke.mjs` | Service Worker 断网可用性测试 |
| `tools/pages-smoke.mjs` | 线上 Pages 的编辑 / SW / 断网验证 |
| `tools/icons.mjs` | 由 SVG 生成 PNG 图标 |

## 开发与测试

需要本机有 Chrome 或 Edge（会以无头模式启动，不动你的日常浏览器）。

```bash
npm test            # 真实键盘/点击流程 + 截图
npm run offline     # 安装 Service Worker 后断网重载
npm run pages       # 验证线上 GitHub Pages（含断网）
npm run icons       # 重新生成图标
```

测试覆盖：回车/Tab/退格/撤销/折叠/刷新持久化/查找/多笔记/删除/整理格式/跨行选择/输入法换行/空行双击空格缩进/保存状态，截图输出到 `shots/`。

## 边界与注意

- 数据只在本机浏览器里，没有云同步。**清除浏览器数据会连笔记一起清除**，重要内容请用「导出 .txt」备份。
- iOS 上通过文件下载得到的 `.txt` 可能进入「文件」App；想直接粘贴到别处就用「复制全文」。
- 局域网 `http://` 下不能启用 Service Worker（浏览器安全限制），离线能力需要 HTTPS 或 `localhost`。
- 这是刻意做窄的产品：不做富文本、不做图片、不做标签系统，只保证大纲输入和纯文本可带走。
