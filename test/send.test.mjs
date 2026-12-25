import assert from "node:assert/strict"
import test from "node:test"
import { registerSend } from "../src/send.ts"
import { normalizeSettings } from "../src/settings.ts"

const regular = { providerID: "primary", id: "reasoner", variant: "high" }
const extra = { providerID: "human-router", id: "self-hosted/model" }

async function fixture(backup = extra) {
  const storage = new Map()
  const models = new Map([["one", regular], ["two", regular]])
  const requests = []
  const interrupted = []
  const accepted = Promise.withResolvers()
  const finished = Promise.withResolvers()
  let command, onPrompt
  const ctx = {
    model: { list: async () => ({ data: [backup] }) },
    command: { transform: (register) => register({ add: (definition) => { command = definition } }) },
    storage: {
      get: (key) => storage.get(key),
      set: (key, value) => storage.set(key, value),
      remove: (key) => storage.delete(key),
    },
    session: {
      hook: (_name, hook) => { onPrompt = hook },
      get: (input) => ({ model: models.get(input.sessionID), time: {} }),
      switchModel: ({ sessionID, model }) => models.set(sessionID, model),
      prompt: async (input) => {
        await onPrompt(input)
        requests.push({ ...input, model: models.get(input.sessionID) })
        accepted.resolve()
      },
      wait: () => finished.promise,
      interrupt: async ({ sessionID }) => { interrupted.push(sessionID) },
    },
  }
  const router = await registerSend(ctx, () => backup)
  return { ctx, models, requests, accepted, finished, storage, command, router, interrupted }
}

test("Only live secondary turns can be stopped, and repeat stop requests are ignored", async () => {
  const f = await fixture()
  await f.command.execute({ sessionID: "one", prompt: { text: "question" }, delivery: "steer" })
  assert.deepEqual(await f.router.turn({ sessionID: "one" }), { active: true })
  assert.deepEqual(await f.router.stop({ sessionID: "two" }), { active: false })
  await Promise.all([f.router.stop({ sessionID: "one" }), f.router.stop({ sessionID: "one" })])
  assert.deepEqual(f.interrupted, ["one"])
  await f.ctx.session.prompt({ sessionID: "one", text: "change direction", delivery: "steer" })
  assert.deepEqual(await f.router.stop({ sessionID: "one" }), { active: false })
  f.finished.resolve()
})

test("Stop is inactive while the finished turn restores the primary model", async () => {
  const f = await fixture()
  const input = { sessionID: "one" }
  await f.command.execute({ ...input, prompt: { text: "question" }, delivery: "steer" })
  const started = Promise.withResolvers()
  const restored = Promise.withResolvers()
  f.ctx.session.switchModel = () => { started.resolve(); return restored.promise }
  f.finished.resolve()
  await started.promise
  assert.equal((await f.router.turn(input)).active, false)
  assert.equal((await f.router.stop(input)).active, false)
  assert.deepEqual(f.interrupted, [])
  restored.resolve()
})

test("备用发送保留附件与上下文标记；另一会话独立；下一条恢复原模型和变体", async () => {
  const f = await fixture()
  const start = "/router-send check ".length
  const file = { uri: "file:///example.ts", mention: { text: "@example.ts", start, end: start + "@example.ts".length } }
  const send = f.command.execute({ sessionID: "one", prompt: { text: "check @example.ts", files: [file] }, delivery: "steer" })
  await f.accepted.promise
  assert.deepEqual(f.requests[0].model, extra)
  assert.deepEqual(f.requests[0].files, [{ uri: file.uri, mention: { text: "@example.ts", start: 6, end: 17 } }])
  assert.deepEqual(f.requests[0].metadata, {})
  await assert.rejects(f.command.execute({ sessionID: "one", prompt: { text: "duplicate" } }), /正在回复|Second model is busy/)
  const next = f.ctx.session.prompt({ sessionID: "one", text: "next", delivery: "queue" })
  await f.ctx.session.prompt({ sessionID: "two", text: "independent" })
  assert.deepEqual(f.requests.map((r) => r.text), ["check @example.ts", "independent"])
  f.finished.resolve()
  await Promise.all([send, next])
  assert.deepEqual(f.requests.map((r) => r.model), [extra, regular, regular])
  assert.equal(f.storage.size, 0)
})

