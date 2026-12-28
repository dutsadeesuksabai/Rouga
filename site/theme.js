// Choose the language and palette before the first paint.
(() => {
  const root = document.documentElement
  const system = matchMedia('(prefers-color-scheme: dark)')
  let preference = 'system'
  let home
  try {
    const stored = localStorage.getItem('rouga.theme')
    if (['system', 'light', 'dark'].includes(stored)) preference = stored
    home = localStorage.getItem('rouga.home')
  } catch { /* Private browsing may disable storage. */ }

  // Only unprefixed documentation pages advertise automatic language selection.
  if (root.dataset.locales) {
    const locales = root.dataset.locales.split(' ')
    const path = lang => lang === 'en' ? '/' : '/' + lang + '/'
    if (!locales.some(lang => path(lang) === home)) {
      const preferred = navigator.languages?.length ? navigator.languages : [navigator.language]
      home = '/'
      for (const tag of preferred) {
        if (!tag) continue
        const full = tag.toLowerCase()
        const base = full.split('-')[0]
        const match = locales.includes(full) ? full : locales.find(lang => lang.split('-')[0] === base)
        if (match) {
          home = path(match)
          break
        }
      }
      try { localStorage.setItem('rouga.home', home) } catch {
        // Allow a switch back to English even when the browser blocks storage.
        if (document.referrer.startsWith(location.origin + '/')) home = '/'
      }
    }
    if (home !== '/') {
      location.replace(home + location.pathname.slice(1) + location.search + location.hash)
      return
    }
  }

  function apply() {
    root.dataset.theme = preference === 'system' ? (system.matches ? 'dark' : 'light') : preference
    document.querySelectorAll('[data-mode]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.mode === preference))
    })
  }
  apply()
  system.addEventListener('change', apply)
  document.addEventListener('DOMContentLoaded', () => {
    apply()
    document.querySelectorAll('[data-mode]').forEach(button => {
      button.addEventListener('click', () => {
        preference = button.dataset.mode
        try { localStorage.setItem('rouga.theme', preference) } catch {}
        apply()
        const parent = button.closest('details')
        parent.open = false
        parent.querySelector('summary').focus()
      })
    })
  })
})()
