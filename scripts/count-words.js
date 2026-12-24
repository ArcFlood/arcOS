// Counts the words a person can see in each module panel. Runs in the demo page, not in Node:
//   1. npm run demo, and paste this file into the browser console.
//   2. Run openAllPanels(). It replaces the demo's layout and reloads the page.
//   3. Paste the file again, wait a few seconds for the first checks, and run countWords().
// The result to compare with is spec/word-baseline.json.

const PANELS = ['services', 'routing', 'runtime', 'tools', 'prompt_inspector', 'memory', 'history', 'cost', 'transparency', 'hestia', 'hooks', 'discord']

// The old layout format on purpose: newer versions of arcRelay convert it, so every version opens the same panels.
globalThis.openAllPanels = () => {
  if (globalThis.electron?.platform !== 'demo') throw new Error('Run this in the demo only: it replaces the saved layout.')
  const modules = PANELS.map((panelId, index) => ({
    id: `count-${panelId}`, panelId, column: (index % 4) + 1, row: Math.floor(index / 4) + 1, width: 1, height: 1,
  }))
  for (const key of Object.keys(localStorage)) if (key.startsWith('arcos-workspace-')) localStorage.removeItem(key)
  localStorage.setItem('arcos-workspace-v2', JSON.stringify({ activeLayoutId: null, layout: { rows: 3, columns: 4, modules }, savedLayouts: [] }))
  location.reload()
}

const isSeen = (element) => {
  if (!element.checkVisibility({ checkVisibilityCSS: true })) return false
  if (element.closest('.sr-only, [role="tooltip"], option:not(:checked), script, style')) return false
  return true
}

globalThis.countWords = async () => {
  const clear = [...document.querySelectorAll('[data-panel-id="transparency"] button')].find((button) => /clear|reset/i.test(button.textContent + button.ariaLabel))
  if (!clear) throw new Error('No Clear or Reset button in Transparency, so its feed cannot be emptied first.')
  clear.click()
  await new Promise((resolve) => setTimeout(resolve, 100))

  const counts = {}
  for (const panelId of PANELS) {
    const panel = document.querySelector(`[data-panel-id="${panelId}"]`)
    if (!panel) throw new Error(`${panelId} is not open. Run openAllPanels() first.`)
    const texts = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT)
    const seen = []
    while (texts.nextNode()) if (isSeen(texts.currentNode.parentElement)) seen.push(texts.currentNode.data)
    counts[panelId] = seen.join(' ').split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length
  }
  return { ...counts, total: Object.values(counts).reduce((sum, count) => sum + count, 0) }
}
