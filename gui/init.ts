import plugin from "@opencode/plugin"
import ui from "@opencode/ui"

export default plugin.defineWindow(ctx => {
  const Composer = ctx.GetService("Composer")
  const Server = ctx.GetService("Server")
  const Sessions = ctx.GetService("Sessions")
  const Dialog = ctx.GetService("Dialog")
  const Toast = ctx.GetService("Toast")
  const I18n = ctx.GetService("I18n")
  const t = (en: string, zh: string) => I18n.Locale().tag.startsWith("zh") ? zh : en
  const Tabs = ctx.GetService("Tabs")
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

  async function run(action: "send" | "stats" | "configure") {
    if (working || !Composer.Active()) return
    const directory = Composer.Directory()
    const session = Sessions.Routed()
    const draft = Composer.Text()
    const model = Composer.Model()
    const agent = Composer.Agent()
    const unchanged = () => Composer.Active() && Composer.Directory() === directory &&
      Sessions.Routed()?.id === session?.id && Sessions.Routed()?.serverId === session?.serverId && Composer.Text() === draft
    const scope = { directory, server: session?.serverId }
    working = true
    try {
      if (action === "stats") {
        if (session) await stats(session)
        return
      }
      if (action === "send") {
        if (Composer.Composing() || !draft.trim()) return
        if (session?.busy) {
          Toast.Info("Human Router", t("Wait for the current reply to finish.", "请等当前回复结束。"))
          return
        }
      }
      const res = await Server.RpcAsync("human-router", "settings", {}, scope)
      if (!res.ok) {
        Toast.Error("Human Router", res.error || t("Check plugin permissions and directory.", "请检查插件权限和当前目录。"))
        return
      }
      const settings = res.json?.output ?? res.json
      if (action === "send" && !settings?.model) {
        Toast.Info("Human Router", t("Choose a second model with /router-config first.", "请先用 /router-config 配置备用模型。"))
        return
      }
      if (action === "configure") {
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
      if (!unchanged()) return
      let id = session?.id
      if (!id) {
        if (!model || !directory) {
          Toast.Info("Human Router", t("Select a project and primary model first.", "请先选择项目和主模型。"))
          return
        }
        const created = await Server.RequestAsync("POST", "/api/session", {
          location: { directory }, agent: agent || undefined,
          model: { providerID: model.providerId, id: model.modelId, variant: model.variant },
        }, scope)
        id = created.json?.data?.id
        if (!created.ok || !id) {
          Toast.Error("Human Router", created.error || t("Cannot create session", "无法创建会话"))
          return
        }
        if (!unchanged()) return
      }
      const result = await Server.RequestAsync("POST", `/api/session/${id}/command`, {
        name: "router-send", text: draft, delivery: "steer",
      }, scope)
      if (!result.ok) {
        Toast.Error("Human Router", result.json?.message || result.error || t("Send failed. Draft preserved.", "发送失败，已保留草稿。"))
        return
      }
      if (unchanged()) {
        Composer.SetText("")
        if (!session) Tabs.Open({ sessionId: id })
        else Composer.Focus()
      } else if (!session) Tabs.Open({ sessionId: id, focus: false })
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
  const send = () => run("send")
  const hasText = () => Composer.Active() && Composer.Text().trim().length > 0
  const title = t("Send with second model", "用备用模型发送")
  ctx.AddCommand({ id: "send", title, group: "Human Router", bind: "ctrl+enter", editable: true,
    enabled: () => Composer.Focused() && hasText() && !Composer.Composing() && !Dialog.AnyOpen(), run: send })
  ctx.AddSlot({ id: "send", at: "composer.toolbar", order: 1000,
    render: view => {
      const disabled = !hasText()
      return view.Memo("send-button", `${view.dark}:${disabled}`, () => ui.row({ w: "full", minW: 32, shrink: true, justify: "end" }, [ui.box({
        role: "button", label: title, help: title, disabled, opacity: disabled ? 0.45 : 1,
        cursor: disabled ? "default" : "pointer", onPress: disabled ? undefined : send,
        w: 28, h: 28, mr: 4, radius: 6, center: true,
        fill: view.dark ? "#414141" : "#EAEAEA", hover: view.dark ? "#505050" : "#DCDCDC", press: view.dark ? "#606060" : "#CECECE",
      }, [ui.icon("arrow-up", { size: 16, color: view.dark ? "#E0E0E0" : "#555555" })])]))
    },
  })
})
