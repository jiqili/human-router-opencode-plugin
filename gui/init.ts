import plugin from "@opencode/plugin"

export default plugin.defineWindow(ctx => {
  const Composer = ctx.GetService("Composer")
  const Server = ctx.GetService("Server")
  const Sessions = ctx.GetService("Sessions")
  const Dialog = ctx.GetService("Dialog")
  const Toast = ctx.GetService("Toast")
  const I18n = ctx.GetService("I18n")
  const t = (en: string, zh: string) => I18n.Locale().tag.startsWith("zh") ? zh : en
  const previous: Record<string, { model: ComposerModel; backup: string }> = {}
  let working = false

  async function stats(session: Session) {
    const totals: Record<string, { calls: number; input: number; output: number; cost: number }> = {}
    let query = "type=assistant&order=asc&limit=100"
    while (query) {
      const page = await Server.RequestAsync("GET", `/api/session/${session.id}/message?${query}`, undefined, { server: session.serverId })
      if (!page.ok || !page.json?.data) {
        Toast.Error("Human Router", page.error || t("Cannot load usage", "无法获取用量"))
        return
      }
      for (const message of page.json.data) {
        if (message.type !== "assistant" || !message.time.completed) continue
        const key = `${message.model.providerID}/${message.model.id}`
        if (!totals[key]) totals[key] = { calls: 0, input: 0, output: 0, cost: 0 }
        const row = totals[key]
        row.calls++
        row.input += message.tokens?.input || 0
        row.output += message.tokens?.output || 0
        row.cost += message.cost || 0
      }
      const next = page.json.cursor?.next
      query = next ? `cursor=${Server.EncodeUri(next)}` : ""
    }
    const lines: string[] = []
    for (const name of Object.keys(totals)) {
      const row = totals[name]
      lines.push(`${name}\n${row.calls} ${t("calls", "次调用")} · ${t("In/out", "输入/输出")} ${row.input}/${row.output} · ${row.cost ? "$" + row.cost.toFixed(6) : "—"}`)
    }
    await Dialog.AlertAsync({ title: t("Session usage · estimated USD", "会话用量 · 估算美元"), body: lines.join("\n\n") || t("No completed calls yet.", "暂无已完成的调用。") })
  }

  async function run(action: string) {
    if (working || !Composer.Active()) return
    const directory = Composer.Directory()
    const session = Sessions.Routed()
    const key = `${session?.serverId}/${session?.id}/${directory}`
    const scope = { directory, server: session?.serverId }
    working = true
    try {
      if (action === "stats") {
        if (session) await stats(session)
        return
      }
      const model = Composer.Model()
      const saved = previous[key]
      if (action === "toggle" && saved && model && `${model.providerId}/${model.modelId}` === saved.backup) {
        Composer.SetModel(saved.model.providerId, saved.model.modelId, saved.model.variant)
        delete previous[key]
        Composer.Focus()
        return
      }
      const res = await Server.RpcAsync("human-router", "settings", {}, scope)
      if (!res.ok) {
        Toast.Error("Human Router", res.error || t("Check plugin permissions and directory.", "请检查插件权限和当前目录。"))
        return
      }
      const settings = res.json?.output ?? res.json
      if (action === "configure" || !settings?.model) {
        const catalog = await Server.RequestAsync("GET", "/api/model?types=chat", undefined, scope)
        if (!catalog.ok || !catalog.json?.data) {
          Toast.Error("Human Router", catalog.error || t("Cannot load models", "无法获取模型列表"))
          return
        }
        const models = catalog.json.data
        const options: DialogSelectOption[] = [{ value: "custom", label: t("Custom API endpoint", "自定义 API 地址") }]
        for (const item of models) {
          options.push({ value: `${item.providerID}/${item.id}`, group: item.providerID, label: item.name || item.id, description: item.id })
        }
        const choice = await Dialog.SelectAsync({ title: t("Human Router · Second model", "Human Router · 备用模型"), body: directory, options })
        if (!choice) return
        const index = choice.indexOf("/")
        let selected
        if (choice === "custom") {
          const baseURL = await Dialog.PromptAsync({ title: t("OpenAI-compatible base URL", "OpenAI 兼容 API 根地址"), initial: settings?.custom?.baseURL })
          if (!baseURL) return
          const modelID = await Dialog.PromptAsync({ title: "Model ID", initial: settings?.custom?.modelID })
          if (!modelID) return
          const apiKey = await Dialog.PromptAsync({ title: "API Key", secret: true, body: t("Leave blank to remove authentication.", "留空将移除鉴权。") })
          if (apiKey == null) return
          selected = { baseURL, modelID, apiKey }
        } else selected = { providerID: choice.slice(0, index), id: choice.slice(index + 1) }
        const result = await Server.RpcAsync("human-router", "configure", selected, scope)
        if (result.ok) Toast.Success("Human Router", choice)
        else Toast.Error("Human Router", result.error || t("Cannot save model", "无法保存模型"))
        return
      }
      if (Sessions.Routed()?.id !== session?.id || Composer.Directory() !== directory) return
      const backup = settings.model
      if (model) previous[key] = { model, backup: `${backup.providerID}/${backup.id}` }
      Composer.SetModel(backup.providerID, backup.id)
      Composer.Focus()
    } catch (error) {
      Toast.Error("Human Router", String(error))
    } finally {
      working = false
    }
  }

  ctx.AddCommand({ id: "configure", title: t("Configure second model", "配置备用模型"), group: "Human Router",
    slash: { name: "router-config" }, run: () => run("configure") })
  ctx.AddCommand({ id: "stats", title: t("Session usage", "会话用量"), group: "Human Router",
    slash: { name: "router-stats" }, requiresSession: true, run: () => run("stats") })
  ctx.AddCommand({ id: "toggle", title: t("Toggle second model", "切换备用模型"), group: "Human Router",
    bind: "ctrl+enter", editable: true, enabled: () => Composer.Focused() && !Dialog.AnyOpen(), run: () => run("toggle") })
  ctx.AddComposerPill({ id: "router", show: () => ({ label: t("Human Router · 2nd", "Human Router · 备用"),
    rows: [
      { id: "toggle", label: t("Switch model / switch back", "切换备用模型 / 切回"), run: () => run("toggle") },
      { id: "configure", label: t("Configure second model", "配置备用模型"), run: () => run("configure") },
      { id: "stats", label: t("Session usage", "会话用量"), run: () => run("stats") },
    ],
  }) })
})
