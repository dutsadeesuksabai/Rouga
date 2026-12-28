import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { runInNewContext } from 'node:vm'
import { languages } from './localize.mjs'
import pkg from '../package.json' with { type: 'json' }

const origin = 'https://rouga.app'
const root = import.meta.dirname
const dist = root + '/dist'
const read = path => readFileSync(dist + path, 'utf8')
const files = new Set(readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter(item => item.isFile())
  .map(item => '/' + relative(dist, join(item.parentPath, item.name)).split(sep).join('/')))
const paths = readdirSync(root + '/content')
  .filter(name => name.endsWith('.md'))
  .map(name => name === 'quickstart.md' ? '/' : '/' + name.slice(0, -3) + '/')
const locales = Object.keys(languages).map(lang => ({ lang, prefix: lang === 'en' ? '' : '/' + lang }))
const routes = locales.flatMap(({ prefix }) => paths.map(path => prefix + path))

const sitemap = read('/sitemap.xml')
const locations = [...sitemap.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(match => match[1])
assert.deepEqual(locations.sort(), routes.map(route => origin + route).sort(), 'Unexpected sitemap URLs')
const robots = read('/robots.txt')
assert.match(robots, /^User-agent:\s*\*\s*$/im)
assert.match(robots, /^Sitemap:\s*https:\/\/rouga\.app\/sitemap\.xml\s*$/im)
assert.doesNotMatch(robots, /^Disallow:\s*\/\s*$/im)
const index = read('/llms.txt')
const npm = 'https://www.npmjs.com/package/rouga'
assert.ok(index.includes(`Rouga v${pkg.version}](${npm})`), 'Missing npm release in llms.txt')
const full = read('/llms-full.txt')
assert.match(full, /^npx rouga@latest$/m, 'Full documentation lacks the standalone demo command')
assert.match(read('/index.html'), /<code>npx rouga@latest<\/code>/, 'Quickstart must copy the standalone command')

// The generated markup uses quoted attributes. Parse tags independently of attribute order.
function tags(html, name) {
  return [...html.matchAll(new RegExp('<' + name + '\\b[^>]*>', 'gi'))].map(([tag]) =>
    Object.fromEntries([...tag.matchAll(/\s([\w-]+)=(["'])(.*?)\2/g)].map(([, key, , value]) => [key, value])))
}

const titles = new Set()
const documents = new Map()
const snippets = html => [...html.matchAll(/<pre[^>]*><code>([\s\S]*?)<\/code><\/pre>/g)].map(m => m[1])
for (const route of [...routes, '/404.html']) {
  const file = route.endsWith('/') ? route + 'index.html' : route
  const html = read(file)
  const meta = tags(html, 'meta')
  const robotsTag = meta.find(tag => tag.name === 'robots')?.content ?? ''
  const elements = tags(html, '[a-z][a-z0-9-]*')
  const header = html.match(/<header>([\s\S]*?)<\/header>/)?.[1] ?? ''
  const releases = tags(header, 'a').filter(a => a.class === 'release')
  assert.deepEqual(releases.map(a => a.href), [npm], `Missing npm release link on ${route}`)
  assert.ok(header.includes(`<strong>v${pkg.version}</strong>`), `Stale package version on ${route}`)
  documents.set(file, { elements, ids: new Set(elements.map(tag => tag.id).filter(Boolean)) })
  const autoLocales = tags(html, 'html')[0]['data-locales']
  assert.equal(autoLocales, paths.includes(route) ? Object.keys(languages).join(' ') : undefined,
    `Only unprefixed articles should select a language on ${route}`)
  if (route === '/404.html') {
    assert.match(robotsTag, /noindex/i)
    continue
  }
  const title = html.match(/<title>([^<]+)<\/title>/i)?.[1].trim()
  assert.ok(title && !titles.has(title), `Missing or duplicate title on ${route}`)
  titles.add(title)
  assert.ok(meta.some(tag => tag.name === 'description' && tag.content?.trim()), `Missing description on ${route}`)
  assert.doesNotMatch(robotsTag, /noindex/i)
  const canonical = tags(html, 'link').filter(tag => tag.rel === 'canonical').map(tag => tag.href)
  assert.deepEqual(canonical, [origin + route], `Bad canonical on ${route}`)
  const blocks = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
  assert.ok(blocks.length, `Missing JSON-LD on ${route}`)
  const graph = blocks.flatMap(([, source]) => JSON.parse(source)['@graph'])
  assert.equal(graph.find(item => item['@type'] === 'SoftwareSourceCode')?.version, pkg.version,
    `Stale package metadata on ${route}`)
  const { lang, prefix } = locales.find(l => l.prefix && route.startsWith(l.prefix + '/')) ?? locales[0]
  const path = route.slice(prefix.length)
  const tabs = tags(html.match(/<nav class="tabs"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? '', 'a')
  assert.deepEqual(tabs.map(tab => tab.href),
    ['/', '/multi-database/', '/drivers/', '/api/', '/benchmarks/'].map(path => prefix + path),
    `Unexpected navigation on ${route}`)
  assert.equal(tabs.filter(tab => tab.class === 'selected').length, 1, `Missing current tab on ${route}`)
  assert.ok(elements.some(tag => tag.href === prefix + '/operations/'), `Missing routing guide on ${route}`)
  assert.equal(tags(html, 'html')[0].lang, lang)
  assert.deepEqual(snippets(html), snippets(read(path + 'index.html')), `Changed code on ${route}`)
  assert.doesNotMatch(html, /\{\d+\}/, `Unresolved translation placeholder on ${route}`)
  const languageLinks = tags(html, 'a').filter(tag => tag.hreflang)
  assert.deepEqual(languageLinks.map(tag => tag.href), locales.map(alt => alt.prefix + path),
    `The language menu must preserve the current page on ${route}`)
  const alternates = tags(html, 'link').filter(tag => tag.hreflang)
  assert.equal(alternates.find(tag => tag.hreflang === 'x-default')?.href, origin + path)
  for (const alt of locales) {
    assert.equal(alternates.find(tag => tag.hreflang === alt.lang)?.href, origin + alt.prefix + path)
  }
  const markdown = prefix + '/' + (path === '/' ? 'quickstart' : path.slice(1, -1)) + '.md'
  if (!prefix) assert.ok(index.includes(origin + markdown), `Missing ${markdown} in llms.txt`)
  assert.ok(read(prefix + '/llms-full.txt').includes(read(markdown).trim()), `Missing ${markdown} in llms-full.txt`)
}

// Run the deployed bootstrap against a first visit and a returning reader.
const bootstrap = read('/theme.js')
const article = '/api/?ref=test#import-rouga'
function visit(preferred, saved, language) {
  const dataset = { locales: tags(read('/api/index.html'), 'html')[0]['data-locales'] }
  const location = new URL(article, origin)
  let destination = article
  location.replace = path => { destination = path }
  const localStorage = {
    getItem: key => key === 'rouga.home' ? saved : null,
    setItem(key, value) { if (key === 'rouga.home') saved = value },
  }
  runInNewContext(bootstrap, {
    location, localStorage, navigator: { languages: preferred, language },
    document: { documentElement: { dataset }, querySelectorAll: () => [], addEventListener() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
  })
  return [destination, saved]
}
assert.deepEqual(visit(['fi-FI', 'th-TH', 'en']), ['/th' + article, '/th/'])
assert.deepEqual(visit(['fi-FI']), [article, '/'])
assert.deepEqual(visit(['en-GB', 'ja-JP']), [article, '/'])
assert.deepEqual(visit(['ja-JP'], '/'), [article, '/'])
assert.deepEqual(visit(['ja-JP'], '/es/'), ['/es' + article, '/es/'])
assert.deepEqual(visit(['zh-Hans'], '/stale/'), ['/zh-cn' + article, '/zh-cn/'])
assert.deepEqual(visit([], null, 'pt-PT'), ['/pt-br' + article, '/pt-br/'])

const englishSearch = JSON.parse(read('/search.json'))
assert.ok(englishSearch.some(entry => entry.url === '/operations/#choose-where-queries-run'))
for (const { prefix } of locales) {
  for (const slug of ['api', 'configuration']) {
    assert.ok(read(prefix + '/' + slug + '.md').includes(origin + prefix + '/operations/'),
      `Missing routing guide in ${prefix}/${slug}.md`)
  }
  const search = JSON.parse(read(prefix + '/search.json'))
  assert.deepEqual(search.map(entry => entry.url), englishSearch.map(entry => prefix + entry.url),
    `Search targets must match the original sections in ${prefix}/search.json`)
  for (const { url, title, chapter } of search) {
    const [path, section] = url.split('#')
    const doc = documents.get(path + 'index.html')
    assert.ok(title && chapter && doc && (!section || doc.ids.has(section)), `Invalid search result ${url}`)
  }
  assert.ok(index.includes(origin + prefix + '/llms-full.txt'), `Missing ${prefix}/llms-full.txt in llms.txt`)
}

for (const [file, { elements }] of documents) {
  for (const tag of elements) {
    const socialImage = tag.property === 'og:image' || tag.name === 'twitter:image'
    for (const ref of [tag.href, tag.src, socialImage && tag.content].filter(Boolean)) {
      const url = new URL(ref, origin + file)
      if (url.origin !== origin) continue
      const path = decodeURIComponent(url.pathname)
      const target = path.endsWith('/') ? path + 'index.html' : path
      assert.ok(files.has(target), `Missing file for ${ref} in ${file}`)
      if (url.hash && documents.has(target)) {
        const id = decodeURIComponent(url.hash.slice(1))
        assert.ok(documents.get(target).ids.has(id), `Missing fragment for ${ref} in ${file}`)
      }
    }
  }
}
console.log(`Verified ${routes.length} docs pages, metadata, crawl files and local links.`)
