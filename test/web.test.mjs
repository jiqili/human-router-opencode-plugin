import assert from "node:assert/strict"
import test from "node:test"
import plugin from "../src/server.ts"

test("Web /router preserves nested model IDs, custom endpoints and the last valid selection", async () => {
  const commands = new Map()
  const model = { providerID: "cloud", id: "vendor/model" }
  const custom = { baseURL: "http://localhost:8000/v1", modelID: "local", apiKey: "test" }
  let saved = { model: { providerID: "human-router", id: "local" }, custom }
  let rpc
  await plugin.setup({
    options: {}, location: { directory: "/demo" },
    storage: { get: () => saved, set: (key, value) => { assert.equal(key, "settings:/demo"); saved = value } },
    model: { list: () => ({ data: [model] }) },
    provider: { transform() {} }, session: { hook() {} },
    command: { transform: fn => fn({ add: cmd => commands.set(cmd.name, cmd) }) },
    rpc: { register: (_, methods) => { rpc = methods } },
  })
  const run = text => commands.get("router").execute({ prompt: { text } })
  await run(" cloud/vendor/model ")
  await assert.rejects(run("other/vendor/model"))
  await assert.rejects(run("cloud"))
  assert.deepEqual(saved, { model, custom })
  assert.deepEqual(await rpc.settings(), { model, custom: { baseURL: custom.baseURL, modelID: "local" } })
})
