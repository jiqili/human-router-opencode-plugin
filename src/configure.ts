import type { OpenCodeClient } from "@opencode/client"
import { translate } from "./ui.ts"
import { PROVIDER, Router, normalizeSettings } from "./settings.ts"

type Option<T> = { title: string; value: T; description?: string; category?: string }
interface Dialogs {
  prompt(options: { title: string; description?: string; value?: string; placeholder?: string; secret?: boolean }): Promise<string | undefined>
  select<T>(options: {
    title: string
    current?: T
    options: readonly Option<T>[]
    placeholder?: string
    search?: (query: string, options: readonly Option<T>[]) => readonly Option<T>[]
  }): Promise<T | undefined>
}

export async function configure(client: OpenCodeClient, directory: string, dialog: Dialogs, t = translate(), layout: "grouped" | "steps" = "steps") {
  const second = t("Second model", "备用模型")
  const rpc = client.rpc(Router)
  const scope = { location: { directory } }
  const [current, { data: models }, { data: providers }] = await Promise.all([
    rpc.settings({}, scope),
    client.model.list({ ...scope, types: ["chat"] }),
    client.provider.list(scope),
  ])
  const names = new Map(providers.map((provider) => [provider.id, provider.name]))
  const providerIDs = [...new Set(models.map((model) => model.providerID))]
  const customEndpoint = -1
  const currentProvider = providerIDs.findIndex((id) => id === current?.model.providerID)
  const choice = layout === "grouped" ? await dialog.select({
    title: second,
    placeholder: t("Filter by provider, model or ID…", "筛选服务商、模型或 ID…"),
    current: models.findIndex(m => m.providerID === current?.model.providerID && m.id === current?.model.id),
    options: [
      { title: t("Custom API endpoint", "配置自定义 API 地址"), value: customEndpoint },
      ...models.map((m, value) => ({ title: m.name || m.id, value, category: names.get(m.providerID) ?? m.providerID, description: `${m.providerID}/${m.id}` })),
    ],
    search: (query, options) => {
      const terms = query.trim().toLowerCase().split(/\s+/)
      return options.filter(o => {
        const text = `${o.category ?? ""} ${o.title} ${o.description ?? ""}`.toLowerCase()
        return terms.every(term => text.includes(term))
      })
    },
  }) : await dialog.select({
    title: `${second} · ${t("Select provider", "选择 Provider")}`,
    current: currentProvider < 0 ? undefined : currentProvider,
    options: [
      ...providerIDs.map((id, index) => ({ title: names.get(id) ?? id, value: index, description: id })),
      { title: t("Custom API endpoint", "配置自定义 API 地址"), value: customEndpoint, description: t("Local or OpenAI-compatible", "本地服务或 OpenAI 兼容网关") },
    ],
  })
  if (choice === undefined) return
  if (choice !== customEndpoint) {
    const provider = layout === "grouped" ? models[choice].providerID : providerIDs[choice]
    const id = layout === "grouped" ? models[choice].id : await dialog.select({
      title: `${second} · ${names.get(provider) ?? provider}`,
      current: current?.model.providerID === provider ? current.model.id : undefined,
      options: models.filter((model) => model.providerID === provider).map((model) => ({
        title: model.name, value: model.id, description: model.id,
      })),
    })
    if (id === undefined) return
    const selected = { providerID: provider, id }
    await rpc.configure(selected, scope)
    return selected
  }

  const baseURL = await dialog.prompt({
    title: `${second} · ${t("OpenAI-compatible base URL", "OpenAI 兼容 API 根地址")}`,
    description: directory,
    placeholder: "http://127.0.0.1:8000/v1",
    value: current?.custom?.baseURL,
  })
  if (baseURL === undefined) return
  const modelID = await dialog.prompt({
    title: `${second} · ${t("Model ID", "服务端模型 ID")}`,
    placeholder: "Qwen/Qwen3-8B",
    value: current?.custom?.modelID,
  })
  if (modelID === undefined) return
  const apiKey = await dialog.prompt({
    title: `${second} · API Key`,
    description: t("Leave blank to remove authentication.", "使用鉴权时请填写；留空保存将不使用 API Key。"),
    secret: true,
  })
  if (apiKey === undefined) return
  const settings = normalizeSettings({ baseURL, modelID, apiKey }, t)
  await rpc.configure(settings, scope)
  return { providerID: PROVIDER, id: settings.modelID }
}
