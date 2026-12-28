// A screen print built from the original wordmark and three wet strokes.
// The dry paint stays on the page before JS loads and whenever motion is paused.
const ink = '#19182a'
const pink = '#ff79a5'
const mint = '#52d6c4'
const paper = '#fffdf3'

// Reuse the same fleck shapes at different scales so the print is deterministic.
function flecks() {
  let seed = 2401
  function random() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  return Array.from({ length: 63 }, () => {
    const r = random() ** 1.9 * 92
    const a = random() * 2 * Math.PI
    const size = (0.55 + random() ** 3 * 4.5) * (1 - r / 158)
    return `M${Math.round(r * Math.cos(a))} ${Math.round(r * Math.sin(a))}a${size.toFixed(1)} ${size.toFixed(1)} 0 1 0 .1 .1`
  }).join('')
}

const definitions = `<defs>
  <path id="flecks" d="${flecks()}"/>
  <pattern id="tone" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
    <circle cx="3" cy="3" r="1.65" fill="${ink}"/>
  </pattern>
  <pattern id="shine" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
    <circle cx="3" cy="3" r="1.35" fill="white"/>
  </pattern>
  <path id="flash" d="M0-29Q2-3 20 0 2 3 0 29 -2 3-20 0-2-3 0-29Z"/>
  <path id="cross" d="M-14-16 0-5 16-19 6-1 16 14 0 6-16 17-6 0Z"/>
  <path id="drip" d="M-11 0Q0 0-2 33L-3 51C-4 57-8 67-1 67S3 57 2 52L2 21Q1 3 11 0Z"/>
  <pattern id="screen" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(26)">
    <circle cx="4" cy="4" r="2.3" fill="${ink}"/>
  </pattern>
  <g id="flood">
    <path fill="currentColor" d="M-1140-340H-57L-115-236-40-249-72-165-4-206-19-114-51-60-9-90-54-13
      Q-17-46 19-47L-8-22 63-42-10-3 11-5-41 35-16 29-73 100-31 80-93 155-21 134-62 209 2 163-31 345H-1140Z"/>
    <path d="M-95-225 -133-148 -47-180 -204-92 -165-158 -284-93ZM-278-42 -118-102 -138-69 -75-82 -247-6 -231-41
      -365 8ZM-227 44 -52-14 -156 52 -118 50 -249 105 -198 60 -352 130Z" fill="url(#screen)" opacity=".43"/>
    <path d="M18-117 66-147-2-77ZM-109 43 -62 14-78 33 10 6 -94 65 -67 45 -148 78Z" fill="currentColor"/>
  </g>
  <path id="drop" d="M-17 0Q-5-2-1-4C9-8 12 3 5 5Q1 6-4 3Z"/>
  <g id="impact" fill="currentColor">
    <path d="M-18-10Q0-13 9-33L11-24 32-46Q16-25 16-17L38-27Q30-14 2-7Z
      M19-4Q34-12 73-12L46-6 64-4Q39-3 29 1Z
      M-8 6Q16 0 56 20L25 13 37 30Q17 13 6 15Z"/>
    <path d="M-4-24Q-1-40 9-46ZM45-23 56-32 62-31ZM1 19 17 31 14 36Z"/>
  </g>
</defs>`

