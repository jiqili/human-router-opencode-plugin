import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { runInNewContext } from "node:vm"
import ts from "typescript"

// Rune supplies these two modules at runtime. Exercise the actual registered handlers.
const source = readFileSync(new URL("../gui/init.ts", import.meta.url), "utf8")
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } })
function fixture(desktopVersion = "2.6.7") {
  const calls = [], commands = {}, tabs = [], errors = []
  const state = { text: "hello", session: { id: "s", serverId: "local" }, ok: true }
  const services = {
    App: { Version: desktopVersion },
    Composer: { Active: () => true, Directory: () => "/demo", Text: () => state.text, IsEmpty: () => !state.text.trim(), SetText: text => { state.text = text },
      Model: () => ({ providerId: "primary", modelId: "one", variant: "high" }), Agent: () => "build", Composing: () => false, Focus() {} },
    Server: { OnEvent: () => ({ Connect: fn => { state.event = fn } }), async RpcAsync(_, method, input) {
      if (method === "stop") state.stop = input.sessionID
      return { ok: true, json: { output: method === "settings" ? { model: { id: "two" } } : { active: !!state.running } } }
    },
      async RequestAsync(method, path, body) {
        calls.push({ method, path, body })
        if (path === "/api/session") return { ok: true, json: { data: { id: "new" } } }
        state.onSend?.()
        return { ok: state.ok }
      } },
    Sessions: { Routed: () => state.session, Get: () => state.session },
    Tabs: { Open: spec => tabs.push(spec) }, Dialog: { AnyOpen: () => false },
    Toast: { Error: (...args) => errors.push(args), Info() {} }, I18n: { Locale: () => ({ tag: "en" }) },
  }
  let slot
  const ui = { row: (_, children) => ({ ...children[0].child, fill: children[0].fill, cursor: children[0].cursor, primary: children[1] }),
    box: (props, [child]) => ({ ...child, ...props, child }), iconButton: props => props, icon: name => ({ icon: name }) }
  const exports = {}
  let version = 0
  const task = { spawn: fn => { state.firstCheck = fn }, delay: (seconds, fn) => {
    if (seconds < 0.1) state.retry = fn
    else state.timeout = fn
  } }
  runInNewContext(compiled.outputText, { exports, task, require: name => ({ __esModule: true, default: name === "@opencode/ui" ? ui : { defineWindow: fn => fn } }) })
  exports.default({ CreateSignal: () => ({ Fire: () => version++, Version: () => version }),
    GetService: name => services[name], AddSlot: value => { slot = value }, AddCommand: cmd => { commands[cmd.id] = cmd } })
  assert.equal(slot.at, "composer.toolbar")
  services.Composer.Focused = () => true
  const cache = new Map()
  const button = (dark = false) => slot.render({ dark, Memo: (_, version, build) => {
    if (!cache.has(version)) cache.set(version, build())
    return cache.get(version)
  } })
  return { state, calls, tabs, errors, button, press: button().onPress, shortcut: commands.send.run, command: commands.send }
}

test("Rune keeps the secondary button gray in both themes, including empty drafts", () => {
  const f = fixture()
  for (const text of ["hello", ""]) {
    f.state.text = text
    assert.equal(f.button().fill, "#EAEAEA")
    assert.equal(f.button(true).fill, "#414141")
  }
})

test("Rune disables secondary send and consumes Alt+Enter without sending when the draft is blank", async () => {
  const f = fixture()
  assert.equal(f.command.bind, "alt+enter")
  assert.equal(f.command.section, "prompt")
  assert.equal(f.command.editable, true)
  assert.equal(f.command.enabled(), true)
  for (const text of ["", " \n\t"]) {
    f.state.text = text
    assert.equal(f.button().disabled, true)
    assert.equal(f.button().onPress, undefined)
    assert.equal(f.shortcut(), undefined)
    assert.equal(f.calls.length, 0)
  }
  f.state.text = "你好"
  assert.equal(f.button().disabled, false)
  await f.button().onPress()
  await f.state.timeout()
  assert.equal(f.button().disabled, true)
})

