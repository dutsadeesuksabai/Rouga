const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')
const { version } = require('../package.json')

function run(t, args) {
  const cwd = mkdtempSync(join(tmpdir(), 'rouga-demo-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const file = join(cwd, 'env.rouga')
  const config = 'ROUGA_BANGKOK__PORT=invalid-file-value'
  writeFileSync(file, config)
  const env = { ...process.env, ROUGA_CHIANG_MAI__PORT: 'invalid-env-value' }
  const cli = join(__dirname, '..', 'bin', 'rouga.mjs')
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8', timeout: 10000 })
  assert.ifError(result.error)
  assert.deepEqual(readdirSync(cwd), ['env.rouga'])
  assert.equal(readFileSync(file, 'utf8'), config)
  return result
}

test('the default command and demo alias query the same two databases without using app settings', (t) => {
  const { status, stdout, stderr } = run(t, [])
  assert.equal(status, 0, stderr)
  assert.match(stdout, /SKU COFFEE-01/)
  assert.match(stdout, /BANGKOK\s+12 units/)
  assert.match(stdout, /CHIANG_MAI\s+8 units/)
  assert.match(stdout, /Total\s+20 units/)
  assert.match(stdout, /rouga\('BANGKOK'\)\.sql\(/)
  const alias = run(t, ['demo'])
  assert.equal(alias.status, 0, alias.stderr)
  assert.equal(alias.stdout, stdout)
})

test('help aliases document the default command, demo alias and available flags', (t) => {
  for (const command of ['--help', '-h', 'help']) {
    const { status, stdout, stderr } = run(t, [command])
    assert.equal(status, 0, stderr)
    assert.match(stdout, /^\s*npx rouga@latest(?:\s|$)/m)
    assert.match(stdout, /^\s*npx rouga demo(?:\s|$)/m)
    assert.match(stdout, /^\s*npx rouga --help(?:\s|$)/m)
    assert.match(stdout, /^\s*npx rouga --version(?:\s|$)/m)
    assert.doesNotMatch(stdout, /SKU COFFEE-01/)
  }
})

test('version aliases report only the package version', (t) => {
  for (const command of ['--version', '-v', 'version']) {
    const { status, stdout, stderr } = run(t, [command])
    assert.equal(status, 0, stderr)
    assert.equal(stdout.trim(), version)
  }
})

test('unknown commands and extra arguments show usage and exit unsuccessfully', (t) => {
  for (const args of [['unknown'], ['--unknown'], ['demo', '--extra'], ['--help', 'demo'], ['version', 'extra']]) {
    const { status, stdout, stderr } = run(t, args)
    assert.equal(status, 1)
    assert.equal(stdout, '')
    assert.match(stderr, /npx rouga@latest/)
    assert.match(stderr, /npx rouga demo/)
  }
})
