import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import { Marked } from 'marked'
import hljs from 'highlight.js'
import { pages as master, head, emitMetadata, npm, version } from './metadata.mjs'
import { catalog, edition, languages, readCatalog } from './localize.mjs'
import { network } from './network.mjs'

const root = import.meta.dirname
const dist = join(root, 'dist')
if (existsSync(dist) && lstatSync(dist).isSymbolicLink()) throw new Error('Unexpected symlink for site output')
rmSync(dist, { recursive: true, force: true })
mkdirSync(dist)
const read = path => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n')
function write(file, data) {
  const dest = join(dist, file)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, data)
}
const copy = (from, to = from) => copyFileSync(join(root, from), join(dist, to))
// Keep the HTML and its animation code in sync across browser and CDN caches.
const assets = Object.fromEntries(['theme.js', 'app.js', 'style.css', 'navigation.css', 'themes.css'].map(file => {
  const revision = createHash('sha256').update(read(file)).digest('hex').slice(0, 12)
  return [file, `/${file}?v=${revision}`]
}))
const github = 'https://github.com/dutsadeesuksabai/Rouga'
const masterContent = Object.fromEntries(master.map(p => [p.slug, read(`content/${p.slug}.md`)]))
const esc = str => str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const slugify = str => str.toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-')
const icon = name => read(`node_modules/lucide-static/icons/${name}.svg`).replace(/<!--.*?-->/, '')
  .replace('<svg', '<svg aria-hidden="true"').replace(/\s+/g, ' ').trim()
