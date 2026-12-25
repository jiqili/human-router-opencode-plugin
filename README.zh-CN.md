# Human Router · OpenCode 双模型发送

[English](README.md) · [npm](https://www.npmjs.com/package/@jiqili/human-router-opencode-plugin) · [MIT](LICENSE)

保留平时使用的模型，再选一个本地或云端模型作为备用。由你决定哪条问题发给哪一个模型；两边使用同一个 OpenCode 对话。

![在同一会话中用第二模型写 SQL，再回到主模型审查](https://raw.githubusercontent.com/jiqili/human-router-opencode-plugin/main/docs/demo.gif)

演示来自真实 OpenCode 2.5.1 终端，使用模拟模型和用量数据。会话历史可能随请求发送给两个服务。

## 安装

适配 OpenCode **2.5.1**。全局安装：

```sh
opencode plugin add @jiqili/human-router-opencode-plugin@latest
```

`@latest` 开启自动更新。如果 Desktop 显示 `RPC is unavailable: human-router`，请在出错的项目目录运行 `opencode plugin list`。即使窗口里有按钮，当前目录也需要加载服务端插件。首次安装完成后再试 `/router-config`。

如果只想在当前项目启用，在项目的 `opencode.json(c)` 中添加：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["@jiqili/human-router-opencode-plugin@latest"]
}
```

## 使用

1. 在 OpenCode 中运行 **`/router-config`**，在终端按服务商、模型名或 ID 筛选，支持用空格组合关键词。列表来自当前工作目录的可用聊天模型，复用 OpenCode 已有的账号和凭据。如果云端 Provider 不在列表里，先用 **`/connect`** 连接。如果本地服务尚未加入 OpenCode，可选 **配置自定义 API 地址**，填写 OpenAI 兼容的 API 根地址（例如 `http://127.0.0.1:8000/v1`）、服务端模型 ID（例如 `Qwen/Qwen3-8B`）和可选 API Key；工具调用默认开启。可随时改选；取消会保留原配置。
2. 在终端界面输入问题，然后任选一种发送方式：

   | 操作 | 行为 |
   | --- | --- |
   | `Ctrl+Enter` 或左侧 **[↑ 备用 · 模型名]** | 用备用模型发送这条草稿，本轮结束后恢复原来的模型和变体 |
   | `Enter` 或右侧 **[↑ 发送 · 模型名]** | 按 OpenCode 输入框当前选择的模型发送 |

   紧凑模式隐藏模型名。回复期间，点击运行一侧的 **■ 停止** 可中断请求，另一侧变灰并禁用。

   首页和已有会话均可用。普通换行仍可用 `Shift+Enter`。如果终端把 `Ctrl+Enter` 和 `Enter` 编码为同一个按键，可直接点按钮或输入 **`/router-send 你的问题`**。
3. 在 **OpenCode Desktop（Rune 2.6.7）** 中允许 `server-write` 权限，首次用 `/router-config` 设置备用模型。按 `Enter` 使用主模型；按 `Alt+Enter` 使用备用模型。在常规设置中将后续消息行为设为 **Steer（插话）**，即可在运行中用原生 `Enter` 切回主模型。选择 Queue 时原生发送会排队。用量统计用 `/router-stats`。

   **附件：** 主模型沿用原生发送。粘贴图片后正文中有 `@` 标记、使用提及或只附文件时，点击灰色箭头或按 `Alt+Enter` 会在原草稿前插入 `/router-send `。按 `Enter` 确认（排队模式下按提示使用另一提交快捷键）。Rune 1.22 不允许插件枚举附件或直接提交原生输入框。若正文是普通文字，附件只显示为独立卡片，请从命令面板选择 **Human Router → 使用备用模型发送附件** 后确认，直接发送文字无法识别这种卡片。模型需支持相应文件类型；原生斜杠命令可能省略仅有路径的引用、批注和引用卡片。

   Windows 上 Rune 默认也将 `Alt+Enter` 分配给原生的 **Queue first（排到队首）**。在 **Settings → Shortcuts** 中将该操作改为 `Ctrl+Alt+Enter` 或其他空闲快捷键，把 `Alt+Enter` 留给 Human Router。

   主模型运行时，左侧备用按钮禁用。通过左侧按钮或 `Alt+Enter` 发送后，右侧主按钮变灰并拦截点击，使用左侧停止按钮中断回复。覆盖层在兼容 Rune 插件接口的版本中默认启用，已在 2.6.7 实测。正常点击由原生控件处理，键盘和其他客户端不受覆盖层限制。

   GitHub Actions 的 **OpenCode compatibility** 每天 03:23 UTC 检查 npm 最新稳定版，跳过已通过的相同版本和提交组合。PR 和手动运行始终测试。检查包括源码测试和构建、对应版本 Rune 类型、真实 CLI 下的本地模拟发送、停止和恢复，以及 npm 已发布插件的服务端加载和设置 RPC。定时检查失败时按宿主版本创建 Issue 并去重。升级后仍需在桌面端确认按钮对齐、禁用时点击不会穿透、`Enter` 和 `Alt+Enter` 无冲突。

   如需固定 Human Router 的 npm 发布版本，可在 `opencode.json(c)` 的 `plugins` 数组中填写 `@jiqili/human-router-opencode-plugin@<版本号>`。这只固定插件版本；从源码加载时，固定仓库的发布标签或提交。

## 浏览器 Web UI（OpenCode 2.5.1）

`opencode pair` 为后台服务生成一次性连接链接；`opencode serve --hostname 127.0.0.1 --port 4096` 也能独立启动 API 和网页。请在已启用插件的服务和项目目录下打开会话，独立服务可能需要单独认证。

**无需浏览器扩展**：输入 `/router ProviderID/模型ID` 选择该目录已有的备用模型（仅第一个 `/` 分隔 Provider），再输入 `/router-send 你的问题`。已在终端或桌面端配置的备用模型可直接使用。

**输入框按钮**：从源码运行 `npm ci`、`npm run build` 后，任选一种安装方式：

- Chrome / Edge：打开 `chrome://extensions` 或 `edge://extensions`，开启开发者模式，点击「加载已解压的扩展程序」，选择 `dist/web` 文件夹。
- 支持用户脚本的浏览器：把 `dist/web/human-router.user.js` 导入用户脚本管理器。局域网或 HTTPS 配对地址需在脚本管理器中添加该站点的匹配规则，例如 `http://192.168.1.10/*`。

刷新网页并打开已有会话。默认匹配 `http://127.0.0.1` 和 `http://localhost` 的任意端口，仅支持页面同源的服务。点击「配置」选择模型或填写自定义 API，点击「用量」查看当前会话统计。输入文字后点击「备用」或按 `Ctrl+Enter` 仅发送这一轮；普通发送使用原生按钮。插件复用网页登录和服务端配置。更新源码后重新构建、重新加载扩展并刷新页面。

## 终端语言与快捷键

**界面测试**：`npm test` 在模拟宿主中测试 Rune 控件；`npm run test:tui`（Bun 1.4.0）使用 OpenTUI 渲染 30 列和 80 列终端并模拟点击，OpenCode 服务由测试替代。两者都在 CI 中运行。Windows 上可运行 `./scripts/check-desktop.ps1` 只读检查可见的中英文桌面输入框，备用回复期间还会检查遮罩范围。脚本不点击、不发送；点击穿透和系统快捷键需另行实测。

默认跟随系统语言（中文或英文），快捷键为 `Ctrl+Enter`。需要覆盖终端设置时，保留已安装的服务端插件，在 `~/.config/opencode/cli.json` 中合并以下条目：

```json
{
  "plugins": [
    { "package": "@jiqili/human-router-opencode-plugin", "options": { "language": "zh", "shortcut": "ctrl+g" } }
  ]
}
```

语言支持 `zh`、`en`。快捷键用 `ctrl`、`alt` 或 `ctrl+alt`，可追加 `shift`，再配合字母、数字或 `enter`。`none` 关闭快捷键。请避开终端和其他命令已占用的组合。

## 用量统计

在当前会话输入 `/router-stats`。按 Provider 和模型汇总已完成的助手步骤、输入、输出、推理、缓存读写 Token 和 OpenCode 记录的估算美元费用。工具续跑可能产生多次调用。仅统计当前会话可读取的历史，包括安装前的消息，不包含独立子会话。`—` 表示免费或没有定价，`*` 表示用量缺失或价格为零，实际费用以服务商账单为准。

备用选择按工作目录保存在 OpenCode 服务端。自定义 API 的地址和 Key 也保存在服务端插件存储中；切到其他 Provider 后，原来的自定义模型仍可从 **Human Router** 选回。Key 不会回填到向导；重新保存自定义 API 时请填写要使用的 Key，留空则取消鉴权。OpenCode 2.5.1 的终端输入框在输入时会显示 Key，桌面端会遮挡输入。API 地址从服务端访问，勿附加 `/chat/completions`。

`/router-send` 使用 OpenCode 的原生会话和模型调用。运行期间按钮保持互斥，快捷键可以插话。选中的模型从 Agent 下一步开始接管，正在执行的工具或模型请求可能会先完成。任务结束后恢复原主模型和推理档位；其他会话独立运行。

## 从源码加载插件

未全局安装时，可将本目录的 `opencode.example.json` 复制为 `opencode.json` 以测试源码。已全局安装时，开发期间可将全局 npm 条目替换为本仓库绝对路径。两份同时加载会造成插件 ID 冲突。从源码使用时，在本目录运行：

```sh
npm ci
npm run build
```

在目标项目的 `opencode.json(c)` 的 `plugins` 数组中加入**本插件目录的绝对路径**。要在所有项目和 Desktop 中加载，用 `~/.config/opencode/opencode.json(c)`：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/human-router-opencode-plugin"]
}
```

保留已有的插件条目。配置会自动加载，也可在 OpenCode 中运行 `/reload`。无需再往 `cli.json` 添加一次。开发验证使用 `npm run check` 和 `npm test`（Node 24+）。
