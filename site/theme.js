// A blocking, same-origin script chooses the palette before the first paint.
(() => {
  const root = document.documentElement
  const system = matchMedia('(prefers-color-scheme: dark)')
  let preference = 'system'
  try {
    const stored = localStorage.getItem('rouga.theme')
    if (['system', 'light', 'dark'].includes(stored)) preference = stored
    if (location.pathname === '/' && !location.search && !location.hash) {
      const path = localStorage.getItem('rouga.home')
      if (/^\/[a-z]{2}(?:-[a-z]{2})?\/$/.test(path)) location.replace(path)
    }
  } catch { /* Private browsing may disable storage. */ }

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
