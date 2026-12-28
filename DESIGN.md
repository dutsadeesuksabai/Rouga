---
name: Rouga Docs
description: A graffiti-inspired English guide to named database connections in Node.js.
colors:
  paper: "#f9f8f2"
  ink: "#19182a"
  text: "#323241"
  muted: "#585967"
  mint: "#55daca"
  pink: "#ff79a5"
  teal: "#12645f"
  indigo: "#393d7e"
  line: "#d4d2ca"
  wash: "#eeede7"
  code: "#201f31"
  code-text: "#f5f5fe"
typography:
  display:
    fontFamily: "Anton, Impact, sans-serif"
    fontSize: "clamp(3.75rem, 6.65vw, 6rem)"
    fontWeight: 400
    lineHeight: 1.08
    letterSpacing: "-.018em"
  title:
    fontFamily: "Anton, Impact, sans-serif"
    fontSize: "clamp(2.8rem, 4.2vw, 3.72rem)"
    fontWeight: 400
    lineHeight: 1.15
  step:
    fontFamily: "Anton, Impact, sans-serif"
    fontSize: "clamp(1.9rem, 2.66vw, 2.37rem)"
    fontWeight: 400
    lineHeight: 1.15
  section:
    fontFamily: "Public Sans, system-ui, sans-serif"
    fontSize: "clamp(1.48rem, 2.05vw, 1.82rem)"
    fontWeight: 820
    lineHeight: 1.18
    letterSpacing: "-.035em"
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
rounded:
  chapter: "2px"
  inline: "4px"
  demo: "5px"
  snippet: "6px"
  dialog: "12px"
  circle: "50%"
spacing:
  mast: "84px"
  chapter: "7px 14px"
  snippet: "22px 54px 22px 22px"
  command: "17px 54px 17px 22px"
components:
  chapter-current:
    backgroundColor: "#b3f1e5"
    textColor: "{colors.ink}"
    rounded: "{rounded.chapter}"
    padding: "{spacing.chapter}"
  search:
    backgroundColor: "#fffef866"
    textColor: "{colors.text}"
    rounded: "6px"
    padding: "9px 11px 9px 14px"
  search-hover:
    backgroundColor: "#b3f1e5"
  manager:
    textColor: "{colors.muted}"
    padding: "8px 1px 10px"
  manager-selected:
    textColor: "{colors.ink}"
  snippet:
    backgroundColor: "{colors.code}"
    textColor: "{colors.code-text}"
    typography: "{typography.code}"
    rounded: "{rounded.snippet}"
    padding: "{spacing.snippet}"
  demo:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.code-text}"
    rounded: "{rounded.demo}"
    padding: "{spacing.command}"
  install:
    backgroundColor: "#fffefa"
    textColor: "{colors.ink}"
    rounded: "{rounded.snippet}"
    padding: "{spacing.command}"
  motion-control:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.circle}"
    size: "36px"
  motion-control-hover:
    backgroundColor: "{colors.mint}"
  step-heading:
    textColor: "{colors.ink}"
    typography: "{typography.step}"
---

# Design System: Rouga Docs

## Overview

**Screen-printed graffiti**

The Quickstart pairs a copyable demo command with the Rouga wordmark. Paint flows around the lettering in three sweeping strokes. A crown, halftone dots and drips complete the print.

Guides carry the same flecked paper and mint underline into a quieter layout. Readers can scan the headings and copy code without following the animation.

**Key characteristics**

- Slanted uppercase titles on warm paper
- Pink and mint marker strokes
- Upright instructions and copyable examples

## Colors

### Primary

Near-black ink defines titles, rules and the demo block. Teal identifies links in prose. Indigo appears in the wordmark and footer links.

**The Marker Rule.** Underline the active navigation tab in pink and the selected package manager in mint. Alternate pink and mint behind the step numbers.

### Neutral

Use charcoal for body text, muted gray for notes and a warm gray wash for inline code and table headers. Keep the paper grain faint.

## Typography

Use Anton for page titles and numbered steps. Skew the Quickstart title by −10° and rotate it −3°. Other titles and step headings use a −7° skew. Set article subheadings and instructions in Public Sans and code in JetBrains Mono. All three fonts load locally.

## Layout

Center the page at 88% width up to 1280px. Quickstart reserves 45% for instructions and 55% for artwork or examples. Separate steps with ink rules and 40–68px of vertical padding. On guides, a 202px chapter list and a 187px outline flank paragraphs up to 73ch wide.

At 1240px the page widens to 92%. At 1080px the outline disappears and body type drops to 16px. At 940px a menu replaces header tabs and chapters. At 760px stack the demo above the artwork and give each step 36px of vertical padding.

## Elevation & Depth

The wordmark has a pale sticker edge and an offset ink silhouette. Keep controls and examples flat. A mint stroke marks the lower edge of the demo command. The install command has a dark border. Search fills with mint on hover.

## Shapes

Keep uneven edges on painted marks and step numbers. Use modest rounding on code blocks and circular controls for the artwork.

## Components

- **Paint animation.** A brush fills each arrow in turn. Mint and apricot paint break into droplets as the tip kicks forward. Keep the halftone shadows visible throughout. Hover or tap to stamp the wordmark and accelerate one pass. Replay reveals the illustration diagonally. Reduced motion starts paused, and Pause disables Replay. The animation stops offscreen or in a hidden tab.
- **Reading preferences.** The header offers language and theme controls. The default theme follows the system. Dark mode uses dark indigo paper, cream type and the original mint and pink artwork.
- **Navigation.** The sticky header keeps search accessible. A mint brushstroke beside the wordmark highlights the latest version and links to npm. Press `/` or `Ctrl/Cmd+K` to search. A pale mint fill marks the current chapter.
- **Installation.** Link each driver name in the installation text. Selecting npm, pnpm, yarn or bun updates the command. Copy shows a check on success and selects the code if clipboard access fails.

### Asset provenance

`site/network.mjs` renders the original inline SVG illustration with the supplied `assets/Rouga-Angular.svg` wordmark. The favicon uses `assets/Rouga-R.svg`. `site/paper.svg` supplies the repeating grain.

`site/social.png` (1200 × 630) is the sole shipped raster image. The original composition was typeset and rendered in Chromium using Anton and JetBrains Mono, the SVG paint illustration, both supplied marks, flecked paper and a mint underline. No external imagery was used.

## Do's and Don'ts

### Do:

- **Do** keep the complete illustration visible when motion stops.
- **Do** keep a 3px focus outline on links and buttons.

### Don't:

- **Don't** place driver labels or links inside the artwork.
- **Don't** skew prose or include the shell prompt in copied commands.
