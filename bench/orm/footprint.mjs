// Measure the actual files npm installs in clean consumer projects.
import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../../', import.meta.url))
const versions = JSON.parse(readFileSync(new URL('./package.json', import.meta.url))).dependencies
const tmp = mkdtempSync(join(tmpdir(), 'rouga-footprint-'))
function npm(cwd, args) {
  const options = { cwd, encoding: 'utf8', env: { ...process.env, npm_config_pack_destination: tmp } }
  // Prefer the same Node executable as the benchmark when running under npm.
  if (process.env.npm_execpath?.endsWith('npm-cli.js')) {
    return execFileSync(process.execPath, [process.env.npm_execpath, ...args.split(' ')], options).trim()
  }
  return execSync('npm ' + args, options).trim()
}

function size(folder) {
  let total = 0
  for (const item of readdirSync(folder, { withFileTypes: true })) {
    if (item.name === '.bin' || item.name === '.package-lock.json' || item.isSymbolicLink()) continue
    const path = join(folder, item.name)
    total += item.isDirectory() ? size(path) : statSync(path).size
  }
  return total
}

try {
  // Run the build before measuring. Copy the archive outside the source tree.
  const [pack] = JSON.parse(npm(project, 'pack --ignore-scripts --json'))
  const results = []
  for (const name of ['pg', 'rouga', 'checkout', 'drizzle-orm', 'sequelize', 'typeorm']) {
    const folder = join(tmp, name)
    mkdirSync(folder)
    const pkg = name === 'checkout' ? 'rouga' : name
    const dependencies = { pg: versions.pg }
    if (name === 'checkout') {
      cpSync(join(tmp, pack.filename), join(folder, pack.filename))
      dependencies.rouga = 'file:./' + pack.filename
    } else {
      dependencies[pkg] = versions[pkg]
    }
    assert.ok(dependencies[pkg])
    // Seed transitive versions from the shared lock, then let npm prune the other contenders.
    cpSync(new URL('./package-lock.json', import.meta.url), join(folder, 'package-lock.json'))
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ private: true, dependencies }))
    npm(folder, 'install --prefer-offline --omit=dev --no-fund --no-audit --ignore-scripts')
    const lock = JSON.parse(readFileSync(join(folder, 'package-lock.json'))).packages
    const modules = join(folder, 'node_modules')
    const own = lock['node_modules/' + pkg]
    assert.equal(lock['node_modules/pg'].version, versions.pg)
    if (name === 'checkout') assert.equal(own.integrity, pack.integrity)
    else assert.equal(own.version, versions[pkg])
    const installedBytes = size(modules)
    const packageBytes = size(join(modules, pkg))
    const extraBytes = installedBytes - (results[0]?.installedBytes ?? installedBytes)
    results.push({
      name, version: own.version, packageBytes, installedBytes, extraBytes,
      packages: Object.keys(lock).length - 1,
      requiredDependencies: Object.keys(own.dependencies ?? {}).length,
    })
  }
  assert.equal(results[2].requiredDependencies, 0)
  assert.equal(results[2].extraBytes, results[2].packageBytes)
  const report = {
    node: process.version, platform: process.platform, arch: process.arch, npm: npm(tmp, '--version'),
    pg: versions.pg, checkoutTarballBytes: pack.size, results,
  }
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + '\n')
  console.table(results)
} finally {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
}
