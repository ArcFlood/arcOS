import { BrowserWindow, type IpcMain } from 'electron'
import {
  DISCORD_ID,
  connectDiscord,
  disconnectDiscord,
  fetchChannelHistory,
  getDiscordStatus,
  sendMessage as discordSendMessage,
  setAutoRespond,
  setMonitoredChannels,
  setProjectMapping,
  subscribeDiscordWindow,
  unsubscribeDiscordWindow,
} from '../discord/discordGateway'
import { enforceExecutePermission, enforceWritePermission } from '../permissions/policy'
import { optionalInteger, requireBoolean, requireObject, requireString, requireStringArray, requireStringRecord } from './validation'

function requireDiscordId(value: unknown, name: string): string {
  const id = requireString(value, name, 20)
  if (!DISCORD_ID.test(id)) throw new Error(`${name} must be a Discord id`)
  return id
}

export function registerDiscordIpc(ipcMain: IpcMain): void {
  ipcMain.handle('discord:connect', async (_event, token: string) => {
    try {
      const botToken = requireString(token, 'Discord token', 10_000)
      const denied = enforceExecutePermission('connect to Discord', { content: `Bot token ending in ${botToken.slice(-4)}` })
      if (denied) return denied
      return await connectDiscord(botToken)
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('discord:disconnect', () => {
    disconnectDiscord()
    return { success: true }
  })

  ipcMain.handle('discord:status', () => {
    return { success: true, status: getDiscordStatus() }
  })

  ipcMain.handle('discord:channel-history', async (_event, channelId: string, limit?: number) => {
    try {
      const messages = await fetchChannelHistory(
        requireDiscordId(channelId, 'Discord channel id'),
        optionalInteger(limit, 'Discord history limit', 50, 1, 200),
      )
      return { success: true, messages }
    } catch (e) {
      return { success: false, messages: [], error: String(e) }
    }
  })

  ipcMain.handle('discord:send', async (_event, channelId: string, content: string) => {
    try {
      const channel = requireDiscordId(channelId, 'Discord channel id')
      const message = requireString(content, 'Discord message content', 2000)
      const denied = enforceExecutePermission('send a Discord message', { content: `Channel: ${channel}\n\n${message}` })
      if (denied) return denied
      return { success: await discordSendMessage(channel, message) }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  // One channel for the whole settings form, so ask mode shows one dialog for each save.
  ipcMain.handle('discord:save-config', (_event, config: unknown) => {
    try {
      const obj = requireObject(config, 'Discord settings')
      const mapping = requireStringRecord(obj.projectMapping, 'Discord project mapping', 200, 200)
      const monitored = requireStringArray(obj.monitoredChannels, 'Discord monitored channel ids', 200, 20)
        .map((id) => requireDiscordId(id, 'Discord monitored channel id'))
      for (const id of Object.keys(mapping)) requireDiscordId(id, 'Discord mapped channel id')
      const autoRespond = requireBoolean(obj.autoRespond, 'Discord auto-respond flag')
      const denied = enforceWritePermission('change the Discord settings', undefined, {
        content: JSON.stringify({ autoRespond, monitoredChannels: monitored, projectMapping: mapping }, null, 2),
      })
      if (denied) return denied
      setProjectMapping(mapping)
      setMonitoredChannels(monitored)
      setAutoRespond(autoRespond)
      return { success: true }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('discord:subscribe', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) subscribeDiscordWindow(win)
    return { success: true }
  })

  ipcMain.handle('discord:unsubscribe', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) unsubscribeDiscordWindow(win)
    return { success: true }
  })
}
