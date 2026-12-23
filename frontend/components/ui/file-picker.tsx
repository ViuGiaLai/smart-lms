'use client'

import { useEffect, useRef, useState } from 'react'
import { UploadCloud } from 'lucide-react'
import { cn } from '@/lib/utils'

type Props = React.InputHTMLAttributes<HTMLInputElement> & {
  caption?: string
  selectedName?: string
}

// Keep native FileList, form submission, keyboard activation and validation.
export function FilePicker({ caption, selectedName, className, onChange, ...props }: Props) {
  const field = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  useEffect(() => {
    const form = field.current?.form
    const clear = () => setName('')
    form?.addEventListener('reset',clear)
    return () => form?.removeEventListener('reset',clear)
  }, [])
  const value = selectedName ?? name
  const action = caption || (props.multiple?'Chọn nhiều tệp':'Chọn tệp')
  return <span className={cn('relative flex min-h-11 w-full min-w-0 items-center gap-3 rounded-xl border border-dashed border-input bg-card p-1.5 text-sm font-normal transition-colors focus-within:ring-2 focus-within:ring-ring hover:border-primary', className)}>
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-accent-foreground"><UploadCloud size={16}/>{action}</span>
    <span aria-live="polite" title={value} className="min-w-0 truncate text-[13px] text-muted-foreground">{value || 'Hoặc kéo thả vào đây'}</span>
    <input ref={field} aria-label={action} {...props} type="file" className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      onChange={event=>{
        const names = Array.from(event.currentTarget.files ?? [],f=>f.name)
        onChange?.(event)
        setName(event.currentTarget.value ? names.join(', ') : '')
      }}/>
  </span>
}
