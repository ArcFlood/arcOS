import { ButtonHTMLAttributes } from 'react'
import { LucideIcon } from './icons'
import Tooltip from './Tooltip'

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled' | 'children' | 'title'> {
  icon: LucideIcon
  /** The button's name. Also its tooltip, unless `tooltip` says more. */
  label: string
  tooltip?: string
  /** Switches the button off and tells the person why. It stays focusable, so the reason can be read. */
  disabledReason?: string
}

export default function IconButton({ icon: Icon, label, tooltip, disabledReason, onClick, className = '', ...rest }: Props) {
  return (
    <Tooltip text={disabledReason ?? tooltip ?? label}>
      <button
        type="button"
        {...rest}
        aria-label={label}
        aria-disabled={disabledReason ? true : undefined}
        onClick={disabledReason ? undefined : onClick}
        className={`arcrelay-action inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${disabledReason ? 'cursor-not-allowed opacity-50' : ''} ${className}`}
      >
        <Icon size={14} aria-hidden />
      </button>
    </Tooltip>
  )
}
