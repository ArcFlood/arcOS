# arcRelay Voice Playback Implementation

## Current Design

arcRelay owns playback directly. It does not capture microphone input and it does not rely on AppleScript or notification side effects for sound.

Current flow:

1. Terminal response completes.
2. arcRelay extracts the `RESULTS` and `NEXT` sections from the PAI response.
3. arcRelay sanitizes and caps the spoken text.
4. The renderer calls `window.electron.voiceSynthesize(...)`.
5. The Electron main process calls ElevenLabs text-to-speech.
6. The main process returns an audio data URL to the renderer.
7. The renderer plays the audio with an in-app `Audio` object.

## Configuration

arcRelay reads ElevenLabs configuration from the existing PAI voice environment:

- `~/.claude/.env`
- `~/pai/.claude/.env`
- `~/PAI/.claude/.env`
- `~/.env`

Supported keys:

- `ELEVENLABS_API_KEY`
- `ELEVENLABS_VOICE_ID`
- `ELEVENLABS_MODEL`

If no model is configured, arcRelay uses `eleven_multilingual_v2`.

## IPC Surface

Renderer API:

- `voiceStatus()`
- `voiceSynthesize({ message, voiceId? })`
- `voiceNotify({ message, title?, voiceId? })`

`voiceNotify` is kept for compatibility with the legacy local voice server path. New Terminal playback uses `voiceSynthesize`.

## Main Process

File:

- [src/main/services/voiceService.ts](../src/main/services/voiceService.ts)
  (the voice functions moved here from `main.ts` in the P16 modular refactor;
  the `voice:status` / `voice:synthesize` / `voice:notify` IPC handlers are
  registered in [src/main/ipc/runtimeStatusIpc.ts](../src/main/ipc/runtimeStatusIpc.ts))

Relevant functions:

- `getElevenLabsConfig()`
- `getVoiceServerStatus()`
- `synthesizeElevenLabsAudio(...)`
- `sendVoiceNotification(...)`

`synthesizeElevenLabsAudio(...)` calls the official ElevenLabs endpoint:

- `POST https://api.elevenlabs.io/v1/text-to-speech/:voice_id`

The response is returned to the renderer as a base64 audio data URL. The API key stays in the main process and is not exposed to the renderer.

## Settings Surface

Settings -> Connections shows:

- arcRelay playback readiness
- legacy voice server status, if available
- ElevenLabs API-key configured state
- default voice ID
- configured ElevenLabs model

The legacy voice server is not required for arcRelay playback.

## Boundaries

- arcRelay voice playback happens only after generation completes.
- arcRelay does not call ElevenLabs during model generation.
- arcRelay does not capture microphone input.
- arcRelay does not expose the ElevenLabs API key to the renderer.

## Troubleshooting

If requests are logged by ElevenLabs but no sound plays:

- confirm the Terminal speaker toggle is active
- confirm Settings -> Connections shows arcRelay playback as ready
- confirm the browser/runtime allows audio playback for the arcRelay window
- check the Terminal error banner for playback errors

If ElevenLabs returns an error:

- verify `ELEVENLABS_API_KEY`
- verify `ELEVENLABS_VOICE_ID`
- verify plan/model compatibility
- try a shorter `RESULTS` / `NEXT` response
