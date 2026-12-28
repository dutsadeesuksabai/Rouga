const $ = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]
const notice = $('.notice')
let noticeTimer

function announce(text) {
  clearTimeout(noticeTimer)
  notice.textContent = text
  noticeTimer = setTimeout(() => { notice.textContent = '' }, 2400)
}

for (const button of all('.copy')) {
  button.addEventListener('click', async () => {
    const code = button.parentElement.querySelector('code')
    try {
      await navigator.clipboard.writeText(code.textContent)
      button.classList.add('copied')
      announce('Copied to clipboard')
      setTimeout(() => button.classList.remove('copied'), 1600)
    } catch {
      const range = new Range()
      range.selectNodeContents(code)
      window.getSelection().removeAllRanges()
      window.getSelection().addRange(range)
      announce('Code selected. Use your device’s Copy command.')
    }
  })
}

const command = $('.packages code')
if (command) {
  const args = command.textContent.slice('npm install '.length)
  const buttons = all('.managers button')
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const other of buttons) other.setAttribute('aria-pressed', String(button === other))
      const manager = button.textContent
      command.textContent = (manager === 'npm' ? 'npm install ' : manager + ' add ') + args
    })
  }
}

const network = $('.network')
if (network) {
  const svg = $('.map')
  const toggle = $('.motion')
  const replay = $('.replay')
  const mist = $('.mist')
  const inks = ['#ff79a5', '#55daca', '#fffdf3']
  let lastSpray = -Infinity
  let sprayIndex = 0
  function spray(event) {
    if (svg.animationsPaused() || event.timeStamp - lastSpray < 40) return
    if (event.pointerType === 'touch' && event.type !== 'pointerdown') return
    lastSpray = event.timeStamp
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse())
    const fleck = document.createElementNS(svg.namespaceURI, 'use')
    fleck.setAttribute('href', '#flecks')
    fleck.setAttribute('fill', inks[sprayIndex++ % inks.length])
    fleck.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${sprayIndex * 37}) scale(.56)`)
    fleck.addEventListener('animationend', () => fleck.remove(), { once: true })
    if (mist.childElementCount >= 16) mist.firstChild.remove()
    mist.append(fleck)
  }
  svg.addEventListener('pointermove', spray)
  svg.addEventListener('pointerdown', spray)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let paused = reduced.matches
  let onScreen = true
  function sync() {
    const stop = paused || document.hidden || !onScreen
    if (stop) mist.replaceChildren()
    if (stop) svg.pauseAnimations()
    else svg.unpauseAnimations()
    network.classList.toggle('paused', stop)
    replay.disabled = paused
    toggle.title = paused ? 'Play animation' : 'Pause animation'
    toggle.setAttribute('aria-label', toggle.title)
    toggle.classList.toggle('stopped', paused)
  }
  replay.addEventListener('click', () => {
    if (svg.animationsPaused()) return
    svg.setCurrentTime(0)
    for (const animation of svg.getAnimations({ subtree: true })) animation.currentTime = 0
    network.classList.remove('replaying')
    void svg.getBoundingClientRect()
    network.classList.add('replaying')
  })
  toggle.addEventListener('click', () => { paused = !paused; sync() })
  reduced.addEventListener('change', () => { paused = reduced.matches; sync() })
  document.addEventListener('visibilitychange', sync)
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; sync() }).observe(network)
  sync()
}

const nav = $('#navigation')
const find = $('#find')
const input = $('#find input')
const results = $('.results')
let entries
let pending

function display() {
  if (!entries) return
  const words = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const matches = entries.map(entry => {
    const { title, chapter, body } = entry
    const score = words.length ? words.reduce((value, word) =>
      value + (title.toLowerCase().includes(word) ? 8 : chapter.toLowerCase().includes(word) ? 4
        : body.toLowerCase().includes(word) ? 1 : -Infinity), 0) : title === chapter ? 1 : 0
    return { entry, score }
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score)
  results.replaceChildren()
  for (const { entry } of matches.slice(0, 20)) {
    const row = document.createElement('a')
    row.href = entry.url
    row.textContent = entry.title
    const detail = document.createElement('small')
    detail.textContent = entry.title === entry.chapter ? entry.body : entry.chapter
    row.append(detail)
    row.addEventListener('click', () => find.close())
    results.append(row)
  }
  if (!results.children.length) results.textContent = 'No results. Try a driver name or method.'
  results.scrollTop = 0
}

async function startSearch() {
  if (nav.open) nav.close()
  if (!find.open) find.showModal()
  input.focus()
  input.select()
  if (entries) return
  results.textContent = 'Loading…'
  try {
    pending ??= fetch('/search.json').then(response => response.json())
    entries = await pending
    display()
  } catch {
    pending = undefined
    results.textContent = 'Search could not load. Reopen it to try again.'
  }
}
$('.search').addEventListener('click', startSearch)
$('.menu').addEventListener('click', () => nav.showModal())
input.addEventListener('input', display)
for (const dialog of [nav, find]) {
  dialog.addEventListener('click', event => {
    if (event.target === dialog || event.target.closest('a')) dialog.close()
  })
}
document.addEventListener('keydown', event => {
  if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') ||
    (event.key === '/' && !find.open && !event.ctrlKey && !event.altKey && !event.metaKey)) {
    event.preventDefault()
    startSearch()
  } else if (find.open) {
    const links = all('.results a')
    const i = links.indexOf(document.activeElement)
    if (event.key === 'Enter' && event.target === input) {
      event.preventDefault()
      links[0]?.click()
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      if (event.key === 'ArrowUp') (links[i - 1] ?? input).focus()
      else (links[i + 1] ?? input).focus()
    }
  }
})

const outline = all('.outline a[href^="#"]')
if (outline.length) {
  const headings = outline.map(link => document.getElementById(link.hash.slice(1)))
  function update() {
    let index = headings.findLastIndex(node => node.getBoundingClientRect().top <= 150)
    if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) index = headings.length - 1
    outline.forEach((link, i) => link.classList.toggle('current', i === index))
  }
  document.addEventListener('scroll', update, { passive: true })
  update()
}
