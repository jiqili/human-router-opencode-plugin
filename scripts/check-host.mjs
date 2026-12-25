import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { promisify } from "node:util"

const [version, releaseRoot] = process.argv.slice(2)
const cli = process.env.ROUTER_CLI || "opencode"
const requests = []
const mock = createServer(async (req, res) => {
  let body = ""
  for await (const chunk of req) body += chunk
  const { model, messages } = JSON.parse(body)
  requests.push({ model, last: messages.at(-1), res })
  res.writeHead(200, { "Content-Type": "text/event-stream" })
  res.flushHeaders() // Hold the generation open until Stop.
})
function finish({ res, model }) {
  const chunk = { id: "chatcmpl-1", model, object: "chat.completion.chunk", created: 123,
    choices: [{ index: 0, delta: { content: "ok" }, finish_reason: "stop" }] }
  res.end(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`)
}

async function eventually(check, message) {
  for (let i = 0; i < 30; i++) {
    if (await check()) return
    await delay(250)
  }
  throw Error(message)
}

async function checkHost(release) {
  const directory = mkdtempSync(join(tmpdir(), "router-check-"))
  const plugins = release ? [resolve(releaseRoot, "node_modules/@jiqili/human-router-opencode-plugin/src")] : [resolve("src"), resolve("gui")]
  const baseURL = `http://127.0.0.1:${mock.address().port}/v1`
  const providers = { mock: { name: "Mock", package: "@opencode/ai/providers/openai-compatible", settings: { baseURL }, models: { main: { name: "Main" } } } }
  writeFileSync(join(directory, "opencode.json"), JSON.stringify({ plugins, providers }))
  const scope = "?location%5Bdirectory%5D=" + encodeURIComponent(directory)
  async function api(method, path, body) {
    const args = ["api", method, "/api/" + path]
    if (process.env.ROUTER_TEST_SERVER) args.push("--server", process.env.ROUTER_TEST_SERVER)
    if (body) args.push("--data", JSON.stringify(body))
    const { stdout } = await promisify(execFile)(cli, args, { cwd: directory, timeout: 30000 })
    return stdout.trim() && JSON.parse(stdout)
  }
  const rpc = (name, input) => api("post", "rpc/human-router/" + name + scope, { input })
  try {
    assert.equal((await api("get", "info")).version, version)
    await eventually(async () => (await api("get", "plugin" + scope)).data.some(p =>
      p.id === "human-router" && p.state.status === "active"), "Plugin failed to activate")
    assert.ok("output" in await rpc("settings", {}))
    if (release) return console.log("Published server plugin loaded; settings RPC passed")

    const model = (await api("get", "model" + scope + "&types=chat")).data.find(m => m.providerID === "mock" && m.id === "main")
    assert.ok(model, "No primary model in host catalog")
    const { data: session } = await api("post", "session", { location: { directory }, title: "Compatibility check",
      model: { id: model.id, providerID: model.providerID } })
    const path = "session/" + session.id
    try {
      const primary = (await api("get", path)).data.model
      await rpc("configure", { modelID: "router-test", baseURL, apiKey: "" })
      await api("post", path + "/prompt", { text: "Start", delivery: "steer" })
      await eventually(() => requests.length, "Primary never received the request")
      assert.equal(requests[0].model, "main")
      const uri = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAOSURBVChTY2AYBYMTAAABmgABAB78vAAAAABJRU5ErkJggg=="
      const steer = { name: "router-send", text: "Inspect", delivery: "steer", files: [{ name: "dot.png", uri }] }
      await api("post", path + "/command", steer)
      assert.equal((await api("get", path)).data.model.id, "router-test")
      finish(requests[0])
      await eventually(() => requests.length >= 2, "Steer was not delivered")
      assert.equal(requests[1].model, "router-test")
      assert.ok(requests[1].last.content.some(part => part.image_url?.url === uri))
      const input = { sessionID: session.id }
      assert.equal((await rpc("turn", input)).output.active, true)
      await api("post", path + "/prompt", { text: "Back", delivery: "steer" })
      finish(requests[1])
      await eventually(() => requests.length >= 3, "Primary did not take over")
      assert.equal(requests[2].model, "main")
      await api("post", path + "/command", { ...steer, text: "" })
      finish(requests[2])
      await eventually(() => requests.length >= 4, "Attachment-only steer failed")
      assert.equal(requests[3].model, "router-test")
      assert.ok(requests[3].last.content.some(part => part.image_url?.url === uri))
      await rpc("stop", input)
      await eventually(async () => (await rpc("turn", input)).output.active === false &&
        (await api("get", path)).data.model.id === primary.id, "Turn did not stop or restore")
      assert.deepEqual((await api("get", path)).data.model, primary)
      console.log("Secondary send, Stop and primary restoration passed")
    } finally { await api("delete", path) }
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

await new Promise(resolve => mock.listen(0, "127.0.0.1", resolve))
try {
  await checkHost(false)
  await checkHost(true)
} finally {
  mock.closeAllConnections()
  mock.close()
}
