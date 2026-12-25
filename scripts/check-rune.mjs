import ts from "typescript"
import { resolve } from "node:path"

const config = resolve(process.argv[2], "node_modules/@opencode/plugin/gui-experimental/tsconfig.json")
const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, {
  ...ts.sys, onUnRecoverableConfigFileDiagnostic(d) { throw Error(String(d.messageText)) },
})
const program = ts.createProgram([...parsed.fileNames, resolve("gui/init.ts")], parsed.options)
const errors = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)]
if (errors.length) {
  console.error(ts.formatDiagnostics(errors, { ...ts.sys, getCanonicalFileName: f => f, getNewLine: () => "\n" }))
  process.exitCode = 1
}
