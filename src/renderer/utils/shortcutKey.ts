/** The key part of a shortcut id. With Option a Mac types a symbol (⌥Z gives Ω), so then the key's place names it. */
export function shortcutKey(event: { key: string; code: string; altKey: boolean }): string {
  const place = /^(?:Key|Digit)(\w)$/.exec(event.code)
  return event.altKey && place ? place[1].toLowerCase() : event.key.toLowerCase().replace(/\s+/g, '')
}
