const origin = 'https://rouga.app'
const repository = 'https://github.com/dutsadeesuksabai/Rouga'

function page(group, slug, title, description) {
  return { slug, title, description, group, path: slug === 'quickstart' ? '/' : `/${slug}/` }
}

export const pages = [
  page('Getting started', 'quickstart', 'Quickstart',
    'Try Rouga with two in-memory SQLite databases, then connect SQL Server, PostgreSQL and MySQL by name in one Node.js app.'),
  page('Getting started', 'multi-database', 'Multiple databases',
    'Build a customer summary in Node.js with parallel reads from SQL Server, PostgreSQL and MySQL. Handle partial failures and keep each driver’s SQL syntax.'),
  page('Getting started', 'configuration', 'Configuration',
    'Name connections in env.rouga, supply URLs or individual fields and control how environment variables and programmatic settings take precedence.'),
  page('Getting started', 'pooling', 'Connection pools',
    'Reuse driver pools across Node.js requests, set a connection budget, run a transaction on one client and close connections on shutdown.'),
  page('Drivers', 'drivers', 'Supported drivers',
    'Find the npm package, adapter name, SQL parameters and native client support for each of Rouga’s 15 database adapters.'),
  page('Drivers', 'sql-server', 'SQL Server',
    'Connect Microsoft SQL Server to Node.js using Rouga and mssql. Configure encryption and bind named parameters with optional SQL types.'),
  page('Drivers', 'postgresql', 'PostgreSQL',
    'Configure a PostgreSQL pool in Rouga with pg. Run a parameterized query and borrow a dedicated client from the native pool.'),
  page('Drivers', 'mysql', 'MySQL',
    'Set a MySQL connection limit with Rouga and mysql2, bind positional parameters and read column metadata from the native promise pool.'),
  page('Reference', 'api', 'API reference',
    'Use the Rouga API in JavaScript and TypeScript. Create registries, query by name, access native clients and register custom adapters.'),
  page('Reference', 'benchmarks', 'Benchmarks',
    'Compare Rouga with direct driver calls across three SQL databases and with ORMs on PostgreSQL. Inspect the measurements and reproduce the tests.'),
  page('Reference', 'troubleshooting', 'Troubleshooting',
    'Diagnose Rouga errors in Node.js, test one connection, check configuration sources and find out why a query fails or a process stays open.'),
]

const project = {
  '@type': 'SoftwareSourceCode',
  '@id': `${origin}/#rouga`,
  name: 'Rouga',
  description: 'A Node.js library for querying multiple databases by name with reusable driver pools and native client access.',
  codeRepository: repository,
  programmingLanguage: 'TypeScript',
  runtimePlatform: 'Node.js',
  license: `${repository}/blob/main/LICENSE`,
  sameAs: 'https://www.npmjs.com/package/rouga',
}
const website = {
  '@type': 'WebSite',
  '@id': `${origin}/#website`,
  name: 'Rouga documentation',
  url: `${origin}/`,
  inLanguage: 'en',
  about: { '@id': project['@id'] },
}

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

export function head(page) {
  const url = origin + page.path
  const title = page.path === '/'
    ? 'Rouga Quickstart | Multiple databases in Node.js'
    : `${page.title} | Rouga documentation`
  const trail = page.path === '/' ? [page] : [pages[0], page]
  const breadcrumb = {
    '@type': 'BreadcrumbList',
    '@id': `${url}#breadcrumb`,
    itemListElement: trail.map(({ path, title }, index) => ({
      '@type': 'ListItem', position: index + 1, name: title, item: origin + path,
    })),
  }
  const article = {
    '@type': 'TechArticle',
    '@id': `${url}#article`,
    headline: page.title,
    description: page.description,
    inLanguage: 'en',
    url,
    image: `${origin}/social.png`,
    isPartOf: { '@id': website['@id'] },
    about: { '@id': project['@id'] },
    mainEntityOfPage: { '@type': 'WebPage', '@id': url, breadcrumb: { '@id': breadcrumb['@id'] } },
  }
  const data = { '@context': 'https://schema.org', '@graph': [website, project, breadcrumb, article] }
  return `<title>${escape(title)}</title>
<meta name="description" content="${escape(page.description)}">
<link rel="canonical" href="${escape(url)}">
<link rel="alternate" type="text/markdown" href="${origin}/${escape(page.slug)}.md">
<meta property="og:type" content="article">
<meta property="og:site_name" content="${website.name}">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(page.description)}">
<meta property="og:url" content="${escape(url)}">
<meta property="og:image" content="${origin}/social.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escape(title)}">
<meta name="twitter:description" content="${escape(page.description)}">
<meta name="twitter:image" content="${origin}/social.png">
<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`
}

function markdown(page, source) {
  const url = origin + page.path
  const body = source.trim().replace(/\]\(((?:\.\.?\/|\/|#)[^\s)]*)\)/g, (_, href) =>
    `](${new URL(href, url).href})`)
  return `# ${page.title}\n\n[Rouga documentation](${url})\n\n${body}\n`
}

export function emitMetadata(content) {
  const files = {}
  files['robots.txt'] = `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`
  files['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(({ path }) => `  <url><loc>${origin}${path}</loc></url>`).join('\n')}
</urlset>\n`

  const index = ['# Rouga', '', `> ${project.description}`, '',
    'Rouga keeps each driver’s parameter syntax. It does not translate SQL or coordinate transactions across databases.']
  let group
  for (const page of pages) {
    if (page.group !== group) {
      group = page.group
      index.push('', `## ${group}`, '')
    }
    index.push(`- [${page.title}](${origin}/${page.slug}.md): ${page.description}`)
    files[`${page.slug}.md`] = markdown(page, content[page.slug])
  }
  index.push('', '## Project', '',
    `- [Complete documentation](${origin}/llms-full.txt)`,
    `- [HTML documentation](${origin}/)`,
    `- [Source code](${repository})`,
    `- [npm package](${project.sameAs})`, '')
  files['llms.txt'] = index.join('\n')
  files['llms-full.txt'] = pages.map(({ slug }) => files[`${slug}.md`]).join('\n---\n\n')
  return files
}
