# Human Router for OpenCode

[简体中文](README.zh-CN.md) · [npm](https://www.npmjs.com/package/@jiqili/human-router-opencode-plugin) · [MIT](LICENSE)

**Two models. One conversation. You decide.** In the terminal, press **Enter** to use your current model or **Ctrl+Enter** to send just this prompt to a second model. The next ordinary prompt goes back to your original model and variant.

![OpenCode terminal demo: Atlas designs an index, Swift writes the SQL, and Atlas reviews it](https://raw.githubusercontent.com/jiqili/human-router-opencode-plugin/main/docs/demo.gif)

Recorded from OpenCode 2.5.1 in a pseudo-terminal, with simulated model responses and usage. Both providers can receive shared session history.

## Get started

For **OpenCode V2** (target: **2.5.1**). Install globally:

```sh
opencode plugin add @jiqili/human-router-opencode-plugin
```

1. Run `/router-config`. Choose a provider and a second model. OpenCode reuses the provider's credentials. If it's missing, connect it first with `/connect`.
2. Type a prompt. Click **[Send · Atlas]** or **[2nd · Swift]** in the terminal footer, or use the shortcuts above. The buttons show your model IDs, shortened for space.
3. Run `/router-stats` in a session to see model usage.

Some terminals send the same key code for Enter and Ctrl+Enter. Use the second button, change the shortcut, or type `/router-send your prompt`. Start a secondary turn when the session is idle. The command also works for one-off sends on Desktop.

**Desktop 2.5.1 (experimental):** In an open session, Ctrl+Enter or the model pill **switches** the composer model. Click the native Send button. The selection persists until you switch back. The pill shows the return model. Desktop follows the app language; change the binding under Settings → Shortcuts → Toggle second model.

## Terminal language and shortcut

Defaults: system locale (Chinese or English) and `ctrl+enter`. To override the terminal settings, merge this entry into `~/.config/opencode/cli.json` while keeping the server plugin installed:

```json
{
  "plugins": [
    { "package": "@jiqili/human-router-opencode-plugin", "options": { "language": "en", "shortcut": "ctrl+g" } }
  ]
}
```

Use `en` or `zh`. Combine `ctrl`, `alt` or `ctrl+alt` with optional `shift` and a letter, digit or `enter`. Use `none` for button-only operation. Choose a key your terminal can distinguish and that isn't already in use.

## Local models and custom endpoints

Choose **Custom API endpoint** in `/router-config` to supply an OpenAI-compatible base URL (e.g. `http://127.0.0.1:8000/v1`), a model ID and an optional API key. Do not append `/chat/completions`. The server must be able to reach the URL. Tool support is enabled.

Settings are stored per working directory on the OpenCode server. Switching providers preserves the custom endpoint under **Human Router**. The key is stored in server plugin storage and never prefilled. Saving a blank key removes authentication. OpenCode 2.5.1 shows key input in the terminal; Desktop masks it.

## What counts as a call?

`/router-stats` groups completed assistant steps by provider and model in the current session's available history, including earlier messages. Tool continuations can count as more than one call. Separate subagent sessions are excluded. Input, output, reasoning, cache reads/writes and estimated USD costs come from OpenCode. `—` means free or unpriced; `*` marks incomplete usage or a zero price. Check your provider for actual charges.

## Development

Use Node 24+ and run `npm ci`, `npm run check`, `npm test` and `npm run build`. This repository's `opencode.json` loads the local plugin. For another project, add the absolute path to this directory to its `plugins` array instead of the npm package.
