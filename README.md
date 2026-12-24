# Human Router · OpenCode 双模型发送

保留平时使用的模型，再选一个本地或云端模型作为备用。由你决定哪条问题发给哪一个模型；两边使用同一个 OpenCode 对话。

## 安装

适配 OpenCode **2.5.1**。全局安装：

```sh
opencode plugin add @jiqili/human-router-opencode-plugin
```

如果只想在当前项目启用，在项目的 `opencode.json(c)` 中添加：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["@jiqili/human-router-opencode-plugin"]
}
```

## 使用

1. 在 OpenCode 中运行 **`/router-config`**，先选 Provider，再选模型。列表来自当前工作目录的可用聊天模型，复用 OpenCode 已有的账号和凭据。如果云端 Provider 不在列表里，先用 **`/connect`** 连接。如果本地服务尚未加入 OpenCode，可选 **配置自定义 API 地址**，填写 OpenAI 兼容的 API 根地址（例如 `http://127.0.0.1:8000/v1`）、服务端模型 ID（例如 `Qwen/Qwen3-8B`）和可选 API Key；工具调用默认开启。可随时改选；取消会保留原配置。
2. 在终端界面输入问题，然后任选一种发送方式：

   | 操作 | 行为 |
   | --- | --- |
   | `Enter` 或 **[发送]** | 按 OpenCode 输入框当前选择的模型发送 |
   | `Ctrl+Enter` 或 **[备用发送]** | 用备用模型发送这条草稿，一次即提交；本轮结束后恢复原来的模型和变体 |
   | 空输入框按 `Ctrl+Enter` | 插入 `/router-send `，写好问题后再按 `Enter` 或点 **[发送]** |

   首页和已有会话均可用。普通换行仍可用 `Shift+Enter`。如果终端把 `Ctrl+Enter` 和 `Enter` 编码为同一个按键，可直接点按钮或输入 **`/router-send 你的问题`**。
3. 在 **OpenCode Desktop 2.5.1** 的已打开会话里，`Ctrl+Enter` 或输入框上方的 **选用备用模型** 按钮切换模型，之后点原生 **发送** 一次即可。桌面端保留选择，再点同一按钮可切回。若只想临时使用一轮，也可直接输入 `/router-send 你的问题`。

备用选择按工作目录保存在 OpenCode 服务端。自定义 API 的地址和 Key 也保存在服务端插件存储中；切到其他 Provider 后，原来的自定义模型仍可从 **Human Router** 选回。Key 不会回填到向导；重新保存自定义 API 时请填写要使用的 Key，留空则取消鉴权。OpenCode 2.5.1 的终端输入框在输入时会显示 Key，桌面端会遮挡输入。API 地址从服务端访问，勿附加 `/chat/completions`。

`/router-send` 使用 OpenCode 的原生会话和模型调用。备用发送在当前会话空闲时使用，避免接管已经开始的任务。备用模型工作期间仍可用普通发送插话，或将下一条普通消息排队；其他会话可独立工作。

## 从源码加载插件

适配 OpenCode **2.5.1**。本目录的 `opencode.json` 已启用插件。从源码使用时，在本目录运行：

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