function spray() {
  const stains = [[125,147,1,ink],[176,92,.66,pink],[398,110,.87,ink],[561,89,.76,mint],
    [693,156,1.1,ink],[703,264,.85,pink],[600,435,.9,ink],[355,463,.8,mint],
    [258,467,1,ink],[91,363,.77,ink],[81,280,.9,mint],[480,424,.72,pink],[381,63,.58,ink]]
  return `<g>
    <path fill="url(#tone)" d="M97 222 226 66 355 136 514 116 685 102 709 271 596 436 426 483 235 427 151 454Z"/>
    <path fill="${mint}" d="M167 160 92 91 231 146 160 51 332 131 293 94 357 112 447 79 405 128 597 62 549 136 748 129 633 238 740 259 649 317 722 390 541 388 505 468 477 426 424 480 433 398 269 467 308 389 192 461 219 376 75 402 159 286 44 234 159 227 65 142Z"/>
    <path fill="${pink}" d="M126 245 54 163 228 199 186 98 323 173 416 69 407 126 562 44 527 135 722 106 659 181 763 194 620 307 755 295 591 379 618 443 475 391 331 489 337 443 151 471 207 392 83 422 122 336 35 309Z"/>
    <path fill="${ink}" d="M92 190 222 209 178 140 272 165 246 93 379 167 484 64 457 145 680 93 654 148 732 139 670 222 762 209 657 281 721 332 595 372 615 419 473 391 386 486 405 431 253 478 271 440 131 453 174 383 52 385 137 296 80 261 129 258Z"/>
    <path fill="url(#shine)" opacity=".42" d="M126 235 297 177 458 156 471 113 689 149 630 342 370 448 177 378Z"/>
    ${stains.map(([x,y,s,c],i) => `<use href="#flecks" transform="translate(${x} ${y}) rotate(${i * 67}) scale(${s})" fill="${c}"/>`).join('')}
    ${[[141,403,1.04,pink],[151,401,.61,pink],[238,430,1.04,ink],[290,440,1.32,mint],
      [303,442,.81,mint],[438,434,.94,ink],[685,338,1,pink],[708,253,.8,ink],[93,349,.87,ink]]
      .map(([x,y,s,c],i) => `<g transform="translate(${x} ${y}) scale(${s})"><use href="#drip" fill="${c}">
        <animateTransform attributeName="transform" type="scale" values="1 .65;1 1;1 1.12;1 .65" keyTimes="0;.6;.68;1" dur="${4+i%3}s" begin="-${i / 3}s" repeatCount="indefinite"/>
      </use></g>`).join('')}
  </g>`
}

// All three gestures share one paint stencil and a fixed spray of ink.
function ribbon(id, contour, shadow, facets, sweep, tip) {
  const rose = id === 'turn'
  const paint = rose ? pink : mint
  const bright = rose ? '#ffab76' : '#97ffcf'
  const shade = rose ? '#bb316b' : '#126678'
  return `<g class="ribbon">
    <defs>
      <path id="${id}-paint" d="${contour}"/>
      <clipPath id="${id}-edge"><use href="#${id}-paint"/></clipPath>
    </defs>
    <g class="spray-tip" transform="${tip}" color="${paint}">
      <g class="flare" opacity="0"><use href="#impact"/></g>
      <g class="beads" opacity="0" fill="${paint}">
        <use href="#drop" transform="translate(20 -10) rotate(-21) scale(.7)"/>
        <circle cx="41" cy="-21" r="2.7"/>
        <circle cx="32" cy="-4" r="2" fill="${bright}"/>
      </g>
      <g class="beads" opacity="0" fill="${bright}">
        <use href="#drop" transform="translate(10 10) rotate(35) scale(.5)"/>
        <circle cx="24" cy="16" r="3" fill="${paint}"/>
      </g>
    </g>
    <g class="ribbon-body">
      <use href="#${id}-paint" fill="${paint}"/>
      <g clip-path="url(#${id}-edge)">
        <g transform="${sweep}" color="${bright}">
          <g class="wash" opacity="0"><use href="#flood"/></g>
        </g>
        <path d="${shadow}" fill="${shade}" opacity=".86"/>
        <path d="${shadow}" fill="url(#screen)" opacity=".32"/>
        <path d="${facets}" fill="${bright}" opacity=".89"/>
      </g>
      <use href="#${id}-paint" fill="none" stroke="${ink}" stroke-linejoin="round" stroke-width="6"/>
    </g>
  </g>`
}

function orbit() {
  return `<g>
    <path d="M64 337C-28 86 496 27 742 209C587 69 287 52 116 179 68 217 55 271 64 337Z" fill="${ink}"/>
    ${ribbon('crest',
      'M122 363C-17 232 208 74 577 66L552 38 703 73 648 103 662 87 568 144 592 109C319 92 18 213 122 363Z',
      'M80 288C105 163 342 87 555 88L538 98 609 85 590 59 672 76 586 126 612 99C305 104 125 189 80 332Z',
      'M243 142Q303 111 389 94L361 108 423 94 310 129 335 113ZM573 51 632 65 601 65Z',
      'translate(78 138) rotate(-6)', 'translate(696 74) rotate(-5)')}
    ${ribbon('turn',
      'M106 435C50 398 212 272 442 181S756 108 725 220L707 196 694 317 744 267 729 274 790 210 749 224C830 31 464 116 209 284 137 332 41 416 106 435Z',
      'M693 312 728 248 722 259 752 178Q741 120 703 117C786 154 740 208 742 239L775 221 717 294Z',
      'M663 110Q708 107 728 124L709 120 728 140Q702 116 663 110ZM712 220 721 234 707 279Z',
      'translate(619 89) rotate(64) scale(.39 1)', 'translate(697 309) rotate(92) scale(.93)')}
  </g>`
}

