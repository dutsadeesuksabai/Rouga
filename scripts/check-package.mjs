import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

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

  // npm can select a translated README over the English package page.
  const root = join(cwd, 'node_modules', 'rouga')
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [], 'The published core must have no required dependencies')
  assert.deepEqual(readdirSync(root).filter(name => /^readme(?:\.|$)/i.test(name)), ['README.md'])
  const readme = readFileSync(join(root, 'README.md'), 'utf8')
  assert.match(readme, /Query multiple databases by name in one Node\.js app/)
  assert.match(readme, /^```(?:sh|bash|shell)?\r?\nnpx rouga@latest\r?\n```$/m,
    'The packaged README should show npx rouga@latest as a standalone command')
  assert.match(readme, /90,000 verified reads/)
  assert.match(readme, /db\.tenant\('company_001'\)/)
  assert.match(readme, /OpenTelemetry/)
  assert.ok(Object.values(pkg.peerDependenciesMeta).every(peer => peer.optional))
  assert.ok(Object.keys(pkg.peerDependencies).every(name => pkg.peerDependenciesMeta[name]?.optional))

  // The source build also contains private modules. Type-check against only the shipped files.
  const project = fileURLToPath(new URL('../', import.meta.url))
  const consumers = ['consumer.cts', 'consumer.mts']
  for (const file of consumers) copyFileSync(join(project, 'test', file), join(cwd, file))
  execFileSync(process.execPath, [
    join(project, 'node_modules/typescript/bin/tsc'), '--noEmit', '--strict', '--target', 'ES2022',
    '--module', 'NodeNext', '--typeRoots', join(project, 'node_modules/@types'), '--types', 'node', ...consumers,
  ], { cwd, stdio: 'inherit' })

  execFileSync(process.execPath, ['--input-type=module'], {
    cwd,
    stdio: ['pipe', 'inherit', 'inherit'],
    input: `
      import assert from 'node:assert/strict'
      import { createRequire } from 'node:module'
      import rouga, * as esm from 'rouga'
      const { createRouga } = esm
      const cjs = createRequire(import.meta.url)('rouga')
      assert.equal(cjs, rouga)
      for (const name of ['rouga', 'default', 'createRouga', 'loadConfig', 'parseConfig', 'RougaError']) {
        assert.equal(typeof esm[name], 'function')
        assert.equal(cjs[name], esm[name])
      }
      const db = createRouga({ maxConcurrency: 1, maxQueue: 0, connections: { sample: ':memory:' } })
      try {
        const [row] = await db('sample').sql('SELECT ? AS value', [42])
        assert.equal(row.value, 42)
        const value = await db('sample').withClient(client => client.prepare('SELECT 7 AS v').get().v)
        assert.equal(value, 7)
        const [result] = await db('sample').transaction(tx => tx.sql('SELECT ? AS n', [3]))
        assert.equal(result.n, 3)
        const first = db('sample').transaction(tx => tx.sql('SELECT 1'))
        await assert.rejects(db('sample').sql('SELECT 2'), { code: 'ERR_ROUGA_QUEUE_FULL' })
        await first
      } finally {
        await db.closeAll()
      }
      const spans = []
      const app = cjs.createRouga({
        connections: {
          SOURCE: ':memory:', REPLICA: ':memory:',
          STORE: { primary: 'SOURCE', readReplicas: ['REPLICA'] },
        },
        tenants: { company_001: 'STORE' },
        circuit: { failureThreshold: 2, resetTimeoutMs: 5000 },
        tracer: { startActiveSpan(name, options, start) { spans.push(name); start({ end() {} }) } },
      })
      try {
        assert.equal(app.tenant('company_001'), app('store'))
        assert.throws(() => app.tenant('STORE'), { code: 'ERR_ROUGA_TENANT' })
        assert.equal(app.stats().SOURCE.state, 'idle')
        const store = app.tenant('company_001')
        await store.write('PRAGMA user_version = 42')
        assert.equal((await store.sql('PRAGMA user_version'))[0].user_version, 42)
        assert.equal((await store.read('PRAGMA user_version'))[0].user_version, 0)
        assert.equal((await app.health()).STORE.status, 'up')
        assert.equal(app('SOURCE').stats().circuit, 'closed')
        assert.ok(spans.includes('rouga.write') && spans.includes('rouga.read'))
      } finally {
        await app.closeAll()
      }
    `,
  })

  // Exercise npm's installed executable without fetching an older release through npx.
  const cli = process.platform === 'win32' ? 'node_modules\\.bin\\rouga.cmd' : './node_modules/.bin/rouga'
  const files = readdirSync(cwd).sort()
  const options = { cwd, encoding: 'utf8', timeout: 10000 }
  const output = execSync(cli, options)
  assert.match(output, /Total\s+20 units/)
  assert.equal(execSync(`${cli} demo`, options), output)
  assert.match(execSync(`${cli} --help`, options), /npx rouga@latest/)
  assert.equal(execSync(`${cli} --version`, options).trim(), pkg.version)
  assert.deepEqual(readdirSync(cwd).sort(), files, 'The CLI should not create files in the caller’s directory')
  console.log('Packed Rouga passed type, ESM, CommonJS and CLI checks.')
} finally {
  assert.equal(realpathSync(cwd), cwd)
  rmSync(cwd, { recursive: true, force: true })
}
