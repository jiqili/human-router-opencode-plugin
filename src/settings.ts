import { Rpc } from "@opencode/plugin/rpc"
import { Schema } from "effect"
import { translate } from "./ui.ts"

export const PROVIDER = "human-router"
export const SEND_COMMAND = "router-send"
export const ModelSelection = Schema.Struct({ providerID: Schema.String, id: Schema.String })
export type ModelSelection = typeof ModelSelection.Type

const Endpoint = Schema.Struct({
  baseURL: Schema.String,
  modelID: Schema.String,
})
const CustomInput = Schema.Struct({ ...Endpoint.fields, apiKey: Schema.String })
const CustomSettings = Schema.Struct({
  ...Endpoint.fields,
  apiKey: Schema.optional(Schema.String),
  useKey: Schema.optional(Schema.Boolean), // Legacy settings only.
})
const Settings = Schema.Struct({ model: ModelSelection, custom: Schema.optional(CustomSettings) })
export const StoredSettings = Schema.Union([Settings, CustomSettings])
const PublicSettings = Schema.Struct({ model: ModelSelection, custom: Schema.optional(Endpoint) })
const ConfigureInput = Schema.Union([CustomInput, ModelSelection])

const empty = Schema.toStandardSchemaV1(Schema.Struct({}))
const sessionInput = Schema.toStandardSchemaV1(Schema.Struct({ sessionID: Schema.String }))
const turnState = Schema.toStandardSchemaV1(Schema.Struct({ active: Schema.Boolean }))
export const Router = Rpc.define({
  id: "human-router",
  methods: {
    settings: { input: empty, output: Schema.toStandardSchemaV1(Schema.NullOr(PublicSettings)) },
    turn: { input: sessionInput, output: turnState },
    stop: { input: sessionInput, output: turnState },
    configure: {
      input: Schema.toStandardSchemaV1(ConfigureInput),
      output: empty,
      errors: { invalid: empty },
    },
  },
  events: {},
})

export function normalizeSettings(input: typeof CustomInput.Type, t = translate()): typeof CustomInput.Type {
  const url = URL.canParse(input.baseURL.trim()) ? new URL(input.baseURL.trim()) : undefined
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(t("Use an HTTP(S) base URL without credentials, query or fragment.", "请输入 HTTP(S) API 根地址；不要在地址中包含凭据、查询参数或片段。"))
  }
  const baseURL = url.href.replace(/\/+$/, "")
  if (/\/(chat\/completions|responses|models)$/i.test(baseURL)) {
    throw new Error(t("Use a base URL such as http://localhost:8000/v1, not an endpoint path.", "请填写 API 根地址（例如 http://localhost:8000/v1），不要填写具体接口路径。"))
  }
  const modelID = input.modelID.trim()
  if (!modelID || /[\u0000-\u001f\u007f]/u.test(modelID)) throw new Error(t("Enter a valid model ID.", "请输入服务实际接受的模型 ID。"))
  const apiKey = input.apiKey.trim()
  if (/[^\x21-\x7e]/u.test(apiKey)) throw new Error(t("Use only printable ASCII without spaces in API keys.", "API Key 不能包含空格、换行或非 ASCII 字符。"))
  return { baseURL, modelID, apiKey }
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