function crown() {
  return `<g transform="translate(207 89) rotate(-14)" stroke="${ink}" stroke-linejoin="round">
    <path d="M-48 32 -62-35 -19 1 3-57 20-1 65-37 41 33Z" fill="${pink}" stroke-width="6"/>
    <path d="M-52-14 -42 21Q0 14 41 22L51-16 14 13 2-34-13 11Z" fill="${paper}" stroke="none"/>
    <path d="M-47 23Q-1 17 42 23M-44 40Q-3 32 40 40" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M-50-34-84-72-74-48ZM17-44 38-75 23-62Z" fill="${ink}" stroke="none"/>
    <circle cx="-64" cy="-39" r="6"/><circle cx="3" cy="-59" r="6"/><circle cx="65" cy="-40" r="6"/>
  </g>`
}

function lettering(logo) {
  // Use the artist's silhouette a second time for the offset sticker edge.
  const outline = logo.match(/<path d="([^"]+)"/)[1]
  const tag = logo.slice(logo.indexOf('<g '), logo.lastIndexOf('</svg>'))
  return `<g class="tag"><g transform="rotate(-7 397 273)">
    <g transform="translate(90 103) scale(.335)" fill-rule="evenodd" stroke-linejoin="round" stroke-linecap="round">
      <path d="${outline}" transform="translate(-15 40)" fill="${ink}" stroke="${ink}" stroke-width="95"/>
      <path d="${outline}" fill="${paper}" stroke="${paper}" stroke-width="69"/>
      ${tag}
      <path fill="white" opacity=".78" d="M155 127 403 181 213 151 242 192ZM138 344 391 273 170 350 172 395ZM116 748 223 545 178 650ZM466 765 563 710 487 761Z"/>
    </g>
  </g></g>`
}

function underline() {
  return `<g>
    ${ribbon('swoop',
      'M680 293C700 437 116 550 87 329L52 369 49 236 118 285 95 276 159 324 122 318C154 459 601 405 680 293Z',
      'M45 370 77 310 101 322C129 434 309 441 413 423L394 434Q540 409 655 342Q585 475 192 459L86 445Z',
      'M61 258 65 304 76 280 95 289ZM133 364Q174 394 249 399L217 404 264 411Q184 410 133 364ZM441 395 552 366 494 391 509 379Z',
      'translate(686 356) rotate(178)', 'translate(52 244) rotate(-96) scale(.77)')}
    <path d="M77 377C229 552 651 429 674 343 632 423 238 542 77 377Z" fill="${ink}"/>
    <path d="M167 474Q274 502 469 445 323 499 167 474M483 404 576 382 532 403Z" fill="${pink}"/>
  </g>`
}

export function network(icon, logo, t) {
  return `<figure class="network">
  <svg class="map" viewBox="0 0 820 554" role="img" aria-label="${t.artwork}" xmlns="http://www.w3.org/2000/svg">
    ${definitions}
    ${spray()}
    ${orbit()}
    ${crown()}
    ${lettering(logo)}
    ${underline()}
    <g class="sparks" fill="${ink}">
      ${[[47,173,1], [536,465,.91], [756,321,.82], [175,343,.52,paper], [651,180,.58,paper],
          [754,95,.95], [119,483,.84], [355,44,1,pink]].map(([x,y,s,c],i) =>
          `<g transform="translate(${x} ${y}) scale(${s})"><use href="#${i < 5 ? 'flash' : 'cross'}" fill="${c ?? 'inherit'}"/></g>`).join('')}
    </g>
  </svg>
  <div class="motion-controls">
    <button type="button" class="replay" title="${t.replay}" aria-label="${t.replay}">${icon('rotate-ccw')}</button>
    <button type="button" class="motion" aria-label="${t.pause}" title="${t.pause}">${icon('pause')}${icon('play')}</button>
  </div></figure>`
}
