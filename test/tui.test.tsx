/** @jsxImportSource @opentui/solid */
import { test, expect } from "bun:test"
import { testRender, useRenderer } from "@opentui/solid"
import { createSignal } from "solid-js"
import plugin from "../src/tui.tsx"
import { configure } from "../src/configure.ts"

test("TUI model search combines provider and model terms and keeps nested IDs", async () => {
  const models = ["a", "b"].map(providerID => ({ providerID, id: "sub/model", name: "Atlas" }))
  let saved
  const client = {
    model: { list: async () => ({ data: models }) },
    provider: { list: async () => ({ data: [{ id: "b", name: "Cloud" }] }) },
    rpc: () => ({ settings: async () => null, configure: async value => { saved = value } }),
  }
  await configure(client, "/demo", { select: async spec => {
    expect(spec.placeholder).toBeTruthy()
    expect(spec.search("unknown", spec.options)).toHaveLength(0)
    const matches = spec.search("CLOUD atlas sub/", spec.options)
    expect(matches).toHaveLength(1)
    return matches[0].value
  } }, undefined, "grouped")
  expect(saved).toEqual({ providerID: "b", id: "sub/model" })
})

for (const detailed of [true, false]) test(`TUI renders and clicks both sends and Stop (details: ${detailed})`, async () => {
  const [busy, setBusy] = createSignal(false)
  let extra = false, editor, slot
  const calls = []
  const commands = new Map()
  const rpc = {
    settings: async () => ({ model: { id: "Swift" } }),
    turn: async () => ({ active: extra }),
    stop: async ({ sessionID }) => { calls.push(`stop:${sessionID}`); extra = false; setBusy(false) },
  }
  const screen = await testRender(() => {
    plugin.setup({
      renderer: useRenderer(), location: { directory: "/demo" }, options: { language: "en" },
      theme: { text: { base: "#ffffff", muted: "#888888" } },
      data: { session: { status: () => busy() ? "running" : "idle" }, location: { command: { list: () => [{ name: "router-send" }] } } },
      client: { rpc: () => rpc, session: { interrupt: async ({ sessionID }) => { calls.push(`interrupt:${sessionID}`); setBusy(false) } } },
      ui: { model: { current: () => ({ modelID: "Atlas" }) }, slot: spec => { slot = spec }, toast: { show: item => calls.push(item.message) } },
      keymap: {
        mode: { current: () => "base" },
        layer: build => { for (const cmd of build().commands) commands.set(cmd.id, cmd) },
        dispatch: id => {
          if (id !== "prompt.submit") return commands.get(id).run()
          calls.push(editor.plainText)
          extra = editor.plainText.startsWith("/router-send ")
          editor.clear()
          setBusy(true)
        },
      },
    })
    return <box><textarea ref={el => { editor = el }} focused height={1} />
      {slot.render({ mode: "normal", sessionID: "s", showDetails: detailed })}</box>
  }, { width: detailed ? 80 : 30, height: 4 })
  const frame = async () => { await screen.flush(); return screen.captureCharFrame().split("\n")[1].trim() }
  const click = async (side: number) => {
    const row = await frame()
    await screen.mockMouse.click((side ? row.lastIndexOf("[") : row.indexOf("[")) + 2, 1)
  }
  try {
    expect(await frame()).toBe(detailed ? "[– 2nd · Swift] [– Send · Atlas]" : "[– 2nd] [– Send]")
    await click(0); await click(1)
    expect(calls).toEqual([])
    editor.insertText("hello")
    expect(await frame()).toContain("[↑ 2nd")
    await click(0)
    expect(await frame()).toBe("[■ Stop · 2nd] [– Send]")
    setBusy(false) // transient idle during a tool call
    expect(await frame()).toContain("■ Stop · 2nd")
    setBusy(true)
    await click(1)
    await click(0)
    expect(calls).toEqual(["/router-send hello", "stop:s"])
    editor.insertText("next")
    await click(1)
    expect(await frame()).toBe("[– 2nd] [■ Stop · Main]")
    await click(0); await click(1)
    expect(calls).toEqual(["/router-send hello", "stop:s", "next", "interrupt:s"])
    expect(await frame()).toContain("[– 2nd")
    const shortcut = commands.get("human-router.send")
    expect(shortcut.bind).toBe("ctrl+return")
    editor.insertText("keyboard")
    await screen.flush()
    shortcut.run()
    shortcut.run()
    await screen.waitForFrame(text => text.includes("■ Stop · 2nd"))
    expect(calls.slice(4)).toEqual(["/router-send keyboard"])
    editor.insertText("steer")
    shortcut.run()
    await screen.flush()
    expect(calls.at(-1)).toBe("/router-send steer")
    extra = false
    setBusy(false)
    await screen.waitForFrame(text => !text.includes("Stop"))
    editor.insertText("draft")
    await screen.flush()
    shortcut.run()
    editor.insertText(" updated")
    await screen.flush()
    expect(editor.plainText).toBe("draft updated")
    expect(calls).toHaveLength(6)
  } finally { screen.renderer.destroy() }
})
