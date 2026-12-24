import type { OpenCodeClient } from "@opencode/client"

export function translate(locale = Intl.DateTimeFormat().resolvedOptions().locale) {
  return (en: string, zh: string) => /^zh($|[-_])/i.test(locale) ? zh : en
}

export type Translate = ReturnType<typeof translate>

export function shortcut(value: unknown) {
  const key = typeof value === "string" ? value.trim().toLowerCase() : ""
  if (key === "none") return undefined
  return /^(ctrl|alt|ctrl\+alt)(\+shift)?\+([a-z0-9]|enter|return)$/.test(key)
    ? key.replace(/enter$/, "return") : "ctrl+return"
}

export function label(id: string) {
  const name = id.split("/").at(-1) || id
  return name.length > 19 ? `${name.slice(0, 12)}…${name.slice(-6)}` : name
}

export async function usage(client: OpenCodeClient, sessionID: string, t: Translate) {
  const rows = new Map<string, { calls: number; input: number; output: number; reasoning: number; read: number; write: number; cost: number; missing: boolean }>()
  const seen = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await client.message.list(cursor ? { sessionID, cursor } : { sessionID, type: "assistant", order: "asc", limit: 100 })
    if (!page.data.length) break
    for (const m of page.data) {
      if (m.type !== "assistant" || m.time.completed == null || seen.has(m.id)) continue
      seen.add(m.id)
      const key = `${m.model.providerID}/${m.model.id}`
      const row = rows.get(key) ?? { calls: 0, input: 0, output: 0, reasoning: 0, read: 0, write: 0, cost: 0, missing: false }
      rows.set(key, row)
      row.calls++
      if (m.tokens) {
        row.input += m.tokens.input
        row.output += m.tokens.output
        row.reasoning += m.tokens.reasoning
        row.read += m.tokens.cache.read
        row.write += m.tokens.cache.write
      } else row.missing = true
      row.cost += m.cost ?? 0
      if (m.cost == null || m.cost === 0) row.missing = true
    }
    cursor = page.cursor.next ?? undefined
  } while (cursor)
  if (!rows.size) return t("No completed calls yet.", "暂无已完成的调用。")
  const lines = Array.from(rows, ([name, r]) => [
    name,
    `${t("Calls", "调用")} ${r.calls} · ${t("In/out", "输入/输出")} ${r.input}/${r.output} · ${t("Reasoning", "推理")} ${r.reasoning}`,
    `${t("Cache read/write", "缓存读/写")} ${r.read}/${r.write} · ${r.cost ? `$${r.cost.toFixed(6)}` : "—"}${r.missing ? " *" : ""}`,
  ].join("\n"))
  if ([...rows.values()].some(r => r.missing)) lines.push(t("* Usage incomplete or zero price. — = free or unpriced.", "* 用量不完整或价格为零。— 表示免费或未定价。"))
  return lines.join("\n\n")
}