const originals = catalog(master, masterContent)
const editions = Object.keys(languages).map(lang => {
  const strings = readCatalog(read(`i18n/${lang}.txt`), originals, lang)
  const book = edition(lang, strings, master, masterContent)
  const bySlug = Object.fromEntries(book.pages.map(page => [page.slug, page]))
  const related = [bySlug.pooling, bySlug.operations].map(page => `[${page.title}](${page.path})`)
  for (const slug of ['configuration', 'api']) {
    book.content[slug] = book.content[slug].replace(/\n\n(?=## )/, () =>
      `\n\n${[strings.related, ...related].join(' · ')}\n\n`)
  }
  return { ...book, bySlug }
})
for (const book of editions) renderEdition(book)
for (const [file, data] of Object.entries(emitMetadata(editions))) write(file, data)

function renderEdition(book) {
  const { lang, pages, prefix, content, bySlug } = book
  const t = Object.fromEntries(Object.entries(book.t).map(([key,value]) => [key, esc(value)]))
  let anchor
  const button = `<button class="copy" type="button" title="${t.copy}" aria-label="${t.copy}">${icon('copy')}${icon('check')}</button>`

  function block(text, lang) {
    let html = esc(text)
    if (lang === 'dotenv') {
      html = html.replace(/^([\w]+)(=)(.+)$/gm, '<span class="env">$1</span>$2<span class="value">$3</span>')
    } else if (lang && hljs.getLanguage(lang)) {
      html = hljs.highlight(text, { language: lang }).value
    }
    const shell = lang === 'sh' && !text.includes('\n')
    return `<div class="snippet${shell ? ' command' : ''}"><pre tabindex="0"><code>${html}</code></pre>${button}</div>`
  }
  const parser = new Marked({ renderer: {
    code({ text, lang }) { return block(text, lang) },
    heading({ text, depth, tokens }) {
      const id = anchor(text)
      return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}<a class="hash" href="#${id}" aria-label="${t.link} ${esc(text)}">#</a></h${depth}>`
    },
  } })
  function render(markdown) {
    return parser.parse(markdown).replaceAll('<table>', '<div class="table" tabindex="0"><table>')
      .replaceAll('</table>', '</table></div>')
  }

  function chapterNav(current) {
    const links = pages.map(page => {
      const group = pages.find(p => p.group === page.group) === page
      return `${group ? `<strong>${page.group}</strong>` : ''}
        <a href="${page.path}" ${page === current ? 'aria-current="page"' : ''}>${page.title}</a>`
    })
    return `<nav class="chapters" aria-label="${t.chapters}">${links.join('')}</nav>`
  }

  const tabs = [
    ['quickstart', t['quickstart.title']], ['multi-database', t.guides], ['drivers', t.drivers],
    ['api', lang === 'en' ? t['api.title'] : 'API'], ['benchmarks', t['benchmarks.title']],
  ]
  function tools(page) {
    const suffix = page ? page.path.slice(prefix.length) : '/'
    return `<div class="preferences">
      <details class="picker languages">
        <summary title="${t.language}" aria-label="${t.language}">${icon('languages')}<span>${lang.split('-')[0].toUpperCase()}</span>${icon('chevron-down')}</summary>
        <nav aria-label="${t.language}">
          ${editions.map(alt => `<a href="${alt.prefix}${suffix}" lang="${alt.lang}" hreflang="${alt.lang}"
            ${lang === alt.lang ? 'aria-current="page"' : ''}>${languages[alt.lang]}${icon('check')}</a>`).join('')}
        </nav>
      </details>
      <details class="picker themes">
        <summary title="${t.theme}" aria-label="${t.theme}">${icon('sun')}${icon('moon')}</summary>
        <div role="group" aria-label="${t.theme}">
          ${['system', 'light', 'dark'].map((mode, i) => `<button data-mode="${mode}">${icon(['monitor','sun','moon'][i])}${t[mode]}${icon('check')}</button>`).join('')}
        </div>
      </details>
    </div>`
  }
  function header(page) {
    let selected = page?.slug
    if (page?.group === bySlug.drivers.group) selected = 'drivers'
    else if (page && !tabs.some(([slug]) => slug === page.slug)) selected = 'multi-database'
    return `<header>
      <div class="bar wrap">
        <a class="brand" href="${prefix}/" aria-label="${t.home}"><img width="184" height="96" src="/rouga.svg" alt="Rouga"><span>${t.docs}</span></a>
        <a class="release" href="${npm}" title="Rouga v${esc(version)} · npm">
          ${t.latest} <strong>v${esc(version)}</strong>
        </a>
        <nav class="tabs" aria-label="${t.nav}">
          ${tabs.map(([slug, title]) => `<a href="${bySlug[slug].path}"${slug === selected ? ' class="selected"' : ''}>${title}</a>`).join('')}
        </nav>
        <button class="search" aria-label="${t.search}" aria-haspopup="dialog">${icon('search')}<span>${t.search}</span><kbd>/</kbd></button>
        ${tools(page)}
        <a class="repo" href="${github}">GitHub ${icon('arrow-up-right')}</a>
        <button class="menu" aria-label="${t.menu}" aria-haspopup="dialog">${icon('menu')}</button>
      </div>
    </header>`
  }
  const dialogs = page => `<dialog id="navigation" aria-label="${t.nav}">
    <form method="dialog"><button aria-label="${t.closeMenu}">${icon('x')}</button></form>
    ${chapterNav(page)}<a class="external" href="${github}">GitHub ${icon('arrow-up-right')}</a>
  </dialog>
  <dialog id="find" aria-label="${t.search}">
    <form method="dialog">${icon('search')}<input type="search" aria-label="${t.search}" placeholder="${t.search}" autocomplete="off" autofocus>
      <button aria-label="${t.closeSearch}">${icon('x')}</button>
    </form><div class="results"></div>
  </dialog><div class="notice" role="status"></div>`

  function pager(page) {
    const index = pages.indexOf(page)
    return `<nav class="pager" aria-label="${t.related}">
      ${index > 0 ? `<a href="${pages[index - 1].path}">${icon('arrow-left')} ${pages[index - 1].title}</a>` : ''}
      ${index + 1 < pages.length ? `<a class="next" href="${pages[index + 1].path}">${pages[index + 1].title} ${icon('arrow-right')}</a>` : ''}
    </nav>`
  }

  function quickstart(page) {
    const [intro, demo, install, config, query, next] = content.quickstart.trim().split(/\n(?=## )/)
    const parts = md => parser.lexer(md).filter(t => t.type !== 'space')
    const [command, output] = parts(demo).filter(t => t.type === 'code').map(t => block(t.text, t.lang))
    const cliNote = parts(demo).find(t => t.type === 'paragraph' && t.text.includes('@latest'))
    const [title, before, installCmd, after] = parts(install).map(t => t.raw)
    const split = (md, file) => {
      const tokens = parts(md)
      const code = tokens.find(t => t.type === 'code').raw
      const text = tokens.filter(t => t.type !== 'code').map(t => t.raw).join('\n\n')
      return `<section class="step"><div>${render(text)}</div>
        <div class="example"><div class="filename">${icon('file-code')}${file}</div>${render(code)}</div></section>`
    }
    return `<main id="content" class="home wrap">
      <section class="intro">
        <div class="hero"><h1>${page.title}<svg aria-hidden="true" viewBox="0 0 500 40" preserveAspectRatio="none">
          <path fill="#55daca" d="M5 17Q147-2 477 5L454 10 495 9 482 13 498 15 389 16 443 18Q213 17 0 38L20 30 1 31 11 24 0 22Z"/>
          <path d="M35 36Q297 10 457 19 278 15 35 36M143 34Q257 20 378 24Z" fill="#19182a"/>
        </svg></h1>${render(intro)}
          <div id="try-the-demo">${command}</div>
          <small>${t.intro}</small>
          <details><summary>${icon('chevron-right')}${t.details}</summary>
            ${render(cliNote.raw)}
            <p>${t.runtime}</p>
            <p>${t.stock}</p>
            ${output}<p>${t.warning}</p>
          </details>
        </div>${network(icon, read('../assets/Rouga-Angular.svg'), t)}
      </section>
      <section class="step install"><div>${render(title + '\n\n' + before)}
        <a class="browse" href="${prefix}/drivers/">${t.explore} ${icon('arrow-right')}</a></div>
        <div class="packages"><div class="managers" role="group" aria-label="${t.manager}">
        ${['npm', 'pnpm', 'yarn', 'bun'].map((name, i) => `<button type="button" aria-pressed="${!i}">${name}</button>`).join('')}</div>
        ${render(installCmd)}<small>${t.engines}</small></div>
      </section>
      ${split(config, 'env.rouga')}${split(query, 'check.mjs')}
      <section class="step end"><div>${render(next)}</div><div>${render(after)}${pager(page)}</div></section>
    </main>`
  }

  const search = []
  function article(page) {
    const sections = content[page.slug].split(/\n(?=## )/)
    const headings = sections.slice(1).map(section => section.split('\n')[0].slice(3))
    return `<main class="reading wrap" id="content">${chapterNav(page)}
      <article><h1>${page.title}</h1>${render(content[page.slug])}${pager(page)}</article>
      <aside><nav class="outline" aria-label="${t.onPage}"><strong>${t.onPage}</strong>
        ${headings.map(title => `<a href="#${anchor(title)}">${esc(title)}</a>`).join('')}
        <a class="source" href="${prefix}/${page.slug}.md">${icon('file-text')} Markdown</a>
      </nav></aside></main>`
  }
  function documentShell(page, body, meta) {
    const locales = page && !prefix ? ` data-locales="${Object.keys(languages).join(' ')}"` : ''
    return `<!doctype html>
  <html lang="${lang}"${locales}>
  <head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <script src="${assets['theme.js']}"></script>
  ${meta}
  <link rel="icon" type="image/svg+xml" href="/mark.svg">
  <link rel="preload" as="font" type="font/woff2" href="/anton.woff2" crossorigin>
  <link rel="preload" as="font" type="font/woff2" href="/public-sans.woff2" crossorigin>
  <link rel="stylesheet" href="${assets['style.css']}">
  <link rel="stylesheet" href="${assets['navigation.css']}">
  <link rel="stylesheet" href="${assets['themes.css']}">
  <script src="${assets['app.js']}" defer></script>
  </head>
  <body data-root="${prefix}/" data-messages="${esc(JSON.stringify({
      copied: book.t.copied, fallback: book.t.fallback, pause: book.t.pause, play: book.t.play,
      empty: book.t.empty, loading: book.t.loading, failure: book.t.failure,
    }))}"><a class="skip" href="#content">${t.skip}</a>
  ${header(page)}${body}
  <footer><div class="wrap"><span>Rouga · <a href="${github}/blob/main/LICENSE">${t.license}</a></span>
  <nav aria-label="${t.resources}"><a href="${npm}">npm</a><a href="${github}">GitHub</a><a href="/llms.txt">llms.txt</a>
  <a href="${bySlug.troubleshooting.path}">${t['troubleshooting.title']}</a></nav></div></footer>
  ${dialogs(page)}
  </body></html>`
  }
  for (const page of pages) {
    // Fragments are stable across languages so links to a section survive a language switch.
    const headings = source => [...source.matchAll(/^#{2,3} (.+)$/gm)].map(m => m[1].trim())
    const names = headings(masterContent[page.slug])
    const localized = headings(content[page.slug])
    const ids = new Map(localized.map((title, i) => [title, slugify(names[i])]))
    anchor = title => ids.get(title) ?? slugify(title)
    for (const [i, section] of content[page.slug].split(/\n(?=## )/).entries()) {
      const [heading, ...rest] = section.split('\n')
      const title = i ? heading.slice(3) : page.title
      search.push({ title, chapter: page.title, url: page.path + (i ? '#' + anchor(title) : ''),
        body: i ? rest.join(' ').replace(/\s+/g, ' ').trim() : page.description })
    }
    write(page.path + 'index.html', documentShell(page, page.slug === 'quickstart' ? quickstart(page) : article(page), head(page, book, editions)))
  }
  if (!prefix) write('404.html', documentShell(null, '<main class="missing wrap" id="content"><h1>Page not found</h1><a href="/">Return to Quickstart</a></main>',
    '<title>Page not found | Rouga</title><meta name="robots" content="noindex">'))
  write(`${prefix}/search.json`, JSON.stringify(search))
}

for (const font of ['public-sans', 'jetbrains-mono']) {
  const dir = `node_modules/@fontsource-variable/${font}`
  copy(`${dir}/files/${font}-latin-wght-normal.woff2`, `${font}.woff2`)
  copy(`${dir}/LICENSE`, `${font}-license.txt`)
}
copy('node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2', 'anton.woff2')
copy('node_modules/@fontsource/anton/LICENSE', 'anton-license.txt')
copy('node_modules/lucide-static/LICENSE', 'lucide-license.txt')
copy('../assets/Rouga-Angular.svg', 'rouga.svg')
copy('../assets/Rouga-R.svg', 'mark.svg')
for (const file of [...Object.keys(assets), 'paper.svg', 'social.png', '_headers']) copy(file)
