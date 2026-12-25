import { OpenCode } from "@opencode/client"
import { configure } from "./configure.ts"
import { Router, SEND_COMMAND, errorText } from "./settings.ts"
import { label, translate, usage } from "./ui.ts"

const client = OpenCode.make({ baseUrl: location.origin })
const t = translate(navigator.language)
const editorSelector = '[data-component="composer-editor"][contenteditable="true"]'

function button(text: string, action: () => void) {
  const element = document.createElement("button")
  element.type = "button"
  element.textContent = text
  element.style.cssText = "font:inherit;color:inherit;cursor:pointer;border:1px solid #8886;border-radius:9px;padding:6px 10px;min-height:36px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"
  element.onclick = action
  return element
}

function dialogs(signal: AbortSignal) {
  function show(title: string, description?: string, field?: HTMLInputElement | HTMLSelectElement) {
    return new Promise<string | undefined>(resolve => {
      if (signal.aborted) return resolve(undefined)
      const dialog = document.createElement("dialog")
      dialog.style.cssText = "margin:auto;padding:20px;border:1px solid #8887;border-radius:16px;background:Canvas;color:CanvasText;width:min(440px,94vw);max-height:85dvh;overflow:auto;font:14px/1.6 system-ui;box-shadow:0 10px 60px #0004"
      const form = document.createElement("form")
      form.style.cssText = "display:grid;gap:14px;grid-template-columns:minmax(0,1fr)"
      const heading = document.createElement("strong")
      heading.textContent = title
      form.append(heading)
      if (description) {
        const text = document.createElement("div")
        text.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere"
        text.textContent = description
        form.append(text)
      }
      if (field) {
        field.setAttribute("aria-label", title)
        field.style.cssText = "width:100%;background:Canvas;color:CanvasText;border:1px solid #8888;border-radius:8px;padding:8px;font-size:16px"
        form.append(field)
      }
      const actions = document.createElement("div")
      actions.style.cssText = "display:flex;justify-content:end;gap:8px"
      const cancel = () => dialog.close()
      if (field) actions.append(button(t("Cancel", "取消"), cancel))
      const ok = button(t("OK", "确定"), () => form.requestSubmit())
      actions.append(ok)
      form.append(actions)
      form.onsubmit = event => { event.preventDefault(); dialog.close("ok") }
      dialog.onclose = () => {
        signal.removeEventListener("abort", cancel)
        dialog.remove()
        resolve(dialog.returnValue === "ok" ? field?.value : undefined)
      }
      signal.addEventListener("abort", cancel)
      dialog.append(form)
      document.body.append(dialog)
      dialog.showModal()
      field?.focus()
    })
  }
  const api: Parameters<typeof configure>[2] = {
    prompt(options) {
      const input = document.createElement("input")
      input.type = options.secret ? "password" : "text"
      input.autocomplete = "off"
      input.placeholder = options.placeholder ?? ""
      input.value = options.value ?? ""
      return show(options.title, options.description, input)
    },
    async select(options) {
      const select = document.createElement("select")
      options.options.forEach((item, i) => {
        const text = item.description && item.description !== item.title ? `${item.title} · ${item.description}` : item.title
        select.add(new Option(text, String(i), false, item.value === options.current))
      })
      const index = await show(options.title, undefined, select)
      return index === undefined ? undefined : options.options[Number(index)]?.value
    },
  }
  return { ...api, show }
}

// Let OpenCode serialize the draft (including files and mentions) and restore it on error.
function send(form: HTMLFormElement) {
  const editor = form.querySelector<HTMLElement>(editorSelector)
  if (!editor) return
  editor.focus()
  const prefix = `/${SEND_COMMAND} `
  if (!editor.innerText.startsWith(prefix)) {
    if (editor.innerText.trimStart().startsWith("/")) throw new Error(t("Finish the slash command first.", "请先完成当前斜杠命令。"))
    window.getSelection()?.collapse(editor, 0)
    if (!document.execCommand("insertText", false, prefix) || !editor.innerText.startsWith(prefix)) {
      throw new Error(t("Use /router-send manually.", "请手动使用 /router-send。"))
    }
  }
  form.requestSubmit()
}

async function mount(form: HTMLFormElement, sessionID: string, signal: AbortSignal) {
  const session = await client.session.get({ sessionID }, { signal })
  const directory = session.location.directory
  const settings = () => client.rpc(Router).settings({}, { location: { directory }, signal })
  const saved = await settings()
  if (signal.aborted || form.querySelector("[data-human-router]")) return
  const dialog = dialogs(signal)
  const bar = document.createElement("div")
  bar.dataset.humanRouter = ""
  bar.style.cssText = "display:flex;gap:6px;align-items:center;padding:6px 10px;font:13px system-ui;flex-wrap:wrap"
  let busy = false
  async function run(action: () => Promise<void>) {
    if (busy || signal.aborted) return
    busy = true
    try { await action() } catch (error) { await dialog.show("Human Router", errorText(error)) }
    finally { busy = false }
  }
  function update(id?: string) {
    second.textContent = `${t("2nd", "备用")} · ${id ? label(id) : t("Configure", "配置")}`
    second.title = id ?? "Human Router"
  }
  async function setup() {
    const model = await configure(client, directory, dialog, t)
    if (model) update(model.id)
  }
  const route = () => run(async () => {
    const editor = form.querySelector<HTMLElement>(editorSelector)
    const draft = editor?.innerText
    const [current, commands] = await Promise.all([settings(), client.command.list({ location: { directory } }, { signal })])
    if (signal.aborted || !editor?.isConnected || draft !== editor.innerText) return
    if (!commands.data.some(command => command.name === SEND_COMMAND)) {
      throw new Error(t("Reload OpenCode to enable /router-send.", "请重新加载 OpenCode 以启用 /router-send。"))
    }
    if (!current) return setup()
    update(current.model.id)
    if (!draft?.trim()) return
    send(form)
  })
  const second = button("", route)
  update(saved?.model.id)
  bar.append(second, button(t("Settings", "配置"), () => run(setup)), button(t("Usage", "用量"), () => run(async () => {
    await dialog.show(t("Session usage · estimated USD", "会话用量 · 估算美元"), await usage(client, sessionID, t))
  })))
  form.prepend(bar)
  window.addEventListener("keydown", event => {
    if (!event.ctrlKey || event.key !== "Enter" || event.isComposing || event.shiftKey || event.altKey || event.metaKey) return
    if (!(event.target instanceof Element) || !form.contains(event.target) || !event.target.closest(editorSelector)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!event.repeat) void route()
  }, { capture: true, signal })
  signal.addEventListener("abort", () => bar.remove())
}

let active: { form: HTMLFormElement; path: string; controller: AbortController } | undefined
function sync() {
  const path = location.pathname
  const match = /^\/server\/([^/]+)\/session\/(ses_[\w-]+)\/?$/.exec(path)
  const form = document.querySelector<HTMLFormElement>('form[data-component="composer"]')
  if (active && active.path === path && active.form === form) return
  active?.controller.abort()
  active = undefined
  if (!form || !match || match[1] !== btoa(location.origin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")) return
  const controller = new AbortController()
  active = { form, path, controller }
  void mount(form, match[2], controller.signal).catch(error => {
    if (!controller.signal.aborted) console.debug("Human Router unavailable:", errorText(error))
  })
}
new MutationObserver(sync).observe(document.body, { childList: true, subtree: true })
sync()
