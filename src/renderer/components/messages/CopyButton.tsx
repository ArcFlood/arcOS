import { useEffect, useRef, useState } from 'react'
import IconButton from '../visual/IconButton'
import { Check, Copy } from '../visual/icons'

export default function CopyButton({ text }: { text: string }) {
  const [result, setResult] = useState<'Copied' | 'Could not copy' | ''>('')
  const timer = useRef<number>()
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setResult('Copied')
    } catch {
      setResult('Could not copy')
    }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setResult(''), 2000)
  }

  return (
    <>
      <IconButton
        icon={result === 'Copied' ? Check : Copy}
        label="Copy message"
        tooltip={result || undefined}
        onClick={() => void handleCopy()}
        className="text-text-muted opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
      />
      <span role="status" className={result === 'Could not copy' ? 'text-xs text-danger' : 'sr-only'}>{result}</span>
    </>
  )
}
