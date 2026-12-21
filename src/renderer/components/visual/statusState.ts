/** Every state a StatusMark can draw. Kept free of React so services and stores can name a state. */
export const STATUS_STATES = ['working', 'warning', 'failed', 'busy', 'off', 'setup', 'unknown', 'skipped'] as const
export type StatusState = typeof STATUS_STATES[number]
