# Human Router for OpenCode

[简体中文](README.zh-CN.md) · [npm](https://www.npmjs.com/package/@jiqili/human-router-opencode-plugin) · [MIT](LICENSE)

**Two models. One conversation. You decide.** In the terminal, press **Enter** to use your current model or **Ctrl+Enter** to send just this prompt to a second model. The next ordinary prompt goes back to your original model and variant.

![OpenCode terminal demo: Atlas designs an index, Swift writes the SQL, and Atlas reviews it](https://raw.githubusercontent.com/jiqili/human-router-opencode-plugin/main/docs/demo.gif)

Recorded from OpenCode 2.5.1 in a pseudo-terminal, with simulated model responses and usage. Both providers can receive shared session history.

## Get started

For **OpenCode V2** (target: **2.5.1**). Install globally:

```sh
opencode plugin add @jiqili/human-router-opencode-plugin@latest
```

`@latest` enables automatic updates. If Desktop shows `RPC is unavailable: human-router`, run `opencode plugin list` from the affected project. The server plugin must be active in that directory even when the button is visible. Allow time for package installation, then retry `/router-config`.

1. Run `/router-config`. Filter the terminal list by provider, model name or ID. OpenCode reuses the provider's credentials. If it's missing, connect it first with `/connect`.
2. Type a prompt. Click **[↑ 2nd · Swift]** on the left or **[↑ Send · Atlas]** on the right, or use the shortcuts above. Compact mode hides model IDs. During generation click **■ Stop** on the active side; the other button is muted and disabled.
3. Run `/router-stats` in a session to see model usage.

Some terminals send the same key code for Enter and Ctrl+Enter. Use the second button, change the shortcut, or type `/router-send your prompt`. Shortcuts can steer a running session even while the other button is disabled. The selected model takes over at the next agent step. An in-flight tool or model call may finish first. The original model and variant are restored when the session finishes.

**UI tests:** `npm test` exercises Rune controls with mocked host services. `npm run test:tui` (Bun 1.4.0) renders the OpenTUI footer at 30 and 80 columns and simulates clicks with mocked OpenCode services. Both run in CI. On Windows, `./scripts/check-desktop.ps1` reads the visible English or Chinese Desktop composer via UI Automation. Run it during a secondary reply to check overlay bounds. It never clicks or sends. Verify real click interception and OS shortcuts separately.

**Desktop (Rune 2.6.7):** Allow `server-write` and run `/router-config` once. `Enter` sends to the primary model; `Alt+Enter` sends to the second model. Set the general follow-up behavior to **Steer** for native Enter to take over during generation. Queue keeps its normal behavior. `/router-stats` shows session usage.

**Attachments:** Primary sends use the native composer. For pasted images with `@` labels, mentions, and attachment-only drafts, the gray arrow or `Alt+Enter` inserts `/router-send ` before the existing draft. Confirm with `Enter` (or the indicated alternate shortcut in Queue mode). Rune 1.22 cannot list attachments or submit the native composer from a plugin. When a file appears only as a card alongside plain text, choose **Human Router → Send with attachments to second model** in the command palette before confirming. Direct text submission cannot detect that card. Inline files require a compatible model; native slash commands may omit path-only references, comments and quotes.

On Windows, Rune also assigns `Alt+Enter` to **Queue first** by default. In **Settings → Shortcuts**, move that native action to `Ctrl+Alt+Enter` (or another unused shortcut) to free `Alt+Enter` for Human Router.

The left button is disabled while the primary model runs. During a turn started with the left button or `Alt+Enter`, the right button grays out and blocks clicks. Use the left Stop button to interrupt. The overlay is enabled on compatible Rune hosts and has been tested on 2.6.7. It passes normal clicks through and does not block keyboard commands or other clients.

The **OpenCode compatibility** GitHub Actions workflow checks npm's latest stable versions daily at 03:23 UTC, skipping cached successful version and commit combinations. PRs and manual runs always test. It checks the source build and tests, matching Rune types, local mock submission, interruption and restoration on the real CLI, and the published server plugin's activation and settings RPC. Scheduled failures open one issue per host version while unresolved. After upgrades, verify alignment, blocked clicks and `Enter`/`Alt+Enter` bindings in Desktop.

To pin an npm release of Human Router, use `@jiqili/human-router-opencode-plugin@<version>` in the `plugins` array of `opencode.json(c)`. This pins the plugin package, not the Desktop app. When loading from source, check out a specific release tag or commit instead.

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

## Browser UI (OpenCode 2.5.1)

`opencode pair` prints a one-time link to the background service. `opencode serve --hostname 127.0.0.1 --port 4096` can also start a separate API and web server, which may require its own authentication. Open a session in a directory with the server plugin enabled.

**Without an extension**, run `/router providerID/modelID` to select a listed model (only the first slash separates the provider), then `/router-send your prompt`. Existing directory settings from the TUI or Desktop work too.

**For composer buttons**, run `npm ci` and `npm run build` from source. Choose one:

- Chrome or Edge: open `chrome://extensions` or `edge://extensions`, enable Developer mode, choose **Load unpacked** and select `dist/web`.
- Userscript manager: import `dist/web/human-router.user.js`. For LAN or HTTPS pairing, add the specific site's match pattern in the manager, e.g. `http://192.168.1.10/*`.

Refresh the page and open an existing session. Defaults match HTTP localhost and 127.0.0.1 on any port. Only same-origin servers are supported. **Settings** selects a model or a custom endpoint; **Usage** reports session totals. Click **2nd** or press `Ctrl+Enter` to send a text draft once with the second model. Use the native send button for ordinary messages. Rebuild and reload the extension and page after updates.

## Local models and custom endpoints

Choose **Custom API endpoint** in `/router-config` to supply an OpenAI-compatible base URL (e.g. `http://127.0.0.1:8000/v1`), a model ID and an optional API key. Do not append `/chat/completions`. The server must be able to reach the URL. Tool support is enabled.

Settings are stored per working directory on the OpenCode server. Switching providers preserves the custom endpoint under **Human Router**. The key is stored in server plugin storage and never prefilled. Saving a blank key removes authentication. OpenCode 2.5.1 shows key input in the terminal; Desktop masks it.

## What counts as a call?

`/router-stats` groups completed assistant steps by provider and model in the current session's available history, including earlier messages. Tool continuations can count as more than one call. Separate subagent sessions are excluded. Input, output, reasoning, cache reads/writes and estimated USD costs come from OpenCode. `—` means free or unpriced; `*` marks incomplete usage or a zero price. Check your provider for actual charges.

## Development

Use Node 24+ and run `npm ci`, `npm run check`, `npm test` and `npm run build`. To test source without a global installation, copy `opencode.example.json` to `opencode.json` in this checkout. If installed globally, switch the global plugin entry from the npm package to the absolute checkout path for development. Loading both copies causes a duplicate plugin ID.
