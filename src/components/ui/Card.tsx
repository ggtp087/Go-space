import type { ReactNode } from 'react'
import { SourceLine } from './SourceLine'

type CardProps = {
  title?: string
  /** One short line under the title saying what question this card answers. */
  subtitle?: string
  /** One muted line under the title defining the card's key term (e.g. people without access). */
  definition?: ReactNode
  /** Show the data source line directly under the title (SourceLine), as on every data card. */
  source?: boolean
  actions?: ReactNode
  /** The ⓘ "What is this for?" button, shown right after the title. */
  info?: ReactNode
  children: ReactNode
  className?: string
}

export function Card({ title, subtitle, definition, source = false, actions, info, children, className = '' }: CardProps) {
  return (
    <div className={`rounded-[14px] border border-line bg-card p-5 ${className}`}>
      {(title || actions) && (
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 ${subtitle || source || definition ? 'mb-1' : 'mb-4'}`}>
          {title && (
            <div className="flex min-w-0 items-center gap-1.5">
              <h3 className="text-[14.5px] font-bold text-ink">{title}</h3>
              {info}
            </div>
          )}
          {actions}
        </div>
      )}
      {definition && <div className={subtitle || source ? 'mb-1' : 'mb-4'}>{definition}</div>}
      {source && <SourceLine className={subtitle ? 'mb-1' : 'mb-4'} />}
      {subtitle && <p className="mb-4 text-[12px] text-slate">{subtitle}</p>}
      {children}
    </div>
  )
}
