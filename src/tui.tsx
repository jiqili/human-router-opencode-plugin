/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui"
import { TextareaRenderable } from "@opentui/core"
import { Show } from "solid-js"
import { configure } from "./configure.ts"
import { Router, SEND_COMMAND, errorText } from "./settings.ts"

export default Plugin.define({
  id: "human-router.tui",
  setup(ctx) {
    const location = () => ctx.location ?? ctx.data.location.default()
    const rpc = ctx.client.rpc(Router)
    const warn = (message: string) => ctx.ui.toast.show({ message, variant: "warning" })
    let configuring = false

    async function openSettings() {
      if (configuring) return
      configuring = true
      try {
        const scope = location()
        const saved = await configure(ctx.client, scope.directory, ctx.ui.dialog)
        if (!saved) return
        await ctx.data.location.model.sync(scope)
        ctx.ui.toast.show({ message: `备用模型已保存：${saved.providerID}/${saved.id}`, variant: "success" })
      } catch (error) {
        ctx.ui.toast.show({ message: errorText(error), variant: "error" })
      } finally {
        configuring = false
      }
    }

    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [{
        id: "human-router.configure",
        title: "配置备用模型",
        group: "Human Router",
        slash: { name: "router-config" },
        palette: true,
        run: openSettings,
      }],
    }))

    ctx.ui.slot({
      append: "prompt.footer",
      render(footer) {
        let checking = false
        function sendExtra() {
          if (ctx.keymap.mode.current() !== "base" || footer.mode !== "normal") return false
          const editor = ctx.renderer.currentFocusedEditor
          if (!(editor instanceof TextareaRenderable)) return false
          if (checking || configuring) return
          if (footer.sessionID && ctx.data.session.status(footer.sessionID) === "running") {
            warn("请等当前回复结束后再使用备用模型。")
            return
          }
          if (!ctx.data.location.command.list(location())?.some((cmd) => cmd.name === SEND_COMMAND)) {
            warn("备用发送命令尚未就绪，请稍后重试。")
            return
          }
          const directory = location().directory
          const sessionID = footer.sessionID
          const text = editor.plainText
          checking = true
          void rpc.settings({}, { location: { directory } }).then((settings) => {
            if (ctx.keymap.mode.current() !== "base" || footer.mode !== "normal" || footer.sessionID !== sessionID ||
                location().directory !== directory || ctx.renderer.currentFocusedEditor !== editor || editor.plainText !== text) return
            if (!settings) {
              void openSettings()
              return
            }
            const prefix = `/${SEND_COMMAND} `
            if (!text.startsWith(prefix)) {
              // Inserting moves the existing attachment and mention extmarks.
              editor.clearSelection()
              editor.cursorOffset = 0
              editor.insertText(prefix)
            }
            if (editor.plainText.slice(prefix.length).trim()) ctx.keymap.dispatch("prompt.submit")
          }).catch((error) => {
            ctx.ui.toast.show({ message: errorText(error), variant: "error" })
          }).finally(() => { checking = false })
        }

        ctx.keymap.layer(() => ({
          priority: 10,
          enabled: footer.mode === "normal",
          commands: [{
            id: "human-router.send",
            title: "使用备用模型发送",
            group: "Human Router",
            bind: "ctrl+return",
            run: (_input, event) => {
              if (sendExtra() === false) return false
              event?.preventDefault()
              event?.stopPropagation()
            },
          }],
        }))

        return (
          <Show when={footer.mode === "normal"}>
            <box flexDirection="row" gap={1} flexShrink={0}>
              <text
                id="human-router.normal-send"
                fg={ctx.theme.text.muted}
                onMouseDown={(event) => event.preventDefault()}
                onMouseUp={(event) => { if (event.button === 0) ctx.keymap.dispatch("prompt.submit") }}
              >[发送]</text>
              <text
                id="human-router.extra-send"
                fg={ctx.theme.text.base}
                onMouseDown={(event) => event.preventDefault()}
                onMouseUp={(event) => { if (event.button === 0) ctx.keymap.dispatch("human-router.send") }}
               >[备用发送]</text>
            </box>
          </Show>
        )
      },
    })
  },
})
