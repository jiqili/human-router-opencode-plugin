import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { runInNewContext } from "node:vm"
import ts from "typescript"

// Rune supplies these two modules at runtime. Exercise the actual registered handlers.
const source = readFileSync(new URL("../gui/init.ts", import.meta.url), "utf8")
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } })
function fixture() {
  const calls = [], commands = {}, tabs = [], errors = []
  const state = { text: "hello", session: { id: "s", serverId: "local" }, ok: true }
  const services = {
    Composer: { Active: () => true, Directory: () => "/demo", Text: () => state.text, SetText: text => { state.text = text },
      Model: () => ({ providerId: "primary", modelId: "one", variant: "high" }), Agent: () => "build", Composing: () => false, Focus() {} },
    Server: { RpcAsync: async () => ({ ok: true, json: { output: { model: { id: "two" } } } }),
      async RequestAsync(method, path, body) {
        calls.push({ method, path, body })
        if (path === "/api/session") return { ok: true, json: { data: { id: "new" } } }
        state.onSend?.()
        return { ok: state.ok }
      } },
    Sessions: { Routed: () => state.session }, Tabs: { Open: spec => tabs.push(spec) },
    Toast: { Error: (...args) => errors.push(args), Info() {} }, I18n: { Locale: () => ({ tag: "en" }) },
  }
  let slot
  const ui = { row: (_, children) => children[0], box: props => props, icon() {} }
  const exports = {}
  runInNewContext(compiled.outputText, { exports, require: name => ({ __esModule: true, default: name === "@opencode/ui" ? ui : { defineWindow: fn => fn } }) })
  exports.default({ GetService: name => services[name], AddSlot: value => { slot = value }, AddCommand: cmd => { commands[cmd.id] = cmd } })
  assert.equal(slot.at, "composer.toolbar")
  const button = slot.render({ Memo: (_, __, build) => build() })
  return { state, calls, tabs, errors, press: button.onPress, shortcut: commands.send.run }
}

test("Rune toolbar sends once, ignores double-click and clears accepted text", async () => {
  const f = fixture()
  await Promise.all([f.press(), f.press()])
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].path, "/api/session/s/command")
  assert.equal(f.calls[0].body.name, "router-send")
  assert.equal(f.calls[0].body.text, "hello")
  assert.equal(f.state.text, "")
})

test("Rune preserves rejected, busy and edited drafts", async () => {
  const f = fixture()
  f.state.session.busy = true
  await f.press()
  assert.equal(f.calls.length, 0)
  f.state.session.busy = false
  f.state.ok = false
  await f.shortcut()
  assert.equal(f.errors.length, 1)
  assert.equal(f.state.text, "hello")
  f.state.ok = true
  f.state.onSend = () => { f.state.text = "another draft" }
  await f.press()
  assert.equal(f.state.text, "another draft")
})

test("Rune shortcut creates a session with primary model and sends the first turn to the second model", async () => {
  const f = fixture()
  f.state.session = null
  await f.shortcut()
  assert.equal(f.calls[0].body.model.variant, "high")
  assert.equal(f.calls[1].path, "/api/session/new/command")
  assert.equal(f.tabs[0].sessionId, "new")
})
