const $ = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]
const notice = $('.notice')
const messages = JSON.parse(document.body.dataset.messages)
const pickers = all('.picker')
function dismissPickers(inside) {
  for (const picker of pickers) {
    if (picker.open && !picker.contains(inside)) picker.open = false
  }
}
document.addEventListener('click', event => dismissPickers(event.target))
document.addEventListener('focusin', event => dismissPickers(event.target))
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return
  const picker = pickers.find(p => p.open)
  if (!picker) return
  picker.open = false
  picker.querySelector('summary').focus()
})
for (const link of all('.languages a')) {
  link.search = location.search
  const keepSection = () => { link.hash = location.hash }
  keepSection()
  window.addEventListener('hashchange', keepSection)
  link.addEventListener('click', () => {
    const path = link.lang === 'en' ? '/' : '/' + link.lang + '/'
    try { localStorage.setItem('rouga.home', path) } catch {}
  })
}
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
      announce(messages.copied)
      setTimeout(() => button.classList.remove('copied'), 1600)
    } catch {
      const range = new Range()
      range.selectNodeContents(code)
      window.getSelection().removeAllRanges()
      window.getSelection().addRange(range)
      announce(messages.fallback)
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
  const burst = all('.flow .turbo')
  function boost() {
    if (svg.animationsPaused() || network.classList.contains('boost')) return
    for (const layer of burst) layer.beginElement()
    network.classList.add('boost')
  }
  burst[0]?.addEventListener('endEvent', () => network.classList.remove('boost'))
  svg.addEventListener('pointerenter', boost)
  svg.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch') boost()
  })
  let lastSpray = -Infinity
  let sprayIndex = 0
  function spray(event) {
    if (svg.animationsPaused() || event.timeStamp - lastSpray < 65) return
    if (event.pointerType === 'touch' && event.type !== 'pointerdown') return
    lastSpray = event.timeStamp
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse())
    const fleck = document.createElementNS(svg.namespaceURI, 'use')
    fleck.setAttribute('href', '#flecks')
    fleck.setAttribute('fill', inks[sprayIndex++ % inks.length])
    fleck.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${sprayIndex * 37}) scale(.4)`)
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
    toggle.title = paused ? messages.play : messages.pause
    toggle.setAttribute('aria-label', toggle.title)
    toggle.classList.toggle('stopped', paused)
  }
  replay.addEventListener('click', () => {
    if (svg.animationsPaused()) return
    svg.setCurrentTime(0)
    network.classList.remove('boost')
    boost()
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
  if (!results.children.length) results.textContent = messages.empty
  results.scrollTop = 0
}

async function startSearch() {
  if (nav.open) nav.close()
  if (!find.open) find.showModal()
  input.focus()
  input.select()
  if (entries) return
  results.textContent = messages.loading
  try {
    pending ??= fetch(document.body.dataset.root + 'search.json').then(response => response.json())
    entries = await pending
    display()
  } catch {
    pending = undefined
    results.textContent = messages.failure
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
