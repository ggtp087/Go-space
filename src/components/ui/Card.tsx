import type { ReactNode } from 'react'

type CardProps = {
  title?: string
  /** One short line under the title saying what question this card answers. */
  subtitle?: string
  note?: string
  /** Where the note (e.g. the data source) goes: top right (default), or under the title as a small grey line. */
  notePlacement?: 'right' | 'below'
  actions?: ReactNode
  /** The ⓘ "What is this for?" button, shown right after the title. */
  info?: ReactNode
  children: ReactNode
  className?: string
}

export function Card({ title, subtitle, note, notePlacement = 'right', actions, info, children, className = '' }: CardProps) {
  const noteBelow = notePlacement === 'below' && note ? note : undefined
  const noteRight = noteBelow ? undefined : note
  return (
    <div className={`rounded-[14px] border border-line bg-card p-5 ${className}`}>
      {(title || noteRight || actions) && (
        <div className={`flex items-center justify-between gap-3 ${subtitle || noteBelow ? 'mb-1' : 'mb-4'}`}>
          {title && (
            <div className="flex min-w-0 items-center gap-1.5">
              <h3 className="text-[14.5px] font-bold text-ink">{title}</h3>
              {info}
            </div>
          )}
          {actions ?? (noteRight && <span className="text-[11.5px] text-mist">{noteRight}</span>)}
        </div>
      )}
      {subtitle && <p className={`${noteBelow ? 'mb-0.5' : 'mb-4'} text-[12px] text-slate`}>{subtitle}</p>}
      {noteBelow && <p className="mb-4 text-[11.5px] text-mist">{noteBelow}</p>}
      {children}
    </div>
  )
}
