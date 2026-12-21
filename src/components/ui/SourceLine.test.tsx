// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { Card } from './Card'
import { SidePanel } from './SidePanel'
import { LanguageProvider } from '../../i18n/LanguageProvider'

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

function renderIn(ui: React.ReactNode, language: 'en' | 'th' = 'en') {
  window.localStorage.setItem('go-space:language', language)
  return render(<LanguageProvider>{ui}</LanguageProvider>)
}

/** The card's own lines in document order: the title row, then whatever follows it. */
function order(container: HTMLElement): string[] {
  const card = container.firstElementChild!
  return [...card.children].map((el) => (el.querySelector('h3') ? 'title' : el.hasAttribute('data-source-line') ? 'source' : el.tagName === 'P' ? 'subtitle' : 'body'))
}

describe('data source line', () => {
  it('sits directly under the card title, before the subtitle (EN)', () => {
    const { container } = renderIn(
      <Card title="Accessibility over time" subtitle="How access changed" source>
        <div>chart</div>
      </Card>,
    )
    expect(order(container)).toEqual(['title', 'source', 'subtitle', 'body'])
    expect(container.querySelector('[data-source-line]')!.textContent).toBe('Source: GO SPAce database (BMA civil registration, WorldPop, BMA GIS)')
  })

  it('is shown even when the card has actions in its title row (it used to be replaced by them), in Thai', () => {
    const { container } = renderIn(
      <Card title="แนวโน้ม" source actions={<button type="button">toggle</button>}>
        <div>chart</div>
      </Card>,
      'th',
    )
    expect(order(container)).toEqual(['title', 'source', 'body'])
    expect(container.querySelector('[data-source-line]')!.textContent).toBe('แหล่งข้อมูล: ฐานข้อมูล GO SPAce (ทะเบียนราษฎร์ กทม., WorldPop, ข้อมูล GIS กทม.)')
    // Never in the title row (the old top-right corner).
    expect(container.querySelector('h3')!.closest('div.flex')!.querySelector('[data-source-line]')).toBeNull()
  })

  it('is absent unless asked for', () => {
    const { container } = renderIn(<Card title="No source">x</Card>)
    expect(container.querySelector('[data-source-line]')).toBeNull()
  })

  it('sits directly under the title of the map side panel', () => {
    const { container } = renderIn(
      <SidePanel title="Area details" side="right" collapsed={false} onToggleCollapse={() => {}} source>
        <div>details</div>
      </SidePanel>,
    )
    const panel = container.firstElementChild!
    expect(panel.children[0].textContent).toContain('Area details')
    expect(panel.children[1].hasAttribute('data-source-line')).toBe(true)
  })
})
