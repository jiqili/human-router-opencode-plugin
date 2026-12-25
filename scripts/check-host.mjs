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
const mock = createServer((req, res) => {
  req.resume()
  res.writeHead(200, { "Content-Type": "text/event-stream" })
  res.flushHeaders() // Hold the generation open until Stop.
})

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
  writeFileSync(join(directory, "opencode.json"), JSON.stringify({ plugins }))
  const scope = "?location%5Bdirectory%5D=" + encodeURIComponent(directory)
  async function api(method, path, body) {
    const args = ["api", method, "/api/" + path]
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

    const [model] = (await api("get", "model" + scope + "&types=chat")).data
    assert.ok(model, "No primary model in host catalog")
    const { data: session } = await api("post", "session", { location: { directory }, title: "Compatibility check",
      model: { id: model.id, providerID: model.providerID } })
    const path = "session/" + session.id
    try {
      const primary = (await api("get", path)).data.model
      await rpc("configure", { modelID: "router-test", baseURL: `http://127.0.0.1:${mock.address().port}/v1`, apiKey: "" })
      let started = false
      mock.once("request", () => { started = true })
      await api("post", path + "/command", { name: "router-send", text: "Local model test" })
      await eventually(() => started, "Mock model never received the request")
      const input = { sessionID: session.id }
      assert.equal((await rpc("turn", input)).output.active, true)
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