test("Rune toolbar sends once, ignores double-click and clears accepted text", async () => {
  const f = fixture()
  await Promise.all([f.press(), f.press()])
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].path, "/api/session/s/command")
  assert.equal(f.calls[0].body.name, "router-send")
  assert.equal(f.calls[0].body.text, "hello")
  assert.equal(f.state.text, "")
  await f.state.timeout()
  assert.equal(f.button().icon, "arrow-up")
})

test("Rune secondary button uses a forbidden cursor only when disabled", () => {
  const f = fixture()
  assert.equal(f.button().cursor, undefined)
  f.state.text = "  "
  assert.equal(f.button().cursor, "not-allowed")
  f.state.text = "next prompt"
  f.state.session.busy = true
  assert.equal(f.button().cursor, "not-allowed")
})

test("Rune keeps the primary overlay after a desktop upgrade", async () => {
  const f = fixture("2.6.8")
  assert.equal(f.button().primary.disabled, false)
  await f.press()
  assert.equal(f.button().primary.disabled, true)
  assert.equal(typeof f.button().primary.onPress, "function")
  assert.equal(f.button().icon, "stop")
  assert.equal(f.calls[0].body.name, "router-send")
})

test("Rune primary overlay only intercepts clicks during a secondary turn", async () => {
  const f = fixture()
  assert.equal(f.button().primary.disabled, false)
  assert.equal(f.button().primary.onPress, undefined)
  const sending = f.press()
  assert.equal(f.button().primary.disabled, true)
  await sending
  f.state.running = true
  f.state.session.busy = true
  f.state.text = "a new draft"
  const locked = f.button().primary
  assert.equal(locked.disabled, true)
  assert.equal(locked.icon, "arrow-up")
  locked.onPress()
  assert.equal(f.state.stop, undefined)
  assert.equal(f.calls.length, 1)
  await f.button().onPress()
  assert.equal(f.button().primary.disabled, true)
  f.state.running = false
  f.state.session.busy = false
  await f.state.timeout()
  assert.equal(f.button().primary.onPress, undefined)
  assert.equal(f.button().primary.disabled, false)
  assert.equal(f.state.text, "a new draft")
  f.state.session.busy = true
  f.state.text = ""
  assert.equal(f.button().primary.icon, "stop")
  assert.equal(f.button().disabled, true)
})

test("Rune Alt+Enter keeps Stop across agent transitions and targets only the owning session", async () => {
  const f = fixture()
  const sending = f.shortcut()
  assert.equal(f.button().icon, "clock")
  await sending
  const session = f.state.session
  f.state.running = true
  await f.state.timeout()
  assert.equal(session.busy, undefined)
  const stop = f.button()
  assert.equal(stop.icon, "stop")
  assert.equal(stop.disabled, false)
  f.state.session = { ...session, id: "other" }
  await stop.onPress()
  assert.equal(f.state.stop, undefined)
  assert.equal(f.button().icon, "arrow-up")
  f.state.session = session
  await f.button().onPress()
  assert.equal(f.state.stop, "s")
  assert.equal(f.button().disabled, true)
  f.state.running = false
  await f.state.timeout()
  assert.equal(f.button().icon, "arrow-up")
  assert.equal(f.button().disabled, true)
})

test("Rune clears Stop on terminal events without waiting for the periodic check", async () => {
  for (const status of ["succeeded", "failed", "interrupted"]) {
    const f = fixture()
    f.state.running = true
    await f.press()
    await f.state.firstCheck()
    const event = { type: `session.execution.${status}`, serverId: "local", data: { sessionID: "s" } }
    await f.state.event({ ...event, serverId: "other" })
    assert.equal(f.state.retry, undefined)
    await f.state.event(event)
    assert.equal(f.button().icon, "stop")
    f.state.running = false
    await f.state.retry()
    assert.equal(f.button().icon, "arrow-up")
    assert.equal(f.button().disabled, true)
  }
})

test("Rune checks immediately when a short response finishes before acknowledgement", async () => {
  const f = fixture()
  await f.press()
  await f.state.firstCheck()
  assert.equal(f.button().icon, "arrow-up")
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
