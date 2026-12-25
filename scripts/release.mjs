import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'))
assert.equal(name, '@jiqili/human-router-opencode-plugin')
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
assert.equal(lock.version, version, 'Run npm version to update the lockfile')
assert.equal(lock.packages[''].version, version)
assert.equal(readFileSync('gui/plugin.toml', 'utf8').match(/^version = "([^"]+)"/m)?.[1], version, 'Update gui/plugin.toml')

// Only stable X.Y.Z releases are eligible for the npm latest tag.
function parts(value) {
  assert.match(value, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
  return value.split('.').map(BigInt)
}
const candidate = parts(version)
function newerThan(value) {
  const other = parts(value)
  const index = candidate.findIndex((n, i) => n !== other[i])
  return index !== -1 && candidate[index] > other[index]
}
const { GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, BEFORE, REQUESTED } = process.env
const metadata = JSON.parse(execSync('npm view @jiqili/human-router-opencode-plugin dist-tags versions --json --prefer-online --registry=https://registry.npmjs.org', { encoding: 'utf8' }))
const latest = metadata['dist-tags'].latest
const eligible = newerThan(latest) && !metadata.versions.includes(version)
let publish = false
if (GITHUB_EVENT_NAME === 'push' && GITHUB_REF === 'refs/heads/main') {
  assert.match(BEFORE, /^[0-9a-f]{40}$/)
  const previous = JSON.parse(execFileSync('git', ['show', `${BEFORE}:package.json`], { encoding: 'utf8' }))
  publish = eligible && newerThan(previous.version)
} else if (GITHUB_EVENT_NAME === 'workflow_dispatch' && REQUESTED) {
  assert.equal(GITHUB_REF, 'refs/heads/main', 'Publish only from main')
  assert.equal(REQUESTED, version, 'Requested version must match package.json')
  assert.ok(eligible, 'Version already exists or is not newer than npm latest')
  publish = true
}
const summary = `${name}: npm latest ${latest}, candidate ${version}. ${publish ? 'Publish after tests.' : 'Dry run only.'}`
console.log(summary)
if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${summary}\n`)
if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `version=${version}\npublish=${publish}\n`)
