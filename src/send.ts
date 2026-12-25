import type { Plugin } from "@opencode/plugin"
import type { CommandInvocation } from "@opencode/plugin/promise/command"
import { Schema } from "effect"
import { translate } from "./ui.ts"
import { ModelSelection, PROVIDER, SEND_COMMAND, errorText } from "./settings.ts"

const SavedSelection = Schema.Struct({
  ...ModelSelection.fields,
  variant: Schema.optional(Schema.String),
  temporaryID: Schema.String,
  temporaryProviderID: Schema.optional(Schema.String),
})

// The TUI strips the command and one separator from text, but sends attachment
// offsets in coordinates of the original draft. API callers can supply offsets
// already relative to the arguments. The ASCII prefix has the same length in
// terminal cells and JS string indexes, even when the question contains CJK.
function promptArguments({ prompt }: CommandInvocation) {
  const prefixLength = SEND_COMMAND.length + 2
  function rebase<T extends { mention?: { start: number; end: number; text: string } }>(part: T): T {
    const span = part.mention
    if (!span) return part
    const start = span.start - prefixLength
    const end = span.end - prefixLength
    if (start < 0) return part
    const alreadyRelative = prompt.text.slice(span.start, span.end) === span.text
    if (alreadyRelative && prompt.text.slice(start, end) !== span.text) return part
    return { ...part, mention: { ...span, start, end } }
  }
  return {
    ...prompt,
    files: prompt.files?.map(rebase),
    agents: prompt.agents?.map(rebase),
    skills: prompt.skills?.map(rebase),
  }
}

