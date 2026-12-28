import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Marked } from 'marked'
import hljs from 'highlight.js'
import { pages, head, emitMetadata } from './metadata.mjs'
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
const github = 'https://github.com/dutsadeesuksabai/Rouga'
const npm = 'https://www.npmjs.com/package/rouga'
const content = Object.fromEntries(pages.map(p => [p.slug, read(`content/${p.slug}.md`)]))
const esc = str => str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const anchor = str => str.toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-')
const icon = name => read(`node_modules/lucide-static/icons/${name}.svg`).replace(/<!--.*?-->/, '')
  .replace('<svg', '<svg aria-hidden="true"').replace(/\s+/g, ' ').trim()
const button = `<button class="copy" type="button" title="Copy code" aria-label="Copy code">${icon('copy')}${icon('check')}</button>`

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
    return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}<a class="hash" href="#${id}" aria-label="Link to ${esc(text)}">#</a></h${depth}>`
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
  return `<nav class="chapters" aria-label="Chapters">${links.join('')}</nav>`
}

const tabs = [[0, 'Quickstart'], [1, 'Guides'], [4, 'Drivers'], [8, 'API reference'], [9, 'Benchmarks']]
function header(page) {
  const index = pages.indexOf(page)
  const selected = [0, 1, 1, 1, 4, 4, 4, 4, 8, 9, 1][index]
  return `<header>
    <div class="bar wrap">
      <a class="brand" href="/" aria-label="Rouga Docs home"><img width="184" height="96" src="/rouga.svg" alt="Rouga"><span>Docs</span></a>
      <nav class="tabs" aria-label="Documentation">
        ${tabs.map(([n, title]) => `<a href="${pages[n].path}"${n === selected ? ' class="selected"' : ''}>${title}</a>`).join('')}
      </nav>
      <button class="search" aria-label="Search docs" aria-haspopup="dialog">${icon('search')}<span>Search docs</span><kbd>/</kbd></button>
      <a class="repo" href="${github}">GitHub ${icon('arrow-up-right')}</a>
      <button class="menu" aria-label="Open menu" aria-haspopup="dialog">${icon('menu')}</button>
    </div>
  </header>`
}
const dialogs = page => `<dialog id="navigation" aria-label="Navigation">
  <form method="dialog"><button aria-label="Close menu">${icon('x')}</button></form>
  ${chapterNav(page)}<a class="external" href="${github}">GitHub ${icon('arrow-up-right')}</a>
</dialog>
<dialog id="find" aria-label="Search Rouga documentation">
  <form method="dialog">${icon('search')}<input type="search" aria-label="Search docs" placeholder="Search docs" autocomplete="off" autofocus>
    <button aria-label="Close search">${icon('x')}</button>
  </form><div class="results"></div>
</dialog><div class="notice" role="status"></div>`

function pager(page) {
  const index = pages.indexOf(page)
  return `<nav class="pager" aria-label="Related pages">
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
      <div class="hero"><h1>Quickstart<svg aria-hidden="true" viewBox="0 0 500 40" preserveAspectRatio="none">
        <path fill="#55daca" d="M5 17Q147-2 477 5L454 10 495 9 482 13 498 15 389 16 443 18Q213 17 0 38L20 30 1 31 11 24 0 22Z"/>
        <path d="M35 36Q297 10 457 19 278 15 35 36M143 34Q257 20 378 24Z" fill="#19182a"/>
      </svg></h1>${render(intro)}
        <div id="try-the-demo">${command}</div>
        <small>Try two in-memory SQLite databases. No server required.</small>
        <details><summary>${icon('chevron-right')}Demo output &amp; requirements</summary>
          ${render(cliNote.raw)}
          <p>Use Node.js 22.16 or newer on the 22.x line, or Node.js 24+. The demo ignores your app settings and discards its data on exit.</p>
          <p>The stock summary in the output should look like this.</p>
          ${output}<p>Some Node versions print an experimental SQLite warning.</p>
        </details>
      </div>${network(icon, read('../assets/Rouga-Angular.svg'))}
    </section>
    <section class="step install"><div>${render(title + '\n\n' + before)}
      <a class="browse" href="/drivers/">Explore all 15 adapters ${icon('arrow-right')}</a></div>
      <div class="packages"><div class="managers" role="group" aria-label="Package manager">
      ${['npm', 'pnpm', 'yarn', 'bun'].map((name, i) => `<button type="button" aria-pressed="${!i}">${name}</button>`).join('')}</div>
      ${render(installCmd)}<small>Node.js 22.16+ on the 22.x line, or 24+ · ESM and CommonJS</small></div>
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
    <aside><nav class="outline" aria-label="On this page"><strong>On this page</strong>
      ${headings.map(title => `<a href="#${anchor(title)}">${esc(title)}</a>`).join('')}
      <a class="source" href="/${page.slug}.md">${icon('file-text')} Markdown</a>
    </nav></aside></main>`
}
function documentShell(page, body, meta) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#f9f8f2">
${meta}
<link rel="icon" type="image/svg+xml" href="/mark.svg">
<link rel="preload" as="font" type="font/woff2" href="/anton.woff2" crossorigin>
<link rel="preload" as="font" type="font/woff2" href="/public-sans.woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
<script src="/app.js" defer></script>
</head>
<body><a class="skip" href="#content">Skip to content</a>
${header(page)}${body}
<footer><div class="wrap"><span>Rouga · <a href="${github}/blob/main/LICENSE">MIT License</a></span>
<nav aria-label="Resources"><a href="${npm}">npm</a><a href="${github}">GitHub</a><a href="/llms.txt">llms.txt</a>
<a href="/troubleshooting/">Troubleshooting</a></nav></div></footer>
${dialogs(page)}
</body></html>`
}
for (const page of pages) {
  for (const [i, section] of content[page.slug].split(/\n(?=## )/).entries()) {
    const [heading, ...rest] = section.split('\n')
    const title = i ? heading.slice(3) : page.title
    search.push({ title, chapter: page.title, url: page.path + (i ? '#' + anchor(title) : ''),
      body: i ? rest.join(' ').replace(/\s+/g, ' ').trim() : page.description })
  }
  write(page.path + 'index.html', documentShell(page, page.path === '/' ? quickstart(page) : article(page), head(page)))
}
write('404.html', documentShell(null, '<main class="missing wrap" id="content"><h1>Page not found</h1><a href="/">Return to Quickstart</a></main>',
  '<title>Page not found | Rouga</title><meta name="robots" content="noindex">'))
write('search.json', JSON.stringify(search))
for (const [file, data] of Object.entries(emitMetadata(content))) write(file, data)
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
for (const file of ['app.js', 'style.css', 'paper.svg', 'social.png', '_headers']) copy(file)
