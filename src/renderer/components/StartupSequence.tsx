import { useEffect, useRef, useState } from 'react'
import Tooltip from './visual/Tooltip'

const ARCRELAY_ICON_URL = new URL('../../../build/icon.png', import.meta.url).href
const STARTUP_AUDIO_URL = new URL('../assets/arcrelay_default_greeting.mp3', import.meta.url).href
const STARTUP_MAX_VISIBLE_MS = 4_000

export default function StartupSequence() {
  const [visible, setVisible] = useState(true)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const dismiss = () => {
    audioRef.current?.pause()
    setVisible(false)
  }

  useEffect(() => {
    let cancelled = false
    const hardTimeout = window.setTimeout(() => {
      window.electron.logAppend?.('warn', 'Startup audio timed out', `Dismissed startup overlay after ${STARTUP_MAX_VISIBLE_MS}ms`)?.catch?.(() => {})
      dismiss()
    }, STARTUP_MAX_VISIBLE_MS)

    const audio = audioRef.current
    if (!audio) {
      window.clearTimeout(hardTimeout)
      dismiss()
      return
    }
    audioRef.current = audio
    audio.onended = dismiss
    audio.onerror = () => {
      if (cancelled) return
      window.electron.logAppend?.('warn', 'Startup audio playback failed', 'The local startup MP3 could not be played.')?.catch?.(() => {})
      dismiss()
    }

    audio.play().catch((error) => {
      if (cancelled) return
      window.electron.logAppend?.('warn', 'Startup audio playback blocked', String(error))?.catch?.(() => {})
      dismiss()
    })

    return () => {
      cancelled = true
      window.clearTimeout(hardTimeout)
    }
  // Startup audio should fire once per renderer session.
  }, [])

  if (!visible) return null

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0b0f14]/82 backdrop-blur-md"
      role="presentation"
      onClick={dismiss}
    >
      <Tooltip text="Close start screen. It also closes by itself.">
        <button
          type="button"
          aria-label="arcRelay: close start screen"
          onClick={dismiss}
          className="flex flex-col items-center gap-6 rounded-[2rem] border border-white/10 bg-[#121820]/80 px-10 py-9 shadow-2xl"
        >
          <audio ref={audioRef} src={STARTUP_AUDIO_URL} preload="auto" />
          <span className="arcrelay-startup-orb">
            <img src={ARCRELAY_ICON_URL} alt="" className="h-28 w-28 rounded-[1.75rem] object-cover" />
          </span>
          <span className="text-xl font-semibold tracking-[0.18em] text-text">arcRelay</span>
        </button>
      </Tooltip>
    </div>
  )
}