test("busy primary → secondary → secondary → primary → secondary preserves attachments and restores the original variant", async () => {
  const f = await fixture()
  f.ctx.session.get = ({ sessionID }) => ({ model: f.models.get(sessionID), time: { busy: 2, idle: 1 } })
  const file = { uri: "data:image/png;base64,AA==", name: "dot.png" }
  const input = { sessionID: "one", delivery: "steer" }
  const send = () => f.command.execute({ ...input, prompt: { text: "", files: [file] } })
  await send()
  await send()
  assert.deepEqual(f.requests[1].files, [file])
  await f.ctx.session.prompt({ ...input, text: "back" })
  assert.equal((await f.router.turn(input)).active, false)
  await send()
  assert.equal((await f.router.turn(input)).active, true)
  assert.deepEqual(f.requests.map(r => r.model), [extra, extra, regular, extra])
  f.finished.resolve()
  await f.ctx.session.prompt({ ...input, delivery: "queue", text: "later" })
  assert.deepEqual(f.models.get("one"), regular)
  assert.equal(f.storage.size, 0)
})

test("普通即时消息可以在备用模型执行中途转回原模型，无需等待会话空闲", async () => {
  const f = await fixture()
  await f.command.execute({ sessionID: "one", prompt: { text: "question" }, delivery: "steer" })
  await f.ctx.session.prompt({ sessionID: "one", text: "change direction", delivery: "steer" })
  assert.deepEqual(f.requests.map((r) => r.model), [extra, regular])
  f.finished.resolve()
})

test("服务重开后恢复未结束的临时选择，但不覆盖后来选择的新部署", async () => {
  const f = await fixture()
  for (const [sessionID, selected] of [["one", extra], ["two", { ...extra, id: "another-deployment" }]]) {
    f.storage.set(`previous:${sessionID}`, { ...regular, temporaryID: extra.id })
    f.models.set(sessionID, selected)
    await f.ctx.session.prompt({ sessionID, text: "continue" })
  }
  assert.deepEqual(f.requests.map((r) => r.model), [regular, { ...extra, id: "another-deployment" }])
  assert.equal(f.storage.size, 0)
})

test("发送失败时恢复选择；用户在另一客户端手动换模型时保留新选择", async () => {
  const f = await fixture()
  const input = { sessionID: "one", prompt: { text: "question" }, delivery: "steer" }
  const prompt = f.ctx.session.prompt
  f.ctx.session.prompt = async () => { throw new Error("附件不可读") }
  await assert.rejects(f.command.execute(input), /附件不可读/)
  assert.deepEqual(f.models.get("one"), regular)
  f.ctx.session.prompt = prompt
  const send = f.command.execute(input)
  await f.accepted.promise
  const selected = { providerID: "another", id: "explicit-choice" }
  f.models.set("one", selected)
  f.finished.resolve()
  await send
  await f.ctx.session.prompt({ sessionID: "one", text: "follow up" })
  assert.deepEqual(f.models.get("one"), selected)
})

test("云端备用模型按 Provider 和完整模型 ID 匹配；同名模型不会被误恢复", async () => {
  const backup = { providerID: "openrouter", id: "z-ai/glm-5.1" }
  const f = await fixture(backup)
  const input = { sessionID: "one", prompt: { text: "question" }, delivery: "steer" }
  await f.command.execute(input)
  assert.deepEqual(f.requests[0].model, backup)
  assert.equal(f.storage.get("previous:one").temporaryProviderID, backup.providerID)

  const selected = { ...backup, providerID: "another" }
  f.models.set("one", selected)
  f.finished.resolve()
  await f.ctx.session.prompt({ sessionID: "one", text: "follow up", delivery: "queue" })
  assert.deepEqual(f.requests[1].model, selected)
  assert.equal(f.storage.size, 0)
})

test("配置接受实际部署 ID 和 API 前缀，拒绝凭据 URL 或具体接口路径", () => {
  const input = { baseURL: "https://local.example/proxy/v1///", modelID: " Qwen/Qwen3-8B ", apiKey: " test-key " }
  assert.deepEqual(normalizeSettings(input), { baseURL: "https://local.example/proxy/v1", modelID: "Qwen/Qwen3-8B", apiKey: "test-key" })
  for (const baseURL of ["file:///etc", "https://token@host/v1", "http://host/v1/chat/completions", "http://host/v1?key=123"]) {
    assert.throws(() => normalizeSettings({ ...input, baseURL }))
  }
  assert.throws(() => normalizeSettings({ ...input, modelID: " " }))
  assert.throws(() => normalizeSettings({ ...input, apiKey: "key\ninjection" }))
})
