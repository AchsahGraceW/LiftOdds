// Clean addresses (/lift/EL144, /trip/153,167/180-240) without a router library.
// Any host must answer unknown paths with index.html: see docs/RUNBOOK.md.

/** Links shared before the clean addresses looked like /#/lift/EL144. Returns the new form, or null. */
export const fromOldLink = (hash: string): string | null => (hash.startsWith('#/') ? hash.slice(1) : null)

/** Put the reader at the top of the page, so a screen reader announces it and Tab starts there. */
export function focusPage() {
  const el = document.querySelector<HTMLElement>('#main h1') ?? document.getElementById('main')
  if (!el) return
  el.tabIndex = -1
  el.focus({ preventScroll: true })
}

/** Change page. `replace` keeps the Back button leaving the page instead of undoing each tap. */
export function go(path: string, opts: { replace?: boolean } = {}) {
  if (opts.replace) history.replaceState(null, '', path)
  else {
    history.pushState(null, '', path)
    scrollTo(0, 0)
  }
  dispatchEvent(new PopStateEvent('popstate'))
  if (!opts.replace) requestAnimationFrame(focusPage)
}

/** Call `onChange` whenever the address changes, and keep plain clicks on our own links in the app. */
export function listen(onChange: () => void): () => void {
  const onClick = (e: MouseEvent) => {
    const a = (e.target as Element).closest?.('a')
    // New tab, download and other sites: leave those to the browser.
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    if (a.target || a.origin !== location.origin) return
    e.preventDefault()
    go(a.pathname)
  }
  const onHash = () => {
    const path = fromOldLink(location.hash)
    if (path) go(path, { replace: true })
  }
  addEventListener('popstate', onChange)
  addEventListener('hashchange', onHash)
  document.addEventListener('click', onClick)
  return () => {
    removeEventListener('popstate', onChange)
    removeEventListener('hashchange', onHash)
    document.removeEventListener('click', onClick)
  }
}
