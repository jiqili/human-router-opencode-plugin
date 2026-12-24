import assert from "node:assert/strict"
import test from "node:test"
import { translate, usage } from "../src/ui.ts"
import plugin from "../src/gui.ts"

test("Session usage follows cursors, excludes unfinished calls and separates providers", async () => {
  const step = { type: "assistant", id: "1", time: { completed: 1 }, model: { providerID: "a", id: "shared" },
    tokens: { input: 8, output: 4, reasoning: 2, cache: { read: 1, write: 3 } }, cost: .01 }
  const client = { message: { async list(input) {
    if (!input.cursor) return { data: [step, { ...step, id: "2", time: {} }], cursor: { next: "more" } }
    assert.deepEqual(input, { sessionID: "s", cursor: "more" })
    return { data: [step, { ...step, id: "3" }, { ...step, id: "4", model: { providerID: "b", id: "shared" }, cost: 0 }], cursor: {} }
  } } }
  const report = await usage(client, "s", translate("en"))
  assert.match(report, /a\/shared\nCalls 2 · In\/out 16\/8 · Reasoning 4\nCache read\/write 2\/6 · \$0.020000/)
  assert.match(report, /b\/shared\nCalls 1[^]*—/)
})

test("Desktop pill switches and restores model and variant in the same session", async () => {
  const initial = { providerID: "a", modelID: "Atlas", variant: "high" }
  let current = initial
  const composer = { model: () => current, quotable: () => true, focus() {},
    setModel(model) { current = model; return true }, setVariant(variant) { current = { ...current, variant } } }
  const session = { key: "s", directory: "/demo", server: { client: { rpc: () => ({
    settings: async () => ({ model: { providerID: "b", id: "Swift" } }),
  }) } } }
  const contributions = []
  const screen = { composer }
  plugin.setup({ sessions: { current: () => session }, screen: { current: () => screen }, dialogs: { active: () => false },
    locale: { locale: () => "zh-CN" }, add: (_, c) => contributions.push(c) })
  const pill = () => contributions.find(c => c.id === "extra-model").show({ screen, session })
  await pill().run()
  assert.deepEqual(current, { providerID: "b", modelID: "Swift" })
  assert.equal(pill().label, "切回 Atlas")
  await pill().run()
  assert.deepEqual(current, initial)
  assert.equal(pill().label, "备用 · Swift")
})
