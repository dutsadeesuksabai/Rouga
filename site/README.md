# Rouga documentation

The English documentation is a static Cloudflare Pages site. Its build tools have their own private package and lockfile. They stay out of Rouga's runtime dependencies.

## Work locally

Use Node.js 24. From the repository root, run the following commands.

```sh
npm ci --prefix site --ignore-scripts
npm run build --prefix site
npm run preview --prefix site
```

Open [the local preview](http://127.0.0.1:4173/). Rebuild after editing. The build replaces only `site/dist` and checks the generated pages, links, section anchors, metadata and crawler files.

Edit articles in `site/content` and navigation, descriptions and canonical URLs in `site/metadata.mjs`. The home page uses the Quickstart headings and fenced examples in order. Keep the diagram’s connection names aligned with those examples. Check the demo with `npx rouga@latest demo`.

Before uploading, try the copy buttons, package managers, search (press `/`), narrow-screen menu, diagram links and animation pause control. Check the reduced motion setting in your browser.

## Publish

This project uses Direct Upload. Pushing a commit to GitHub runs checks. To update Cloudflare, sign in with a Pages account that has access to the `rouga` project, build from the commit you want to publish and upload the static output.

```sh
npm run build --prefix site
npx wrangler pages deploy site/dist --project-name rouga --branch main
```

Only upload `site/dist`. The Pages address is [rouga.pages.dev](https://rouga.pages.dev/). Canonical URLs, social metadata, the sitemap and absolute Markdown links use `https://rouga.app`. The site does not redirect visitors away from the Pages address. Domain and DNS management are independent of this build.

## Search and sharing

The HTML, `/search.json`, `/llms.txt`, `/llms-full.txt` and each article’s Markdown file come from the same English sources. Keep claims in sync with the package release and link benchmark results to the measured revision. The site makes no assumptions about whether search engines or AI services will index a given page.

The share card in `social.png` is a 1200 by 630 Chromium rendering of an original layout using the supplied Rouga wordmark, drawn database routes, Newsreader and JetBrains Mono. The runtime map is inline SVG. All typefaces and the Lucide icons ship with their licenses.
