import { shell, type WebContents } from 'electron'
import { requireHttpUrl } from '../ipc/validation'

function openInBrowser(url: string): void {
  try {
    void shell.openExternal(requireHttpUrl(url, 'link'))
  } catch {
    // Not a web link: stay blocked.
  }
}

/**
 * Keep app windows on the app's own page. Any page loaded in one gets the preload API,
 * so a link in a model's answer must never open there.
 */
export function guardNavigation(contents: WebContents): void {
  contents.on('will-navigate', (event, url) => {
    if (url === contents.getURL()) return // reload
    event.preventDefault()
    openInBrowser(url)
  })
  contents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url)
    return { action: 'deny' }
  })
}
