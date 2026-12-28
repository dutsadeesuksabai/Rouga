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

// Each pass lays down a set of tapered ink streaks. The splash rides the same
// curve as the bristles, so it stays on the arrow even around tight bends.
function paintFlow(path, delay, rose = false) {
  const accent = rose ? '#ff6590' : '#48ffdc'
  const base = rose ? '#b42861' : '#166a77'
  const layers = [
    [base, 14, 12, 1], [accent, 10, 20, -1], [paper, 5, 13, 0],
    [paper, 1.7, 24, -5], [accent, 2.5, 19, 7],
  ]
  const pass = boost => {
    const timing = boost
      ? 'class="turbo" begin="indefinite" dur=".82s" restart="always"'
      : `begin="-${delay}s" dur="3.35s" repeatCount="indefinite"`
    const motion = `keyTimes="0;.85;1" keyPoints="0;1;1" calcMode="spline" keySplines=".32 .05 .5 .94;0 0 1 1" ${timing}`
    const bristles = layers.map(([c,w,len,y], i) => `<path d="${path}" transform="translate(0 ${y})"
      stroke="${boost && i === 1 ? pink : c}" stroke-width="${boost ? w*1.35 : w}" stroke-dasharray="${len} 150" pathLength="100">
        <animate attributeName="stroke-dashoffset" values="${len};${len-100};-102" keyTimes="0;.85;1"
          calcMode="spline" keySplines=".32 .05 .5 .94;0 0 1 1" ${timing}/>
    </path>`).join('')
    return `<g opacity="0">
      <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.09;.84;1" ${timing}/>
      <g fill="none" stroke-linecap="round">${bristles}</g>
      <g>
        <animateMotion path="${path}" rotate="auto" ${motion}/>
        <g transform="scale(${boost ? 1.35 : 1})">
          <path fill="${base}" d="M-49-12-16-9-25-18 7-8 23-3 7 6-19 13-10 6-42 4Z"/>
          <path fill="${boost ? pink : accent}" d="M-46-9-9-5-15-12 19-3 1 4-12 8-7 3-35 2Z"/>
          <path fill="${paper}" d="M-49-3-5-3-9-8 16-3 2 0-19 3-12 0Z"/>
          <use href="#flash" fill="${paper}" transform="translate(3 -3) scale(.38 .55)"/>
          <path fill="${paper}" d="M-20 14-34 16-10 10ZM-7-16-52-20-25-20Z"/>
          <circle r="2.7" cx="-26" cy="-13" fill="${accent}"/>
          <circle r="2" cx="-44" cy="10" fill="${paper}"/>
          <circle r="3.4" cx="-13" cy="18" fill="${boost ? mint : pink}"/>
          <circle r="1.8" cx="-37" cy="21" fill="${ink}"/>
        </g>
      </g>
    </g>`
  }
  return `<g class="flow">${pass(false)}${pass(true)}</g>`
}

function orbit() {
  return `<g>
    <path d="M64 337C-28 86 496 27 742 209C587 69 287 52 116 179 68 217 55 271 64 337Z" fill="${ink}"/>
    <path d="M122 363C-17 232 208 81 577 72L563 43 706 79 574 144 595 107C319 92 18 213 122 363Z" stroke="${ink}" stroke-linejoin="round" stroke-width="6" fill="${mint}"/>
    <path d="M87 309C82 189 313 89 598 91L578 61 679 79 589 123 601 104C322 99 90 205 87 309" fill="#198b94"/>
    <path d="M105 230C157 153 367 82 562 78L457 91C354 98 181 151 105 230" fill="${paper}"/>
    ${paintFlow('M122 363C0 223 264 86 586 90L678 81',1.1)}
    <path d="M106 435C50 398 212 272 442 181S770 114 734 231L711 207 698 313 788 216 747 232C839 41 464 116 209 284 137 332 41 416 106 435Z" fill="${pink}" stroke="${ink}" stroke-width="5"/>
    <path d="M708 290 743 244 722 249 754 182Q749 164 733 154C762 201 726 240 725 241L716 230Z" fill="#cf3d78"/>
    ${paintFlow('M123 387C224 245 704 24 741 175Q750 206 721 254',2.13,true)}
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
      <clipPath id="ink-edge"><path d="${outline}" clip-rule="evenodd"/></clipPath>
      <g clip-path="url(#ink-edge)" fill="#fff" opacity=".29">
        <path d="M0-10H119L-274 960H-414ZM169-10H205L-213 960H-246Z">
          <animateTransform attributeName="transform" type="translate" values="-270 0; -270 0; 2250 0; 2250 0"
            keyTimes="0;.09;.32;1" dur="5.4s" repeatCount="indefinite"/>
        </path>
      </g>
      <path fill="white" opacity=".78" d="M155 127 403 181 213 151 242 192ZM138 344 391 273 170 350 172 395ZM116 748 223 545 178 650ZM466 765 563 710 487 761Z"/>
    </g>
  </g></g>`
}

function underline() {
  return `<g>
    <path d="M680 293C700 433 116 543 87 329L55 361 49 236 157 318 121 315C154 459 601 405 680 293Z" fill="${mint}" stroke="${ink}" stroke-width="6"/>
    <path d="M66 337 83 306 98 316C122 451 485 463 646 343 529 446 212 469 117 392 96 373 86 354 86 326Z" fill="#16868e"/>
    <path d="M60 256 68 300 74 281 118 304Z" fill="${paper}"/>
    ${paintFlow('M680 293C651 419 135 501 104 322L67 263',.94)}
    <path d="M77 377C229 552 651 429 674 343 632 423 238 542 77 377Z" fill="${ink}"/>
    <path d="M80 337Q138 480 473 410C307 461 107 443 80 337Z" fill="${paper}"/>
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
      <use href="#flash" x="47" y="173"/><use href="#flash" x="536" y="465"/>
      <use href="#flash" x="756" y="321"/><use href="#flash" x="476" y="94" fill="${paper}"/>
      <use href="#flash" x="175" y="343" fill="${paper}"/><use href="#flash" x="651" y="180" fill="${paper}"/>
      <use href="#cross" x="754" y="95"/><use href="#cross" x="119" y="483"/>
      <use href="#cross" x="355" y="44" fill="${pink}"/>
    </g>
    <g class="mist" aria-hidden="true" pointer-events="none"></g>
  </svg>
  <div class="motion-controls">
    <button type="button" class="replay" title="${t.replay}" aria-label="${t.replay}">${icon('rotate-ccw')}</button>
    <button type="button" class="motion" aria-label="${t.pause}" title="${t.pause}">${icon('pause')}${icon('play')}</button>
  </div></figure>`
}
