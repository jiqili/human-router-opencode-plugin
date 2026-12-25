/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui"
import { TextareaRenderable } from "@opentui/core"
import { Show, createSignal, createEffect, onCleanup, untrack } from "solid-js"
import { label, shortcut, translate, usage } from "./ui.ts"
import { configure } from "./configure.ts"
import { Router, SEND_COMMAND, errorText } from "./settings.ts"

export default Plugin.define({
  id: "human-router.tui",
  setup(ctx) {
    const location = () => ctx.location ?? ctx.data.location.default()
    const rpc = ctx.client.rpc(Router)
    const t = translate(ctx.options.language)
    const [second, setSecond] = createSignal<string>()
    let revision = 0
    createEffect(() => {
      const directory = location().directory
      const ready = ctx.data.location.command.list(location())?.some(c => c.name === SEND_COMMAND)
      const request = ++revision
      setSecond(undefined)
      if (ready) void rpc.settings({}, { location: { directory } }).then(settings => {
        if (request === revision) setSecond(settings?.model.id)
      }).catch(() => {})
    })
    const warn = (message: string) => ctx.ui.toast.show({ message, variant: "warning" })
    let configuring = false

    async function openSettings() {
      if (configuring) return
      configuring = true
      try {
        const scope = location()
        const saved = await configure(ctx.client, scope.directory, ctx.ui.dialog, t, "grouped")
        if (!saved) return
        if (location().directory === scope.directory) {
          revision++
          setSecond(saved.id)
        }
        await ctx.data.location.model.sync(scope)
        ctx.ui.toast.show({ message: `${t("Saved", "备用模型已保存")}: ${saved.providerID}/${saved.id}`, variant: "success" })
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
        title: t("Configure second model", "配置备用模型"),
        group: "Human Router",
        slash: { name: "router-config" },
        palette: true,
        run: openSettings,
      }, {
        id: "human-router.stats", title: t("Session model usage", "会话模型用量"),
        group: "Human Router", slash: { name: "router-stats" }, palette: true,
        async run() {
          const route = ctx.ui.router.current()
          if (route.type !== "session") return warn(t("Open a session first.", "请先打开会话。"))
          try {
            const message = await usage(ctx.client, route.sessionID, t)
            await ctx.ui.dialog.alert({ title: t("Session usage · estimated USD", "会话用量 · 估算美元"), message })
          } catch (error) { warn(errorText(error)) }
        },
      }],
    }))

    ctx.ui.slot({
      append: "prompt.footer",
      render(footer) {
        const [checking, setChecking] = createSignal(false)
        const [stopping, setStopping] = createSignal(false)
        const [hasText, setHasText] = createSignal(false)
        const [owner, setOwner] = createSignal<"primary" | "secondary" | "pending" | "idle">("idle")
        const busy = () => !!footer.sessionID && ctx.data.session.status(footer.sessionID) === "running"
        const ready = () => !busy() && owner() === "idle" && !checking() && !stopping() && hasText()
        const active = (side: "primary" | "secondary") => owner() === side && !stopping()
        let editor = ctx.renderer.currentFocusedEditor
        const sync = () => setHasText(editor instanceof TextareaRenderable && !!editor.plainText.trim())
        function focus() {
          editor?.editBuffer.off("content-changed", sync)
          editor = ctx.renderer.currentFocusedEditor
          editor?.editBuffer.on("content-changed", sync)
          sync()
        }
        focus()
        ctx.renderer.on("focused_editor", focus)
        onCleanup(() => {
          ctx.renderer.off("focused_editor", focus)
          editor?.editBuffer.off("content-changed", sync)
        })

        // Query the server even for turns started in another client or on the home screen.
        let previous: string | undefined
        createEffect(() => {
          const sessionID = footer.sessionID
          const directory = location().directory
          const running = busy()
          const same = sessionID === previous
          previous = sessionID
          if (!same) setStopping(false)
          if (!sessionID || (!running && (!same || untrack(owner) !== "secondary"))) {
            setOwner("idle")
            return
          }
          if (!same || untrack(owner) !== "secondary") setOwner("pending")
          let disposed = false
          let timer: ReturnType<typeof setTimeout> | undefined
          async function refresh(id: string) {
            try {
              const result = await rpc.turn({ sessionID: id }, { location: { directory } })
              if (disposed) return
              setOwner(result.active ? "secondary" : running ? "primary" : "idle")
              if (!result.active) return
            } catch {
              if (disposed) return
              if (!running) return setOwner("idle")
            }
            timer = setTimeout(() => void refresh(id), 600)
          }
          void refresh(sessionID)
          onCleanup(() => { disposed = true; clearTimeout(timer) })
        })

        async function press(side: "primary" | "secondary") {
          if (ready()) {
            ctx.keymap.dispatch(side === "primary" ? "prompt.submit" : "human-router.send")
            return
          }
          const sessionID = footer.sessionID
          if (!sessionID || !active(side)) return
          setStopping(true)
          try {
            if (side === "secondary") await rpc.stop({ sessionID }, { location: { directory: location().directory } })
            else await ctx.client.session.interrupt({ sessionID })
          } catch (error) { warn(errorText(error)) }
          finally { if (footer.sessionID === sessionID) setStopping(false) }
        }
        function sendExtra() {
          if (ctx.keymap.mode.current() !== "base" || footer.mode !== "normal") return false
          const editor = ctx.renderer.currentFocusedEditor
          if (!(editor instanceof TextareaRenderable)) return false
          if (checking() || configuring || !editor.plainText.trim()) return
          if (!ready()) {
            warn(t("Wait for the current reply to finish.", "请等当前回复结束后再使用备用模型。"))
            return
          }
          if (!ctx.data.location.command.list(location())?.some((cmd) => cmd.name === SEND_COMMAND)) {
            warn(t("Second model not ready. Try again shortly.", "备用发送命令尚未就绪，请稍后重试。"))
            return
          }
          const directory = location().directory
          const sessionID = footer.sessionID
          const text = editor.plainText
          setChecking(true)
          void rpc.settings({}, { location: { directory } }).then((settings) => {
            if (ctx.keymap.mode.current() !== "base" || footer.mode !== "normal" || footer.sessionID !== sessionID ||
                location().directory !== directory || ctx.renderer.currentFocusedEditor !== editor || editor.plainText !== text || busy() || owner() !== "idle") return
            if (!settings) {
              void openSettings()
              return
            }
            setSecond(settings.model.id)
            if (!text.trim()) return warn(t("Type a prompt first.", "请先输入问题。"))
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
          }).finally(() => { setChecking(false) })
        }

        ctx.keymap.layer(() => ({
          priority: 10,
          enabled: footer.mode === "normal",
          commands: [{
            id: "human-router.send",
            title: t("Send to second model", "使用备用模型发送"),
            group: "Human Router",
            bind: shortcut(ctx.options.shortcut),
            run: (_input, event) => {
              if (sendExtra() === false) return false
              event?.preventDefault()
              event?.stopPropagation()
            },
          }],
        }))

        function caption(side: "primary" | "secondary") {
          const extra = side === "secondary"
          const title = extra ? t("2nd", "备用") : t("Send", "发送")
          const name = extra ? second() ?? t("Configure", "配置") : ctx.ui.model.current()?.modelID ?? "…"
          if (owner() === side) return `[${stopping() ? "…" : "■"} ${t("Stop", "停止")} · ${extra ? t("2nd", "备用") : t("Main", "主")}]`
          return `[${ready() ? "↑" : "–"} ${title}${footer.showDetails && owner() === "idle" ? ` · ${label(name)}` : ""}]`
        }
        return (
          <Show when={footer.mode === "normal"}>
            <box flexDirection="row" gap={1} flexShrink={0}>
              <text
                id="human-router.extra-send"
                fg={active("secondary") || ready() ? ctx.theme.text.base : ctx.theme.text.muted}
                onMouseDown={(event) => event.preventDefault()}
                onMouseUp={(event) => { if (event.button === 0) void press("secondary") }}
              >{caption("secondary")}</text>
              <text
                id="human-router.normal-send"
                fg={active("primary") || ready() ? ctx.theme.text.base : ctx.theme.text.muted}
                onMouseDown={(event) => event.preventDefault()}
                onMouseUp={(event) => { if (event.button === 0) void press("primary") }}
              >{caption("primary")}</text>
            </box>
          </Show>
        )
      },
    })
  },
})
