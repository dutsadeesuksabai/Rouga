# Rouga documentation

Rouga publishes static documentation on Cloudflare Pages. English lives at the root. Thai, Simplified Chinese, Japanese, Spanish, Brazilian Portuguese, French, German, Korean and Russian each have a separate directory. The build tools use a private package and lockfile and stay out of Rouga's runtime dependencies.

## Work locally

Use Node.js 24. From the repository root, run the following commands.

```sh
npm ci --prefix site --ignore-scripts
npm run build --prefix site
npm run preview --prefix site
```

Open [the local preview](http://127.0.0.1:4173/). Rebuild after editing. The build replaces only `site/dist` and checks the generated pages, links, section anchors, metadata and crawler files.

Edit articles in `site/content` and navigation, descriptions and canonical URLs in `site/metadata.mjs`. The home page uses the Quickstart headings and fenced examples in order. Keep the driver links aligned with those examples. Check the demo with `npx rouga@latest`.

Before uploading, try the copy buttons, package managers, search (press `/`), narrow-screen menu, driver links and animation controls. Check the hover effects and reduced motion setting. Try both themes and the system preference. Switch languages on a section link and check that it opens the same section.

## Quickstart animation

The three arrows around the wordmark show the order of the paint strokes. They are decorative and never indicate a database or network status. The static SVG contains the complete mark, including the halftone shadows. The moving layer uses the browser's Web Animations API.

Each 5.8-second cycle fills the upper, right and lower arrows. The tips kick forward at 860, 1260 and 2040 milliseconds. A splash lasts 430 milliseconds. Each tip has two reusable groups containing five droplets in total. Devices reporting at most two logical processors or a data-saving preference skip the droplets.

Hover or tap starts a 1.56-second accelerated pass. Further input waits until the pass finishes. Replay rewinds the same objects. Pause and offscreen visibility changes freeze the timelines. Reduced motion starts with the static mark and keeps the Play control available.

## Translate a page

The build extracts English text from Markdown, page metadata and the labels in `site/localize.mjs`. The file `site/i18n/en.txt` records the expected English text for each key. When a source phrase changes, update that entry and the corresponding translations. Adding or moving paragraphs can change the numbered keys within an article.

Use one key and one translated phrase per line. Each numbered placeholder such as `{1}` stands for a protected piece of Markdown, such as inline code or a link destination. Keep each placeholder exactly once and keep link labels between their opening and closing placeholders. The build checks for missing phrases, modified examples and broken search targets.

To add a language, register its code and native name in `languages` in `site/localize.mjs`. Copy `en.txt` to a file named for the language code, translate the phrases, then rebuild.

On the first visit to an unprefixed page, the site checks the browser’s preferred languages in order. Each tag is matched first by its full code, then by language family, so `pt-PT` opens the Brazilian Portuguese edition. English is the fallback. The site remembers this choice until the reader selects a language in the header. Links with a language prefix always open the requested edition. Changing languages preserves the article, query string and section.

## Publish

Build from the release commit after publishing to npm. The header, structured data and `llms.txt` use the root `package.json` version at build time. Confirm that `npm view rouga dist-tags.latest` matches it before deploying. Visitors do not need to contact the npm registry.

This project uses Direct Upload. Pushing a commit to GitHub runs checks. To update Cloudflare, sign in with a Pages account that has access to the `rouga` project, build from the commit you want to publish and upload the static output.

```sh
npm run build --prefix site
npx wrangler pages deploy site/dist --project-name rouga --branch main
```

Only upload `site/dist`. The Pages address is [rouga.pages.dev](https://rouga.pages.dev/). Canonical URLs, social metadata, the sitemap and absolute Markdown links use `https://rouga.app`. The site does not redirect visitors away from the Pages address. Domain and DNS management are independent of this build.

## Search and sharing

Every language has its own HTML, `search.json`, `llms-full.txt` and Markdown files. The shared `/llms.txt` links to each edition, and the sitemap includes every translated article. Keep claims in sync with the package release and link benchmark results to the measured revision. The site makes no assumptions about whether search engines or AI services will index a given page.

The share card in `social.png` is a 1200 by 630 Chromium rendering of the graffiti illustration with Anton and JetBrains Mono. The live art in `network.mjs` combines original vector paint strokes with the supplied Rouga wordmark. The R icon is the favicon. All typefaces and the Lucide icons ship with their licenses.
