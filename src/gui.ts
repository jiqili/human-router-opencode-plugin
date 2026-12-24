import { Command, ComposerPill, Plugin, type ComposerModel } from "@opencode/plugin/gui"
import { configure } from "./configure.ts"
import { Router, errorText } from "./settings.ts"
import { createEffect, createSignal } from "solid-js"
import { label, translate, usage } from "./ui.ts"

function sameModel(current: ComposerModel | undefined, target: ComposerModel) {
  return current?.providerID === target.providerID && current.modelID === target.modelID
}

export default Plugin.define({
  setup(ctx) {
    const t = (en: string, zh: string) => translate(ctx.locale.locale())(en, zh)
    const [second, setSecond] = createSignal<string>()
    let revision = 0
    createEffect(() => {
      const session = ctx.sessions.current()
      const request = ++revision
      setSecond(undefined)
      if (!session) return
      const scope = { location: { directory: session.directory } }
      void session.server.client.rpc(Router).settings({}, scope).then(settings => {
        if (request === revision) setSecond(settings?.model.id)
      }).catch(() => {})
    })
    const switches = new Map<string, { previous: ComposerModel; backup: ComposerModel }>()
    let configuring = false
    let selecting = false
    async function openSettings() {
      const session = ctx.sessions.current()
      if (!session || configuring) return
      configuring = true
      try {
        const saved = await configure(session.server.client, session.directory, ctx.dialogs, t)
        if (saved && ctx.sessions.current()?.key === session.key) {
          revision++
          setSecond(saved.id)
          ctx.toast.show({ title: `${t("Saved", "备用模型已保存")}: ${saved.providerID}/${saved.id}`, variant: "success" })
        }
      } catch (error) {
        ctx.toast.show({ title: errorText(error), variant: "error" })
      } finally {
        configuring = false
      }
    }

    async function select() {
      const session = ctx.sessions.current()
      const composer = ctx.screen.current()?.composer
      if (!session || !composer || configuring || selecting) return
      selecting = true
      try {
        const lastSwitch = switches.get(session.key)
        if (lastSwitch && sameModel(composer.model(), lastSwitch.backup)) {
          const { variant, ...previous } = lastSwitch.previous
          if (!composer.setModel(previous)) throw new Error(t("Original model unavailable. Use the model picker.", "原模型不可用，请在模型选择器重新选择。"))
          composer.setVariant(variant)
          switches.delete(session.key)
          composer.focus()
          return
        }

        switches.delete(session.key)
        const settings = await session.server.client.rpc(Router).settings({}, { location: { directory: session.directory } })
        if (ctx.sessions.current()?.key !== session.key || ctx.dialogs.active()) return
        if (!settings) {
          await openSettings()
          return
        }
        const backup = { providerID: settings.model.providerID, modelID: settings.model.id }
        setSecond(backup.modelID)
        const current = composer.model()
        if (sameModel(current, backup)) {
          ctx.toast.show({ title: t("Second model already selected.", "当前已经选用备用模型。") })
          return
        }
        if (!composer.setModel(backup)) throw new Error(t("Model unavailable. Run /router-config.", "备用模型不可用，请运行 /router-config 重新选择。"))
        if (current) switches.set(session.key, { previous: current, backup })
        composer.focus()
      } catch (error) {
        ctx.toast.show({ title: errorText(error), variant: "error" })
      } finally {
        selecting = false
      }
    }

    ctx.add(Command, () => ({
      id: "configure", title: t("Configure second model", "配置备用模型"), group: "Human Router", slash: { name: "router-config" },
      enabled: !!ctx.sessions.current(), run: openSettings,
    }))
    ctx.add(Command, (): Command => ({
      id: "stats", title: t("Session model usage", "会话模型用量"), group: "Human Router", slash: { name: "router-stats" },
      enabled: !!ctx.sessions.current(),
      async run() {
        const session = ctx.sessions.current()
        if (!session) return
        try {
          const description = await usage(session.server.client, session.id, t)
          if (ctx.sessions.current()?.key === session.key) await ctx.dialogs.alert({ title: t("Session usage · estimated USD", "会话用量 · 估算美元"), description })
        } catch (error) { ctx.toast.show({ title: errorText(error), variant: "error" }) }
      },
    }))
    ctx.add(Command, (): Command => ({
      id: "select", title: t("Toggle second model", "切换备用模型"), group: "Human Router", bind: "ctrl+enter", editable: true, section: "prompt",
      enabled: !!ctx.screen.current()?.composer.quotable(),
      run() {
        if (!ctx.screen.current()?.composer.focused() || ctx.dialogs.active()) return false
        void select()
      },
    }))
    ctx.add(ComposerPill, {
      id: "extra-model",
      show({ screen, session }) {
        if (!screen.composer.quotable()) return
        const lastSwitch = switches.get(session.key)
        const current = screen.composer.model()
        return {
          label: lastSwitch && sameModel(current, lastSwitch.backup)
            ? `${t("Back to", "切回")} ${label(lastSwitch.previous.modelID)}`
            : `${t("2nd", "备用")} · ${label(second() ?? t("Configure", "配置"))}`,
          title: t("Switch composer model, then click Send", "为输入框选择模型，再点击发送"),
          icon: "server",
          run: select,
        }
      },
    })
  },
})