export async function registerSend(ctx: Plugin.Context, configuredModel: () => ModelSelection | undefined, t = translate()) {
  // OpenCode 2.5 selects the model on a session, not on an individual prompt.
  // Keep the selection through tool continuations, and release it before the
  // next ordinary prompt is admitted. Different sessions never share a gate.
  const active = new Map<string, {
    ticket: string
    admitted: Promise<void>
    done: Promise<void>
    releaseModel: () => Promise<void>
    stopping?: boolean
    handedOff?: boolean
    finished?: boolean
  }>()
  const previousKey = (sessionID: string) => `previous:${sessionID}`

  async function restore(sessionID: string) {
    const key = previousKey(sessionID)
    const saved = await ctx.storage.get(key)
    if (saved === undefined) return
    const { temporaryID, temporaryProviderID = PROVIDER, ...previous } = Schema.decodeUnknownSync(SavedSelection)(saved)
    const selected = (await ctx.session.get({ sessionID })).model
    if (selected?.providerID === temporaryProviderID && selected.id === temporaryID) {
      await ctx.session.switchModel({ sessionID, model: previous })
    }
    await ctx.storage.remove(key)
  }

  await ctx.session.hook("prompt", async (event) => {
    const turn = active.get(event.sessionID)
    if (turn && event.metadata?.humanRouterTicket === turn.ticket) {
      delete event.metadata.humanRouterTicket
      return
    }
    if (turn) {
      if (event.delivery === "queue") {
        await turn.done
      } else {
        // A steer must be able to reach an active tool/agent loop, including
        // one waiting for this very input. Only wait for admission, not idle.
        await turn.admitted
        turn.handedOff = true
        await turn.releaseModel()
      }
      return
    }
    // Also recover a selection left behind by a server exit during a turn.
    await restore(event.sessionID)
  })

  await ctx.command.transform((editor) => editor.add({
    name: SEND_COMMAND,
    description: t("Send once with the second model", "仅本条消息使用备用模型"),
    async execute(input) {
      const { sessionID } = input
      const delivery = input.delivery ?? "steer"
      const model = configuredModel()
      if (!model) throw new Error(t("Run /router-config first.", "请先运行 /router-config 配置备用模型。"))
      if (!input.prompt.text.trim() && !input.prompt.files?.length) throw new Error(t("Enter a prompt.", "请输入要发送的问题。"))
      const prior = active.get(sessionID)
      if (prior) {
        if (input.delivery !== "steer" || prior.stopping) throw new Error(t("Second model is busy.", "备用模型正在回复。"))
        await prior.admitted
        if (prior.handedOff || prior.finished) await prior.releaseModel()
        if (active.get(sessionID) === prior && !prior.handedOff && !prior.finished) {
          // Reuse the owning turn and its original restoration point.
          await ctx.session.prompt({ ...promptArguments(input), sessionID, delivery, metadata: { humanRouterTicket: prior.ticket } })
          return
        }
        if (active.has(sessionID) && active.get(sessionID) !== prior) throw new Error(t("Retry sending.", "请重新发送。"))
      }

      const ticket = crypto.randomUUID()
      const admitted = Promise.withResolvers<void>()
      const gate = Promise.withResolvers<void>()
      let savedSelection = false
      let restoring: Promise<void> | undefined
      function releaseModel() {
        if (!savedSelection) return Promise.resolve()
        restoring ??= restore(sessionID)
        return restoring
      }
      const turn = { ticket, admitted: admitted.promise, done: gate.promise, releaseModel, finished: false }
      active.set(sessionID, turn)
      async function finish() {
        // Keep the admission gate through restore, but there is no generation left to stop.
        turn.finished = true
        try {
          await releaseModel()
        } finally {
          if (active.get(sessionID) === turn) active.delete(sessionID)
          gate.resolve()
        }
      }
      try {
        const session = await ctx.session.get({ sessionID })
        if (delivery !== "steer" && (session.time.busy ?? 0) > (session.time.idle ?? 0)) throw new Error(t("Wait for the current reply to finish.", "请等当前回复结束后再使用备用模型。"))
        // Model policies or a project override may have removed the provider.
        const { data: models } = await ctx.model.list({ types: ["chat"] })
        if (!models.some((m) => m.providerID === model.providerID && m.id === model.id)) {
          throw new Error(t("Model unavailable. Run /router-config.", "此目录的备用模型不可用，请运行 /router-config 重新选择。"))
        }
        await restore(sessionID)
        const previous = (await ctx.session.get({ sessionID })).model
        if (!previous) throw new Error(t("Select a primary model first.", "请先选择当前会话的常规模型。"))
        if (previous.providerID !== model.providerID || previous.id !== model.id) {
          await ctx.storage.set(previousKey(sessionID), { ...previous, temporaryID: model.id, temporaryProviderID: model.providerID })
          savedSelection = true
          await ctx.session.switchModel({ sessionID, model })
        }
        await ctx.session.prompt({ ...promptArguments(input), sessionID, delivery, metadata: { humanRouterTicket: ticket } })
      } catch (error) {
        await finish()
        throw error
      } finally {
        admitted.resolve()
      }
      // Acknowledge admission now. A long-running model or a disconnect must
      // not make the client restore an already-sent draft as a failed command.
      void ctx.session.wait({ sessionID }).finally(finish).catch((error) => {
        console.error("Human Router: 无法完成本轮模型恢复：", errorText(error))
      })
    },
  }))
  return {
    turn: async ({ sessionID }: { sessionID: string }) => {
      const turn = active.get(sessionID)
      return { active: !!turn && !turn.handedOff && !turn.finished }
    },
    async stop({ sessionID }: { sessionID: string }) {
      const turn = active.get(sessionID)
      if (!turn) return { active: false }
      await turn.admitted
      if (active.get(sessionID) !== turn || turn.handedOff || turn.finished) return { active: false }
      if (!turn.stopping) {
        turn.stopping = true
        try { await ctx.session.interrupt({ sessionID }) }
        catch (error) { turn.stopping = false; throw error }
      }
      return { active: active.get(sessionID) === turn && !turn.finished && !turn.handedOff }
    },
  }
}
