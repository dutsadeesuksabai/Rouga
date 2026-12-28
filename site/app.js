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
  const light = navigator.hardwareConcurrency <= 2 || navigator.connection?.saveData
  const cycle = 5800
  const strokes = []

  // A single shared clock moves the stencils. The idle loop and input reuse
  // exactly the same shapes and animations, including on repeated taps.
  function track(node, start, duration, frames) {
    const keys = frames.map(([fraction, transform, opacity = 1, easing = 'linear']) => ({
      offset: (start + fraction * duration) / cycle, transform, opacity, easing,
    }))
    // Hold the initial and final frames through the quiet part of the cycle.
    const timeline = [{ ...keys[0], offset: 0 }, ...keys, { ...keys.at(-1), offset: 1 }]
    strokes.push(node.animate(timeline, { duration: cycle, iterations: Infinity }))
  }

  const snap = 'cubic-bezier(.13,.8,.27,1)'
  function paint(node, start, contact, kick) {
    track(node.querySelector('.wash'), start, contact - start + 460, [
      [0, 'translateX(-180px)', 0], [.10, 'translateX(-30px)'],
      [.76, 'translateX(830px)'], [1, 'translateX(890px)', 0],
    ])
    track(node.querySelector('.ribbon-body'), contact - 185, 620, [
      [0, 'translate(0,0)'], [.21, 'translate(0,0)', 1, snap],
      [.37, kick, 1, snap], [1, 'translate(0,0)'],
    ])
    track(node.querySelector('.flare'), contact - 40, 430, [
      [0, 'scale(.06)', 0, snap], [.28, 'scale(1)', 1],
      [.55, 'translateX(7px) scale(.85)', 1], [1, 'translateX(24px) scale(.1)', 0],
    ])
    if (light) return
    const [high, low] = node.querySelectorAll('.beads')
    track(high, contact, 610, [
      [0, 'translate(0,0) scale(.3)', 0, snap], [.28, 'translate(25px,-16px) scale(1)'],
      [.62, 'translate(41px,-17px) scale(.94)'], [1, 'translate(65px,-6px) scale(.22)', 0],
    ])
    track(low, contact + 50, 520, [
      [0, 'translate(0,0) scale(.1)', 0, snap], [.38, 'translate(26px,12px) scale(1)'],
      [1, 'translate(53px,38px) scale(.2)', 0],
    ])
  }
  const [upper, turn, lower] = all('.ribbon')
  paint(upper, 90, 860, 'translate(9px,-2px)')
  paint(turn, 725, 1260, 'translate(-2px,7px)')
  paint(lower, 1150, 2040, 'translate(-4px,-7px)')

  // The wordmark compresses before the three strokes land in quick succession.
  const stamp = svg.querySelector('.tag').animate([
    { scale: 1 }, { scale: .976, offset: .08, easing: snap },
    { scale: 1.035, offset: .26 }, { scale: 1, offset: .55 }, { scale: 1 },
  ], { duration: 1560 })
  stamp.cancel()
  stamp.onfinish = () => {
    for (const stroke of strokes) stroke.playbackRate = 1
  }
  function burst() {
    if (svg.animationsPaused() || stamp.playState === 'running') return
    for (const stroke of strokes) {
      stroke.playbackRate = 1.82
      stroke.currentTime = 0
    }
    stamp.currentTime = 0
    stamp.play()
  }
  svg.addEventListener('pointerenter', burst)
  svg.addEventListener('pointerdown', burst)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let paused = reduced.matches
  let onScreen = true
  function sync() {
    const stop = paused || document.hidden || !onScreen
    if (stop) {
      svg.pauseAnimations()
      for (const stroke of strokes) stroke.pause()
      if (stamp.playState === 'running') stamp.pause()
    } else {
      svg.unpauseAnimations()
      for (const stroke of strokes) stroke.play()
      if (stamp.playState === 'paused') stamp.play()
    }
    network.classList.toggle('paused', stop)
    replay.disabled = paused
    toggle.title = paused ? messages.play : messages.pause
    toggle.setAttribute('aria-label', toggle.title)
    toggle.classList.toggle('stopped', paused)
  }
  replay.addEventListener('click', () => {
    if (svg.animationsPaused()) return
    svg.setCurrentTime(0)
    stamp.cancel()
    burst()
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
