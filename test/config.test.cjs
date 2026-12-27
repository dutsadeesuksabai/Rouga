const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { loadConfig, normalizeConfig, normalizeName, parseConfig } = require('../dist/config.js')

const configError = { code: 'ERR_ROUGA_CONFIG' }

test('connection names ignore case and outer spaces and reject ambiguous separators', () => {
  assert.equal(normalizeName(' DTBsql1 '), 'DTBSQL1')
  assert.equal(normalizeName('east_2_read'), 'EAST_2_READ')
  for (const name of [null, 12, '', '   ', 'a b', 'ß', '_db', 'db_', 'db__one', 'db.user', '__proto__']) {
    assert.throws(() => normalizeName(name), { code: 'ERR_ROUGA_NAME' })
  }
})

test('parses multiple aliases, a UTF-8 BOM, quoted credentials, JSON and a URL', () => {
  const previous = process.env.ROUGA_PRIVATE_2__PASSWORD
  const parsed = parseConfig(`\uFEFFROUGA_PRIVATE_2__DRIVER=MySQL
    ROUGA_PRIVATE_2__HOST=localhost # ignored
    ROUGA_Private_2__PORT=3306
    ROUGA_PRIVATE_2__USERNAME=web
    ROUGA_PRIVATE_2__PASSWORD=" words #= "
    ROUGA_PRIVATE_2__DATABASE=sales
    ROUGA_PRIVATE_2__OPTIONS='{"ssl":{"rejectUnauthorized":true},"max":4}'
    ROUGA_LOG__URL=postgres://user:p%23ss@db/logs
    UNSCOPED=ignored`)
  assert.deepEqual(parsed, {
    PRIVATE_2: {
      driver: 'mysql',
      host: 'localhost',
      port: 3306,
      username: 'web',
      password: ' words #= ',
      database: 'sales',
      options: { ssl: { rejectUnauthorized: true }, max: 4 },
    },
    LOG: { url: 'postgres://user:p%23ss@db/logs' },
  })
  assert.equal(process.env.ROUGA_PRIVATE_2__PASSWORD, previous)
})

test('applies overrides before validation, replacing only supplied fields', () => {
  const parsed = parseConfig(
    `ROUGA_MAIN__DRIVER=pg
    ROUGA_MAIN__PORT=placeholder
    ROUGA_MAIN__OPTIONS={"max":5}
    ROUGA_MAIN__PASSWORD=old`,
    Object.freeze({
      ROUGA_MAIN__DRIVER: undefined,
      rouga_main__port: '5432',
      ROUGA_MAIN__PASSWORD: '',
      ROUGA_MAIN__OPTIONS: '{"ssl":true}',
      ROUGA_NEW__URL: '  sqlite::memory:  ',
      DATABASE_URL: 'ignored',
    }),
  )
  assert.deepEqual(parsed, {
    MAIN: { driver: 'pg', port: 5432, password: '', options: { ssl: true } },
    NEW: { url: 'sqlite::memory:' },
  })
})

test('preserves native option instances in programmatic configs and never mutates inputs', () => {
  const options = Object.freeze({ ssl: { ca: Buffer.from('example') }, token: () => 'token' })
  const original = Object.freeze({ driver: '  PG ', options })
  const normalized = normalizeConfig(original)
  assert.equal(original.driver, '  PG ')
  assert.equal(normalized.driver, 'pg')
  assert.equal(normalized.options, options)
  assert.deepEqual(normalizeConfig('  mysql://example/db  '), { url: 'mysql://example/db' })
})

test('rejects malformed keys and invalid fields', () => {
  for (const source of ['ROUGA_DB=value', 'ROUGA_DB__UNKNOWN=x', 'ROUGA_DB__URL=', 'ROUGA_DB__DRIVER=']) {
    assert.throws(() => parseConfig(source), configError)
  }
  for (const config of [
    null,
    [],
    { username: 1 },
    { password: null },
    { user: 'legacy' },
    { options: [] },
    { options: 'invalid' },
    { driver: ' ' },
    { url: false },
    { port: '3306' },
  ]) {
    assert.throws(() => normalizeConfig(config), configError)
  }
  for (const port of ['', '0', '-1', '1.5', '3e3', '0xFF', '5432abc', '65536']) {
    assert.throws(() => parseConfig(`ROUGA_DB__PORT=${port}`), configError)
  }
})

test('rejects unsafe or malformed native options without leaking secrets', () => {
  for (const options of [
    'null',
    'true',
    '["secret"]',
    '{"token":secret}',
    '{"x":{"__proto__":{"polluted":true}}}',
    '{"x":[{"constructor":{"prototype":{"polluted":true}}}]}',
  ]) {
    assert.throws(
      () => parseConfig('', { ROUGA_DB__OPTIONS: options }),
      (error) => {
        assert.equal(error.code, 'ERR_ROUGA_CONFIG')
        assert.doesNotMatch(error.message, /secret|polluted/)
        return true
      },
    )
  }
  assert.equal({}.polluted, undefined)
})

test('loads env.rouga from the working directory or uses an environment-only deployment', (t) => {
  const previous = process.cwd()
  const dir = mkdtempSync(join(tmpdir(), 'rouga-config-'))
  t.after(() => {
    process.chdir(previous)
    rmSync(dir, { recursive: true, force: true })
  })
  process.chdir(dir)
  const env = { ROUGA_DB__HOST: 'remote' }
  assert.deepEqual(loadConfig(undefined, env), { DB: { host: 'remote' } })
  assert.throws(() => loadConfig('missing.rouga', env), configError)
  writeFileSync('env.rouga', 'ROUGA_DB__DRIVER=pg\nROUGA_DB__HOST=localhost')
  assert.deepEqual(loadConfig(undefined, env), { DB: { driver: 'pg', host: 'remote' } })
  writeFileSync('other.rouga', 'ROUGA_SECOND__URL=redis://localhost')
  assert.deepEqual(loadConfig('other.rouga', {}), { SECOND: { url: 'redis://localhost' } })
})
