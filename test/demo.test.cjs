const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { mkdtempSync, readdirSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')
const { version } = require('../package.json')

function run(args, options = {}) {
  const cli = join(__dirname, '..', 'bin', 'rouga.mjs')
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 10000, ...options })
  assert.ifError(result.error)
  return result
}

test('demo reads independent stock counts without loading app configuration or writing a database', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'rouga-demo-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  writeFileSync(join(cwd, 'env.rouga'), 'ROUGA_BANGKOK__PORT=invalid-file-value')
  const env = { ...process.env, ROUGA_CHIANG_MAI__PORT: 'invalid-env-value' }
  const { status, stdout, stderr } = run(['demo'], { cwd, env })
  assert.equal(status, 0, stderr)
  assert.match(stdout, /SKU COFFEE-01/)
  assert.match(stdout, /BANGKOK\s+12 units/)
  assert.match(stdout, /CHIANG_MAI\s+8 units/)
  assert.match(stdout, /Total\s+20 units/)
  assert.match(stdout, /rouga\('BANGKOK'\)\.sql\(/)
  assert.deepEqual(readdirSync(cwd), ['env.rouga'])
})

test('CLI shows how to run the demo and reports its package version', () => {
  for (const args of [[], ['--help']]) {
    const { status, stdout } = run(args)
    assert.equal(status, 0)
    assert.match(stdout, /npx rouga demo/)
  }
  const result = run(['--version'])
  assert.equal(result.status, 0)
  assert.equal(result.stdout.trim(), version)
})

test('unknown commands and extra arguments show usage and exit unsuccessfully', () => {
  for (const args of [['unknown'], ['demo', '--extra']]) {
    const { status, stdout, stderr } = run(args)
    assert.equal(status, 1)
    assert.equal(stdout, '')
    assert.match(stderr, /npx rouga demo/)
  }
})
