// Original network drawing. Every pulse follows the same curve as its printed trace.
const routes = [
  { name: 'ERP', driver: 'SQL Server', slug: 'sql-server', y: 71, x: 404,
    light: '#ffe5ee', mid: '#f8a8c5', shade: '#da729f', line: '#c14879',
    path: 'M178 188 C265 137 235 81 322 81 H405' },
  { name: 'CRM', driver: 'PostgreSQL', slug: 'postgresql', y: 208, x: 474,
    light: '#bbf7ee', mid: '#74dbd1', shade: '#32adaf', line: '#087e82',
    path: 'M180 218 H475' },
  { name: 'BILLING', driver: 'MySQL', slug: 'mysql', y: 345, x: 404,
    light: '#edeaff', mid: '#b5b5fa', shade: '#8887de', line: '#6764cb',
    path: 'M178 248 C265 299 235 355 322 355 H405' },
]

function database({ name, driver, slug, light, mid, shade, x, y, line }, i) {
  const tier = (dy, index) => `<g transform="translate(0 ${dy})">
    <path fill="${mid}" d="M-39 0v16a39 15 0 0 0 78 0V0Z"/>
    <path fill="${shade}" stroke="none" d="M13 5v24c15-2 25-7 25-13V0Z"/>
    <path stroke="${light}" stroke-width="4" d="M-28 8v17M-21 13v14"/>
    <path fill="none" d="M-39 0v16a39 15 0 0 0 78 0V0Z"/>
    <ellipse rx="39" ry="14" fill="${light}"/>
    <ellipse cy="1" rx="29" ry="9" fill="${mid}" stroke="none"/>
    <path d="M-23-3q21-9 44-1" fill="none" stroke="#fff" stroke-width="2.5"/>
    <circle cx="24" cy="17" r="2.3" fill="white" stroke-width="1.2">
      <animate attributeName="fill" dur="3.6s" begin="${0.42 * i + index * 0.09}s" repeatCount="indefinite"
        values="white;white;#273169;white;white" keyTimes="0;.34;.39;.49;1"/>
    </circle>
  </g>`
  return `<a class="db" href="/${slug}/" aria-label="${driver} guide, connection ${name}" transform="translate(${x} ${y})">
    <rect x="-51" y="-51" width="211" height="109" rx="10" fill="transparent" stroke="none"/>
    <ellipse cy="43" rx="50" ry="15" fill="${mid}" opacity=".24" stroke="none"/>
    <ellipse cy="42" rx="56" ry="18" fill="none" stroke="${shade}" stroke-dasharray="2 6" stroke-width="1.4"/>
    <g class="stack">${tier(8, 0)}${tier(-12, 1)}${tier(-32, 2)}</g>
    <g stroke="none">
      <text x="59" y="-4" class="alias" fill="${line}">${name}</text>
      <text x="58" y="20" class="dbname" fill="#292c62">${driver}</text>
      <path class="under" fill="none" stroke="${line}" d="M59 26h${[102,109,67][i]}"/>
    </g>
  </a>`
}

function trace({ path, mid, line }, i) {
  return `<path d="${path}" stroke="#fff" stroke-width="10"/>
  <path d="${path}" stroke="${line}" stroke-width="4.8"/>
  <path d="${path}" stroke="${mid}" stroke-width="2.1"/>
  ${[0, 1].map(n => [3, 2, 1, 0].map(trail => `<g>
    ${trail ? `<circle r="${4.8 - trail * .82}" fill="${line}" stroke="none" opacity="${1 - trail * .2}"/>` :
    `<circle r="10" fill="${mid}" opacity=".4" stroke="none"/>
     <circle r="5.4" fill="${n ? 'white' : mid}" stroke="${line}" stroke-width="2.4"/>`}
    <animateMotion path="${path}" dur="3.6s" begin="${(i * 0.42 - n * 1.56 - 3.6 + trail * .047).toFixed(3)}s" repeatCount="indefinite"
      keyTimes="0;.4;.5;.9;1" keyPoints="0;1;1;0;0" calcMode="spline"
      keySplines=".4 0 .6 1;0 0 1 1;.4 0 .6 1;0 0 1 1"/>
  </g>`).join('')).join('')}`
}

