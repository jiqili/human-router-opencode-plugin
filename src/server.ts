import { Model, Plugin, Provider } from "@opencode/plugin"
import { Schema } from "effect"
import { PROVIDER, Router, StoredSettings, errorText, normalizeSettings } from "./settings.ts"
import { registerSend } from "./send.ts"
import { translate } from "./ui.ts"

export default Plugin.define({
  id: PROVIDER,
  async setup(ctx) {
    const t = translate(typeof ctx.options.language === "string" ? ctx.options.language : undefined)
    const settingsKey = `settings:${ctx.location.directory}`
    const stored = await ctx.storage.get(settingsKey)
    const saved = stored === undefined ? null : Schema.decodeUnknownSync(StoredSettings)(stored)
    let model = saved && ("model" in saved ? saved.model : { providerID: PROVIDER, id: saved.modelID })
    let custom = saved && ("model" in saved ? saved.custom : saved)
    const providerID = Provider.ID.make(PROVIDER)

    await ctx.provider.transform((editor) => {
      if (!custom) return
      editor.add({
        info: {
          ...Provider.Info.empty(providerID),
          name: "Human Router",
          package: "@opencode/ai/providers/openai-compatible",
          activation: "enabled",
          settings: { baseURL: custom.baseURL },
        },
        models: [
          {
            ...Model.Info.default(providerID, Model.ID.make(custom.modelID)),
            capabilities: { tools: true, input: ["text"], output: ["text"] },
          },
        ],
      })
    })

    // Keep the key out of the model catalog and only send it to the saved endpoint.
    await ctx.session.hook("http.request", ({ request, model }) => {
      if (!custom || model.id !== custom.modelID) return
      if (request.url !== new URL(`${custom.baseURL}/chat/completions`).href) return
      const key = custom.apiKey ?? (custom.useKey ? process.env.HUMAN_ROUTER_API_KEY?.trim() : undefined)
      if (key) request.headers.set("authorization", `Bearer ${key}`)
    }, { providerID: PROVIDER })

    let saving = false
    await ctx.rpc.register(Router, {
      settings: async () => model && {
        model,
        ...(custom && { custom: { baseURL: custom.baseURL, modelID: custom.modelID } }),
      },
      configure: async (input, rpc) => {
        if (saving) return rpc.error("invalid", t("Another save is in progress. Try again.", "另一项配置正在保存，请重试。"), {})
        saving = true
        try {
          if ("providerID" in input) {
            const { data } = await ctx.model.list({ types: ["chat"] })
            if (!data.some((item) => item.providerID === input.providerID && item.id === input.id)) {
              return rpc.error("invalid", t("Model unavailable in this directory. Select another.", "此目录的备用模型不可用，请重新选择。"), {})
            }
            await ctx.storage.set(settingsKey, { model: input, ...(custom && { custom }) })
            model = input
            return {}
          }

          const next = normalizeSettings(input, t)
          const selection = { providerID: PROVIDER, id: next.modelID }
          const previous = custom
          custom = next
          try {
            await ctx.provider.reload()
            await ctx.storage.set(settingsKey, { model: selection, custom })
          } catch {
            custom = previous
            await ctx.provider.reload().catch(() => undefined)
            return rpc.error("invalid", t("Unable to save model. Try again.", "无法保存备用模型配置，请重试。"), {})
          }
          model = selection
          return {}
        } catch (error) {
          return rpc.error("invalid", errorText(error), {})
        } finally {
          saving = false
        }
      },
    })
    await registerSend(ctx, () => model ?? undefined, t)
  },
})
