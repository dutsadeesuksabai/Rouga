import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Package resolution must start outside the checkout and its dev dependencies.
const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'rouga-package-')))
try {
  execSync('npm pack', {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, npm_config_pack_destination: cwd },
    stdio: 'inherit',
  })
  const [archive] = readdirSync(cwd)
  assert.match(archive, /^rouga-.*\.tgz$/)
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({
    private: true,
    dependencies: { rouga: `file:./${archive}` },
  }))
  execSync('npm install --offline --ignore-scripts --no-audit --no-fund', { cwd, stdio: 'inherit' })
  const installed = readdirSync(join(cwd, 'node_modules')).filter(name => !name.startsWith('.'))
  assert.deepEqual(installed, ['rouga'], 'The core should install without database drivers')

  execFileSync(process.execPath, ['--input-type=module'], {
    cwd,
    stdio: ['pipe', 'inherit', 'inherit'],
    input: `
      import assert from 'node:assert/strict'
      import { createRequire } from 'node:module'
      import rouga, { createRouga } from 'rouga'
      const cjs = createRequire(import.meta.url)('rouga')
      assert.equal(cjs, rouga)
      assert.equal(cjs.createRouga, createRouga)
      const db = createRouga({ connections: { sample: ':memory:' } })
      try {
        const [row] = await db('sample').sql('SELECT ? AS value', [42])
        assert.equal(row.value, 42)
      } finally {
        await db.closeAll()
      }
    `,
  })

  const demo = process.platform === 'win32' ? 'node_modules\\.bin\\rouga.cmd demo' : './node_modules/.bin/rouga demo'
  const output = execSync(demo, { cwd, encoding: 'utf8' })
  assert.match(output, /Total\s+20 units/)
  console.log('Packed Rouga passed ESM, CommonJS and CLI checks.')
} finally {
  assert.equal(realpathSync(cwd), cwd)
  rmSync(cwd, { recursive: true, force: true })
}
