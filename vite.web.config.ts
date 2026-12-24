import { defineConfig } from "vite"
import { version } from "./package.json"

export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [{
    name: "human-router-web",
    generateBundle(_, bundle) {
      this.emitFile({ type: "asset", fileName: "manifest.json", source: JSON.stringify({
        manifest_version: 3, name: "Human Router for OpenCode", version,
        content_scripts: [{ matches: ["http://127.0.0.1/*", "http://localhost/*"], js: ["human-router.user.js"] }],
      }, null, 2) })
      const script = bundle["human-router.user.js"]
      if (script.type !== "chunk") throw new Error("Missing userscript")
      script.code = `// ==UserScript==
// @name         Human Router for OpenCode
// @namespace    https://github.com/jiqili/human-router-opencode-plugin
// @version      ${version}
// @match        http://127.0.0.1/*
// @match        http://localhost/*
// @grant        none
// @sandbox      DOM
// @noframes
// ==/UserScript==\n${script.code}`
    },
  }],
  build: {
    outDir: "dist/web",
    lib: { entry: "src/web.ts", formats: ["iife"], name: "HumanRouter", fileName: () => "human-router.user.js" },
  },
})
