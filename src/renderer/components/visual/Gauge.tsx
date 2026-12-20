import { gaugeValue } from './gaugeValue'
import StatusMark from './StatusMark'

interface Props {
  label: string
  value: number | null | undefined
  /** Leave it null when there is no real limit. The number then stands alone, without a bar. */
  limit: number | null | undefined
  format?: (amount: number) => string
}

export default function Gauge({ label, value, limit, format }: Props) {
  const { text, fraction, over } = gaugeValue(value, limit, format)
  return (
    <div className="min-w-0 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="text-text-muted">{label}</span>
        <span className="inline-flex items-center gap-1 tabular-nums text-text">
          {over && <StatusMark state="warning" size={12} label="Over the limit" />}
          {text}
        </span>
      </div>
      {fraction !== null && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fraction * 100)}
          aria-valuetext={text}
          className="mt-1 h-2 overflow-hidden rounded-full border border-border bg-background"
        >
          <div className={`h-full ${over ? 'bg-warning' : 'bg-accent'}`} style={{ width: `${fraction * 100}%` }} />
        </div>
      )}
    </div>
  )
}
