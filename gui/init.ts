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
  const changed = ctx.CreateSignal()
  type Turn = { phase: "sending" | "running" | "stopping" }
  const turns: Record<string, Turn> = {}
  function turnKey(session: Session | null) {
    return session ? `${session.serverId}/${session.id}` : `draft/${Composer.Directory()}`
  }
  function clearTurn(key: string, turn: Turn) {
    if (turns[key] === turn) {
      delete turns[key]
      changed.Fire()
    }
  }

  async function refreshTurn(key: string, turn: Turn, sessionID: string, scope: ServerRequestOptions) {
    if (turns[key] !== turn) return
    try {
      const result = await Server.RpcAsync("human-router", "turn", { sessionID }, { ...scope, timeout: 3 })
      if (result.ok && result.json?.output?.active === false) clearTurn(key, turn)
    } catch {
      // A brief disconnect must not hide Stop while the server is still running.
    }
  }

  function watchTurn(key: string, turn: Turn, sessionID: string, scope: ServerRequestOptions) {
    task.delay(0.6, async () => {
      await refreshTurn(key, turn, sessionID, scope)
      if (turns[key] === turn) watchTurn(key, turn, sessionID, scope)
    })
  }

  // Execution events can arrive just before session.wait resolves on the server.
  // Confirm ownership instead of relying on transient idle states between agent steps.
  Server.OnEvent("session.execution.", { allServers: true }).Connect(async event => {
    if (event.type !== "session.execution.succeeded" && event.type !== "session.execution.failed" &&
        event.type !== "session.execution.interrupted") return
    const id = event.data.sessionID
    const key = `${event.serverId}/${id}`
    const turn = turns[key]
    if (!turn || turn.phase === "sending") return
    const scope = { server: event.serverId, directory: Sessions.Get(id, event.serverId)?.directory ?? event.directory }
    await refreshTurn(key, turn, id, scope)
    if (turns[key] === turn) task.delay(0.08, () => refreshTurn(key, turn, id, scope))
  })

  async function stop(key: string, turn: Turn) {
    const session = Sessions.Routed()
    if (!session || turnKey(session) !== key || turns[key] !== turn || turn.phase !== "running") return
    turn.phase = "stopping"
    changed.Fire()
    try {
      const result = await Server.RpcAsync("human-router", "stop", { sessionID: session.id }, { directory: session.directory, server: session.serverId })
      if (!result.ok) throw new Error(result.error)
      if (result.json?.output?.active === false) clearTurn(key, turn)
    } catch {
      turn.phase = "running"
      changed.Fire()
      Toast.Error("Human Router", t("Unable to stop. Use the native Stop button.", "无法停止，请使用原生停止按钮。"))
    }
  }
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

  // Rune 1.22 cannot enumerate the draft's files or invoke prompt.submit.
  // Insert in front of the native pills; replacing the text destroys their identity.
  const prefix = "/router-send "
  let prepared: string | undefined
  function prepareNative(draft: string) {
    if (!draft.startsWith(prefix)) {
      if (!Composer.SetSelection(0, 0)) return
      Composer.InsertText(prefix)
      Composer.SetSelection(prefix.length + draft.length, prefix.length + draft.length)
    }
    prepared = turnKey(Sessions.Routed())
    Composer.Focus()
    const key = Composer.Delivery() === "queue" ? ctx.GetService("Commands").Keybind("prompt.submit.alternate") : "Enter"
    Toast.Info("Human Router", t(`Press ${key || "Submit alternate"} to send with attachments.`, `按 ${key || "备用提交快捷键"} 连同附件发送。`))
  }

  // Native commands (including a first message) are acknowledged asynchronously.
  // Adopt only a turn the server actually owns, never infer ownership from busy.
  Composer.Submitted.Connect(event => {
    if (!prepared || prepared !== turnKey(Sessions.Routed())) return
    prepared = undefined
    let id = event.sessionId
    async function check(attempt: number) {
      const session = Sessions.Routed()
      if (session && (!id || id === session.id) && (!event.directory || session.directory === event.directory)) {
        id = session.id
        const key = turnKey(session)
        const scope = { directory: session.directory, server: session.serverId }
        if (turns[key]) return
        try {
          const result = await Server.RpcAsync("human-router", "turn", { sessionID: id }, scope)
          if (turns[key]) return
          if (result.ok && result.json?.output?.active) {
            const turn: Turn = { phase: "running" }
            turns[key] = turn
            changed.Fire()
            watchTurn(key, turn, id, scope)
            return
          }
        } catch { return }
      }
      if (attempt < 4) task.delay(0.25 * attempt, () => check(attempt + 1))
    }
    task.delay(0.15, () => check(1))
  })

  async function run(action: "send" | "stats" | "configure", shortcut = false, native = false) {
    if (working || !Composer.Active()) return
    const directory = Composer.Directory()
    const session = Sessions.Routed()
    const key = turnKey(session)
    const turn: Turn = { phase: "sending" }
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
        const current = turns[key]
        if (Composer.Composing() || Composer.IsEmpty() || (current && current.phase !== "running")) return
        if (!shortcut && (session?.busy || current)) return
        if (!current) turns[key] = turn
        changed.Fire()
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
        const choice = await Dialog.SelectAsync({
          title: t("Human Router · Second model", "Human Router · 备用模型"),
          body: directory,
          placeholder: t("Filter models…", "筛选模型…"),
          options,
        })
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
      if (native || !draft.trim() || draft.includes("@") || /(^|\s)\$[a-zA-Z]/.test(draft) || draft.startsWith(prefix)) {
        prepareNative(draft)
        return
      }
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
      const server = session?.serverId ?? "local"
      const target = `${server}/${id}`
      if (target !== key) delete turns[key]
      turns[target] = turn
      turn.phase = "running"
      changed.Fire()
      // The reply may already be complete by the time the command is acknowledged.
      const targetScope = { directory, server }
      task.spawn(() => refreshTurn(target, turn, id, targetScope))
      watchTurn(target, turn, id, targetScope)
      if (unchanged()) {
        Composer.SetText("")
        if (!session) Tabs.Open({ sessionId: id })
        else Composer.Focus()
      } else if (!session) Tabs.Open({ sessionId: id, focus: false })
    } catch (error) {
      Toast.Error("Human Router", String(error))
    } finally {
      if (turns[key] === turn && turn.phase === "sending") {
        delete turns[key]
        changed.Fire()
      }
      working = false
    }
  }

  ctx.AddCommand({ id: "configure", title: t("Configure second model", "配置备用模型"), group: "Human Router",
    slash: { name: "router-config" }, run: () => run("configure") })
  ctx.AddCommand({ id: "stats", title: t("Session usage", "会话用量"), group: "Human Router",
    slash: { name: "router-stats" }, requiresSession: true, run: () => run("stats") })
  const send = () => run("send")
  const hasDraft = () => Composer.Active() && !Composer.IsEmpty()
  const title = t("Send with second model", "用备用模型发送")
  ctx.AddCommand({ id: "attachments", title: t("Send with attachments to second model", "使用备用模型发送附件"), group: "Human Router",
    section: "prompt", enabled: hasDraft, run: () => run("send", true, true) })
  ctx.AddCommand({ id: "send", title, group: "Human Router", section: "prompt", bind: "alt+enter", editable: true,
    enabled: () => Composer.Focused() && !Composer.Composing() && !Dialog.AnyOpen(),
    run: () => {
      // Consume Alt+Enter in the composer even for a blank draft.
      if (hasDraft()) return run("send", true)
    },
  })
  ctx.AddSlot({ id: "send", at: "composer.toolbar", order: 1000,
    render: view => {
      const version = changed.Version()
      const session = Sessions.Routed()
      const key = turnKey(session)
      const turn = turns[key]
      const running = turn?.phase === "running"
      const disabled = turn ? !running : !hasDraft() || !!session?.busy
      const label = running ? t("Stop second model", "停止备用模型回复")
        : turn?.phase === "stopping" ? t("Stopping…", "正在停止…")
        : turn ? t("Sending…", "正在发送…") : title
      const empty = Composer.IsEmpty()
      const primaryBusy = !turn && !!session?.busy
      const primaryDisabled = !!turn || (!primaryBusy && empty)
      const primaryStop = primaryBusy && empty
      const primaryTitle = t("Primary model unavailable while the second model is running", "备用模型运行中，主模型发送已禁用")
      return view.Memo("dual-send", `${key}:${version}:${view.dark}:${disabled}:${running}:${primaryDisabled}:${primaryStop}`, () => ui.row({ raise: true, w: "full", minW: 32, shrink: true, justify: "end" }, [ui.box({
        w: 28, h: 28, mr: 4, radius: 6, fill: view.dark ? "#414141" : "#EAEAEA",
        cursor: disabled ? "not-allowed" : undefined,
        // The disabled icon button does not participate in hit testing.
        onPress: disabled ? () => {} : undefined,
        gradient: view.dark ? ["#484848", "#3C3C3C"] : ["#EFEFEF", "#E4E4E4"], angle: 180,
        border: view.dark ? "#555555" : "#D6D6D6", borderWidth: 1,
      }, [ui.iconButton({
        icon: running ? "stop" : turn ? "clock" : "arrow-up", variant: "ghost", label, help: label,
        keybind: turn ? undefined : "human-router.send", disabled,
        w: 28, h: 28, color: view.dark ? "#E0E0E0" : "#404040",
        onPress: disabled ? undefined : running ? () => stop(key, turn) : send,
      })]),
      // Rune 2.6.7 lays out Send 4pt beyond the toolbar. Allow 1pt for rounding
      // at fractional display scales. Pass through presses only when unlocked.
      ui.box({
        raise: true, pin: { right: -33, top: -1 }, w: 30, h: 30, center: true, fill: "bg-base",
        cursor: turn ? "not-allowed" : undefined,
        help: turn ? primaryTitle : undefined,
        onPress: turn ? () => {} : undefined,
      }, [ui.box({
        w: 28, h: 28, radius: 6, center: true, disabled: primaryDisabled,
        fill: primaryDisabled ? (view.dark ? "#545454" : "#B0B0B0") : (view.dark ? "#EEEEEE" : "#252525"),
        gradient: primaryDisabled ? undefined : view.dark ? ["#FAFAFA", "#DFDFDF"] : ["#404040", "#181818"], angle: 180,
      }, [ui.icon(primaryStop ? "stop" : "arrow-up", { size: 16, color: !primaryDisabled && view.dark ? "#222222" : "#FFFFFF" })])]),
      ]))
    },
  })
})
