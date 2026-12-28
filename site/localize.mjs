// Markdown remains the single source of truth for examples, links and heading IDs.
// Translate prose only. Numbered slots protect code, URLs and emphasis in every language.
export const labels = {
  latest: 'Latest',
  docs: 'Docs', home: 'Rouga Docs home', nav: 'Documentation', guides: 'Guides', search: 'Search docs',
  menu: 'Open menu', closeMenu: 'Close menu', closeSearch: 'Close search', chapters: 'Chapters',
  start: 'Getting started', drivers: 'Drivers', reference: 'Reference', related: 'Related pages',
  onPage: 'On this page', skip: 'Skip to content', resources: 'Resources', license: 'MIT License',
  copy: 'Copy code', copied: 'Copied to clipboard', fallback: 'Code selected. Use your device’s Copy command.',
  link: 'Link to', pause: 'Pause animation', play: 'Play animation', replay: 'Replay paint animation',
  artwork: 'Rouga graffiti lettering with a crown and flowing paint.',
  manager: 'Package manager', explore: 'Explore all 15 adapters',
  intro: 'Try two in-memory SQLite databases. No server required.',
  details: 'Demo output & requirements',
  runtime: 'Use Node.js 22.16 or newer on the 22.x line, or Node.js 24+. The demo ignores your app settings and discards its data on exit.',
  stock: 'The stock summary in the output should look like this.',
  warning: 'Some Node versions print an experimental SQLite warning.',
  engines: 'Node.js 22.16+ on the 22.x line, or 24+ · ESM and CommonJS',
  theme: 'Theme', system: 'System', light: 'Light', dark: 'Dark', language: 'Language',
  loading: 'Loading…', empty: 'No results. Try a driver name or method.',
  failure: 'Search could not load. Reopen it to try again.',
  about: 'Rouga documentation', tagline: 'Multiple databases in Node.js',
}

export function documentText(markdown, slug, visit) {
  let code = false
  let i = 0
  function phrase(input) {
    const slots = []
    const key = input.trim().replace(/`[^`]*`|\]\([^)]+\)|\*\*|\[/g, token => `{${slots.push(token)}}`)
    if (!/\p{L}/u.test(key) || /^(?:SQL Server|PostgreSQL|MySQL|SQLite|MariaDB|MongoDB|Redis|Snowflake|Oracle|DynamoDB|BigQuery|Supabase|ClickHouse|Turso|Neon|PlanetScale|TypeScript|SQL|ESM|npm|Rouga|Drizzle|Sequelize|TypeORM|Prisma)$/i.test(key)) return input
    const id = slug + '.' + (++i)
    const translated = visit(id, key)
    const used = translated.match(/\{\d+\}/g)?.sort() ?? []
    if (slots.map((_, n) => `{${n+1}}`).sort().join() !== used.join() || translated.includes('|')) {
      throw new Error(`Invalid translation slots in ${id}`)
    }
    return input.replace(input.trim(), () => translated.replace(/\{(\d+)\}/g, (_, n) => slots[n-1]))
  }
  return markdown.split('\n').map(line => {
    if (line.startsWith('```')) code = !code
    if (code || !line || line.startsWith('```')) return line
    if (line.startsWith('|')) return line.split('|').map(phrase).join('|')
    const prefix = line.match(/^(?:#{2,3} |- |\d+\. )/)?.[0] || ''
    return prefix + phrase(line.slice(prefix.length))
  }).join('\n')
}

export function catalog(pages, content) {
  const source = { ...labels }
  for (const page of pages) {
    const slug = page.slug
    source[slug + '.title'] = page.title
    source[slug + '.desc'] = page.description
    documentText(content[slug], slug, (id, text) => (source[id] = text))
  }
  return source
}

export const languages = {
  en: 'English', th: 'ไทย', 'zh-cn': '简体中文', ja: '日本語', es: 'Español',
  'pt-br': 'Português (Brasil)', fr: 'Français', de: 'Deutsch',
  ko: '한국어', ru: 'Русский',
}

export function readCatalog(text, source, lang) {
  const dictionary = Object.create(null)
  for (const line of text.trim().split(/\r?\n/)) {
    const split = line.indexOf(' ')
    const key = line.slice(0, split)
    const value = line.slice(split + 1).trim()
    if (split < 1 || !value || !Object.hasOwn(source, key) || Object.hasOwn(dictionary, key) || /[<>]/.test(value)) {
      throw new Error(`Invalid entry ${lang} / ${key}`)
    }
    dictionary[key] = value
  }
  for (const key of Object.keys(source)) {
    if (!dictionary[key]) throw new Error(`Missing entry ${lang} / ${key}`)
    if (lang === 'en' && dictionary[key] !== source[key]) throw new Error(`Update site/i18n for ${key}`)
  }
  return dictionary
}

export function edition(lang, t, master, source) {
  const prefix = lang === 'en' ? '' : '/' + lang
  const groups = { 'Getting started': t.start, Drivers: t.drivers, Reference: t.reference }
  const pages = master.map(page => ({
    ...page, group: groups[page.group], title: t[page.slug + '.title'],
    description: t[page.slug + '.desc'], path: prefix + page.path,
  }))
  const content = {}
  for (const { slug } of master) {
    content[slug] = documentText(source[slug], slug, key => t[key])
  }
  return { lang, prefix, t, pages, content }
}
