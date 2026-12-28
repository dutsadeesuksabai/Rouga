---
name: Rouga Docs
description: An illustrated English manual for Node.js developers connecting databases by name.
colors:
  indigo: "#393d7e"
  ink: "#292c62"
  text: "#444866"
  muted: "#636886"
  mint: "#8aebdb"
  teal: "#096b69"
  pink: "#f2aebb"
  line: "#dedff0"
  wash: "#f4f4fc"
  code: "#24274e"
  code-text: "#f5f5fe"
typography:
  display:
    fontFamily: "Newsreader, Georgia, serif"
    fontSize: "clamp(4rem, 6.4vw, 5.5rem)"
    fontWeight: 490
    lineHeight: 1.02
    letterSpacing: "-.037em"
  title:
    fontFamily: "Newsreader, Georgia, serif"
    fontSize: "clamp(3rem, 4.5vw, 4rem)"
    fontWeight: 480
    lineHeight: 1.12
    letterSpacing: "-.037em"
  section:
    fontFamily: "Newsreader, Georgia, serif"
    fontSize: "clamp(2.05rem, 3.15vw, 2.72rem)"
    fontWeight: 480
    lineHeight: 1.12
    letterSpacing: "-.037em"
  body:
    fontFamily: "Public Sans, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.66
  code:
    fontFamily: "JetBrains Mono, Consolas, monospace"
    fontSize: ".85rem"
    fontWeight: 400
    lineHeight: 1.75
  alias:
    fontFamily: "JetBrains Mono, Consolas, monospace"
    fontSize: "15px"
    fontWeight: 700
    letterSpacing: ".05em"
  driver:
    fontFamily: "Public Sans, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 640
    letterSpacing: "-.035em"
rounded:
  inline: "4px"
  chapter: "6px"
  search: "8px"
  snippet: "10px"
  dialog: "12px"
spacing:
  mast: "84px"
  chapter: "7px 14px"
  snippet: "22px 54px 22px 22px"
components:
  chapter-current:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.indigo}"
    rounded: "{rounded.chapter}"
    padding: "{spacing.chapter}"
  search:
    backgroundColor: "#51558f"
    textColor: "#f4f4ff"
    rounded: "{rounded.search}"
    padding: "9px 11px 9px 14px"
  search-hover:
    backgroundColor: "#5b609d"
  manager:
    textColor: "{colors.muted}"
    padding: "8px 1px 10px"
  manager-selected:
    textColor: "{colors.indigo}"
  snippet:
    backgroundColor: "{colors.code}"
    textColor: "{colors.code-text}"
    typography: "{typography.code}"
    rounded: "{rounded.snippet}"
    padding: "{spacing.snippet}"
  demo:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.code-text}"
    rounded: "{rounded.snippet}"
    padding: "17px 54px 17px 22px"
  install:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink}"
    rounded: "{rounded.snippet}"
    padding: "17px 54px 17px 22px"
  database-label:
    textColor: "{colors.ink}"
    typography: "{typography.driver}"
---

# Design System: Rouga Docs

## Overview

**Daylight developer manual**

The Rouga wordmark anchors an indigo masthead above a white reading surface. The Quickstart puts a working command beside a map that connects each example name to its database.

Each step pairs an explanation with the exact command or file a developer needs. Reference pages keep the article central and move navigation to the margins.

**Key characteristics**

- Serif headings and plain sans serif instructions
- Copyable commands and named files
- Three labeled paths to driver guides

## Colors

### Primary

Indigo marks navigation. Darker ink carries headings and the demo command. Teal identifies links on white, mint marks the prompt and copy feedback on dark backgrounds, and pink underlines the selected section.

### Neutral

Use slate for prose, muted slate for notes and pale lavender for rules, table headers and inline code. Reserve the darkest blue for multiline examples.

**The Route Rule.** Pair each colored path with both a connection name and a driver name so the map reads even when paused.

## Typography

Newsreader sets the Quickstart title, article titles and section headings. Article sections use a smaller range (1.78–2.22rem). Public Sans carries prose and controls. JetBrains Mono distinguishes commands, code and connection names. All three fonts load locally.

## Layout

Center the page at 88% width up to 1280px. Quickstart divides each row 46% to 54%, with 42–72px of vertical padding between rules. Articles place a flexible column of text (up to 73ch per paragraph) between a 202px chapter list and a 187px outline.

At 1240px the page widens to 92%. At 1080px the outline disappears and body text drops to 16px. At 940px a menu replaces the chapter list and header tabs. At 760px Quickstart stacks the command above the map and gives each step 36px of vertical padding.

## Elevation & Depth

Thin rules divide the flat page. A lavender background and heavier type mark the current chapter. Dialogs dim the page behind them. The map uses stacked shapes, highlights and dotted ellipses to show depth.

## Shapes

Round the outside corners of code blocks and keep the seam against the filename straight. The map’s circular pause button sits below the last route.

## Components

- **Navigation.** A sticky masthead keeps search within reach. Press `/` or `Ctrl/Cmd+K` to open search. Arrow keys move through results.
- **Commands.** The demo uses dark ink. The install command uses a light background and updates when the reader selects npm, pnpm, yarn or bun. Copy shows a check on success and selects the code if clipboard access fails.
- **Connection map.** ERP leads to SQL Server, CRM to PostgreSQL and BILLING to MySQL. Each link lifts its stack and underlines its label on hover or keyboard focus. Pulses follow the drawn paths. The map starts paused for reduced motion and pauses offscreen.

### Asset provenance

`site/network.mjs` draws the original inline SVG in the static HTML and uses the supplied `assets/Rouga-R.svg` at its center. The masthead uses the supplied `assets/Rouga-Angular.svg` unchanged.

`site/social.png` (1200 × 630) is the only raster image shipped. Playwright rendered this original composition locally in Chromium using Newsreader, JetBrains Mono, custom vector network paths and database illustrations, and the unchanged `assets/Rouga-Angular.svg`. No external imagery was used.

## Do's and Don'ts

### Do:

- **Do** keep a visible 3px focus outline on links and buttons.
- **Do** keep the demo command above the map on narrow screens.

### Don't:

- **Don't** include the shell prompt in copied commands.
- **Don't** rely on animation or color alone to identify a database.
