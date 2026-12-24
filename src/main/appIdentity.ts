import { app } from 'electron'
import path from 'path'

const APP_NAME = 'arcRelay'
/** The app's name before 2026-12-24. Its data folder and its keychain entry, which decrypts the saved Claude API key, still use it. */
const STORED_NAME = 'arcos'

/** Call before the app is ready: Electron names the keychain entry from the app name at that point, and only then. */
export function keepStoredIdentity(): void {
  app.setName(STORED_NAME)
  app.setPath('userData', path.join(app.getPath('appData'), STORED_NAME))
}

/** Call once the app is ready, before the menus are built, so they show the current name. */
export function showCurrentName(): void {
  app.setName(APP_NAME)
}
