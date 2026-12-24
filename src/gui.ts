import { Command, ComposerPill, Plugin, type ComposerModel } from "@opencode/plugin/gui"
import { configure } from "./configure.ts"
import { Router, errorText } from "./settings.ts"

function sameModel(current: ComposerModel | undefined, target: ComposerModel) {
  return current?.providerID === target.providerID && current.modelID === target.modelID
}

export default Plugin.define({
  setup(ctx) {
    const switches = new Map<string, { previous: ComposerModel; backup: ComposerModel }>()
    let configuring = false
    let selecting = false
    async function openSettings() {
      const session = ctx.sessions.current()
      if (!session || configuring) return
      configuring = true
      try {
        const saved = await configure(session.server.client, session.directory, ctx.dialogs)
        if (saved) ctx.toast.show({ title: `备用模型已保存：${saved.providerID}/${saved.id}`, variant: "success" })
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
          if (!composer.setModel(previous)) throw new Error("原模型不可用，请在模型选择器重新选择。")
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
        const current = composer.model()
        if (sameModel(current, backup)) {
          ctx.toast.show({ title: "当前已经选用备用模型。" })
          return
        }
        if (!composer.setModel(backup)) throw new Error("备用模型不可用，请运行 /router-config 重新选择。")
        if (current) switches.set(session.key, { previous: current, backup })
        composer.focus()
      } catch (error) {
        ctx.toast.show({ title: errorText(error), variant: "error" })
      } finally {
        selecting = false
      }
    }

    ctx.add(Command, () => ({
      id: "configure", title: "配置备用模型", group: "Human Router", slash: { name: "router-config" },
      enabled: !!ctx.sessions.current(), run: openSettings,
    }))
    ctx.add(Command, (): Command => ({
      id: "select", title: "切换备用模型", group: "Human Router", bind: "ctrl+enter", editable: true, hidden: true,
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
          label: lastSwitch && sameModel(current, lastSwitch.backup) ? "已选备用模型 · 切回" : "选用备用模型",
          title: "为输入框选择模型，再点击发送",
          icon: "server",
          run: select,
        }
      },
    })
  },
})