export function network(icon) {
  const slab = 'M-84-9 -14-51 Q0-59 14-51 L84-9 Q98 0 84 9 L14 51 Q0 59-14 51 L-84 9 Q-98 0-84-9Z'
  const chip = (offset, side, top) => `<g transform="translate(0 ${offset})">
    <path fill="${side}" d="M-91 0v11q0 6 7 10l70 42q14 8 28 0l70-42q7-4 7-10V0Z"/>
    <path fill="#fff" stroke="none" opacity=".18" d="M-89 0v11q0 5 7 9l69 41q6 4 13 4V40Z"/>
    <path fill="${top}" d="${slab}"/>
    <path fill="none" stroke="white" stroke-width="1.4" opacity=".6" d="M-84 5l70 42q14 8 28 0l70-42"/>
  </g>`
  return `<figure class="network">
  <svg class="map" viewBox="0 0 660 426" role="group" aria-label="Rouga routes three named connections. Open a database to read its guide." xmlns="http://www.w3.org/2000/svg">
    <defs>
      <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="1.05" fill="#adaed1"/></pattern>
      <radialGradient id="fade"><stop offset=".43" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient>
      <mask id="grid"><ellipse cx="305" cy="213" rx="395" ry="290" fill="url(#fade)"/></mask>
      <path id="star" d="M0-11Q1-1 10 0 1 1 0 11 -1 1-10 0-1-1 0-11Z"/>
    </defs>
    <rect width="660" height="426" fill="url(#dots)" opacity=".52" mask="url(#grid)"/>
    <g fill="none" stroke="#2e316c" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">
      <g stroke="#babbe3" stroke-width="1.4">
        <path d="M24 161l96 57-88 53m52-164 92 56m-88 165 79-48M302 33h75m-75 366h75"/>
        <path stroke-dasharray="4 7" d="M144 106V54m0 278v42m154-230h114m-114 146h114"/>
        <circle cx="24" cy="161" r="3"/><circle cx="32" cy="271" r="3"/><circle cx="144" cy="54" r="3"/>
        <circle cx="144" cy="374" r="3"/><circle cx="84" cy="107" r="3"/><circle cx="88" cy="328" r="3"/>
      </g>
      ${routes.map(trace).join('')}
      <g transform="translate(144 221)">
        <path transform="translate(0 33) scale(1.16)" fill="#e2e2fa" stroke="none" opacity=".7" d="${slab}"/>
        <path transform="translate(0 33) scale(1.34)" stroke-dasharray="2 6" stroke-width="1" stroke="#a4a6d5" d="${slab}"/>
        ${chip(17, '#343571', '#acaef1')}${chip(0, '#269ea8', '#8aede3')}
        <g class="floating">
          ${chip(-19, '#494c91', '#383d80')}
          <path transform="translate(0 -19) scale(.85)" d="${slab}" stroke="#777bc0" stroke-width="1.25"/>
          <g transform="translate(-2 -60) rotate(-10)">
            <image x="-53" y="-51" width="106" height="106" href="/mark.svg"/>
          </g>
        </g>
      </g>
      ${routes.map(database).join('')}
    </g>
    <g fill="#4d5096" class="sparks">
      <use href="#star" x="63" y="105"/><use href="#star" x="234" y="76" fill="#de739b"/>
      <use href="#star" x="274" y="335" fill="#4aa69e"/><use href="#star" x="509" y="314"/>
      <use href="#star" x="561" y="147" fill="#41a69d"/>
    </g>
  </svg>
  <button class="motion" type="button" aria-label="Pause animation" title="Pause animation">${icon('pause')}${icon('play')}</button>
  </figure>`
}
