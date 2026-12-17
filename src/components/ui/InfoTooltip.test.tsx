// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { InfoTooltip } from './InfoTooltip'

function renderTooltip(name = 'Access %', answers = 'What share of residents can walk to an OPS?') {
  return render(
    <InfoTooltip
      answers={answers}
      decides="How urgently the area needs action"
      equation="Eq. 2.4: with access divided by total population."
      buttonLabel={`What is this for? ${name}`}
      answersLabel="Answers:"
      decidesLabel="Helps decide:"
    />,
  )
}

/** The tooltip panel described by a button (rendered in a portal, hidden while closed). */
function panelOf(button: HTMLElement): HTMLElement {
  const id = button.getAttribute('aria-describedby')
  const panel = id ? document.getElementById(id) : null
  if (!panel) throw new Error('no tooltip panel for button')
  return panel
}

afterEach(() => cleanup())

describe('InfoTooltip', () => {
  it('starts closed, with the button described by the tooltip', () => {
    renderTooltip()
    const button = screen.getByRole('button', { name: 'What is this for? Access %' })
    const panel = panelOf(button)
    expect(panel.getAttribute('role')).toBe('tooltip')
    expect(panel.hidden).toBe(true)
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  it('shows both lines and the equation', () => {
    renderTooltip()
    const panel = panelOf(screen.getByRole('button'))
    expect(panel.textContent).toContain('Answers: What share of residents can walk to an OPS?')
    expect(panel.textContent).toContain('Helps decide: How urgently the area needs action')
    expect(panel.textContent).toContain('Eq. 2.4: with access divided by total population.')
  })

  it('opens on click and closes on a second click', () => {
    renderTooltip()
    const button = screen.getByRole('button')
    fireEvent.click(button)
    expect(panelOf(button).hidden).toBe(false)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(button)
    expect(panelOf(button).hidden).toBe(true)
  })

  it('opens on hover and closes when the pointer leaves', () => {
    renderTooltip()
    const button = screen.getByRole('button')
    fireEvent.mouseEnter(button.parentElement!)
    expect(panelOf(button).hidden).toBe(false)
    fireEvent.mouseLeave(button.parentElement!)
    expect(panelOf(button).hidden).toBe(true)
  })

  it('stays open after a click when the pointer leaves', () => {
    renderTooltip()
    const button = screen.getByRole('button')
    fireEvent.mouseEnter(button.parentElement!)
    fireEvent.click(button)
    fireEvent.mouseLeave(button.parentElement!)
    expect(panelOf(button).hidden).toBe(false)
  })

  it('closes with Escape and returns focus to the button', () => {
    renderTooltip()
    const button = screen.getByRole('button')
    fireEvent.click(button)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(panelOf(button).hidden).toBe(true)
    expect(document.activeElement).toBe(button)
  })

  it('closes on a click outside, but not on a click inside the tooltip', () => {
    renderTooltip()
    const button = screen.getByRole('button')
    fireEvent.click(button)
    fireEvent.mouseDown(panelOf(button))
    expect(panelOf(button).hidden).toBe(false)
    fireEvent.mouseDown(document.body)
    expect(panelOf(button).hidden).toBe(true)
  })

  it('keeps only one tooltip open at a time', () => {
    renderTooltip('Total area', 'How large is the area?')
    renderTooltip('OPS area', 'How much land is OPS?')
    const first = screen.getByRole('button', { name: 'What is this for? Total area' })
    const second = screen.getByRole('button', { name: 'What is this for? OPS area' })
    fireEvent.click(first)
    expect(panelOf(first).hidden).toBe(false)
    fireEvent.click(second)
    expect(panelOf(second).hidden).toBe(false)
    expect(panelOf(first).hidden).toBe(true)
  })

  it('keeps the panel inside a 1280 px viewport, at most 280 px wide', () => {
    window.innerWidth = 1280
    renderTooltip()
    const button = screen.getByRole('button')
    // A button at the far right edge of the viewport.
    button.getBoundingClientRect = () => ({ left: 1270, right: 1288, top: 100, bottom: 118, width: 18, height: 18, x: 1270, y: 100, toJSON: () => ({}) })
    const panel = panelOf(button)
    Object.defineProperty(panel, 'offsetWidth', { configurable: true, value: 280 })
    Object.defineProperty(panel, 'offsetHeight', { configurable: true, value: 90 })
    fireEvent.click(button)
    expect(panel.style.maxWidth).toBe('280px')
    const left = parseFloat(panel.style.left)
    expect(left).toBeGreaterThanOrEqual(8)
    expect(left + 280).toBeLessThanOrEqual(1280 - 8)
  })
})

describe('InfoTooltip keyboard', () => {
  it('closes when focus moves to another control', () => {
    render(
      <>
        <InfoTooltip answers="A" decides="D" buttonLabel="info" answersLabel="Answers:" decidesLabel="Helps decide:" />
        <button type="button">next</button>
      </>,
    )
    const button = screen.getByRole('button', { name: 'info' })
    fireEvent.click(button)
    expect(panelOf(button).hidden).toBe(false)
    fireEvent.blur(button, { relatedTarget: screen.getByRole('button', { name: 'next' }) })
    expect(panelOf(button).hidden).toBe(true)
  })
})
