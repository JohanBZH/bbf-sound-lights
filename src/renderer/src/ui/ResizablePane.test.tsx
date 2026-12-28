// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import ResizablePane from './ResizablePane'
import { clampHeight } from '../lib/clampHeight'

const COLUMN_HEIGHT = 1000
const RESERVED = 200
const MIN = 160

// jsdom lays nothing out: every size is 0. The column gets the height a window would give it.
function Column({
  start = 400,
  onCommit
}: {
  start?: number
  onCommit?: (height: number) => void
}): React.JSX.Element {
  const [height, setHeight] = useState(start)
  return (
    <div
      ref={(column) => {
        if (column) Object.defineProperty(column, 'clientHeight', { value: COLUMN_HEIGHT })
      }}
    >
      <ResizablePane
        height={height}
        onHeightChange={setHeight}
        onHeightCommit={onCommit}
        minHeight={MIN}
        reserved={RESERVED}
        label="Height of the lights"
      >
        <p>content</p>
      </ResizablePane>
    </div>
  )
}

const pane = (): HTMLElement => screen.getByTestId('resizable-pane')
const handle = (): HTMLElement => screen.getByRole('separator', { name: 'Height of the lights' })
const heightOf = (): string => pane().style.height

beforeAll(() => {
  // Not in jsdom. What it does in a browser (send every later move to the bar) is what
  // fireEvent does here anyway, since each event is fired at the bar.
  Element.prototype.setPointerCapture = vi.fn()
})

afterEach(cleanup)

describe('clampHeight', () => {
  it('keeps a height inside its limits, as a whole number', () => {
    expect(clampHeight(300.4, 160, 800)).toBe(300)
    expect(clampHeight(20, 160, 800)).toBe(160)
    expect(clampHeight(5000, 160, 800)).toBe(800)
  })

  it('gives the minimum when there is no room even for that', () => {
    expect(clampHeight(300, 160, 90)).toBe(160)
  })
})

describe('ResizablePane', () => {
  it('has the height it is given', () => {
    render(<Column />)
    expect(heightOf()).toBe('400px')
    expect(handle()).toHaveAttribute('aria-valuenow', '400')
  })

  it('follows the pointer while the bar is dragged, down and up', () => {
    render(<Column />)
    fireEvent.pointerDown(handle(), { button: 0, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(handle(), { clientY: 620, pointerId: 1 })
    expect(heightOf()).toBe('520px')
    fireEvent.pointerMove(handle(), { clientY: 450, pointerId: 1 })
    expect(heightOf()).toBe('350px')
    fireEvent.pointerUp(handle(), { clientY: 450, pointerId: 1 })
    expect(heightOf()).toBe('350px')
  })

  it('ignores the pointer when no drag is under way', () => {
    render(<Column />)
    fireEvent.pointerMove(handle(), { clientY: 900, pointerId: 1 })
    expect(heightOf()).toBe('400px')
    fireEvent.pointerDown(handle(), { button: 0, clientY: 500, pointerId: 1 })
    fireEvent.pointerUp(handle(), { clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(handle(), { clientY: 900, pointerId: 1 })
    expect(heightOf()).toBe('400px')
  })

  it('does not start a drag on another button', () => {
    render(<Column />)
    fireEvent.pointerDown(handle(), { button: 2, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(handle(), { clientY: 600, pointerId: 1 })
    expect(heightOf()).toBe('400px')
  })

  it('stops at the minimum, and at what the column can give', () => {
    render(<Column />)
    fireEvent.pointerDown(handle(), { button: 0, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(handle(), { clientY: -2000, pointerId: 1 })
    expect(heightOf()).toBe(`${MIN}px`)
    fireEvent.pointerMove(handle(), { clientY: 5000, pointerId: 1 })
    expect(heightOf()).toBe(`${COLUMN_HEIGHT - RESERVED}px`)
  })

  it('hides the pointer from its content during a drag only', () => {
    render(<Column />)
    expect(pane()).not.toHaveClass('pointer-events-none')
    fireEvent.pointerDown(handle(), { button: 0, clientY: 500, pointerId: 1 })
    expect(pane()).toHaveClass('pointer-events-none')
    fireEvent.pointerUp(handle(), { clientY: 500, pointerId: 1 })
    expect(pane()).not.toHaveClass('pointer-events-none')
    fireEvent.pointerDown(handle(), { button: 0, clientY: 500, pointerId: 1 })
    fireEvent.pointerCancel(handle(), { pointerId: 1 })
    expect(pane()).not.toHaveClass('pointer-events-none')
  })

  it('reports the height once, when the drag ends, and not while it lasts', () => {
    const onCommit = vi.fn()
    render(<Column onCommit={onCommit} />)
    fireEvent.pointerDown(handle(), { button: 0, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(handle(), { clientY: 560, pointerId: 1 })
    fireEvent.pointerMove(handle(), { clientY: 620, pointerId: 1 })
    expect(onCommit).not.toHaveBeenCalled()
    fireEvent.pointerUp(handle(), { clientY: 620, pointerId: 1 })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(520)
  })

  it('reports the height the limits allowed, not the one the pointer asked for', () => {
    const onCommit = vi.fn()
    render(<Column onCommit={onCommit} />)
    fireEvent.pointerDown(handle(), { button: 0, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(handle(), { clientY: 5000, pointerId: 1 })
    fireEvent.pointerUp(handle(), { clientY: 5000, pointerId: 1 })
    expect(onCommit).toHaveBeenCalledWith(COLUMN_HEIGHT - RESERVED)
  })

  it('reports nothing for a press without a move', () => {
    const onCommit = vi.fn()
    render(<Column onCommit={onCommit} />)
    fireEvent.pointerDown(handle(), { button: 0, clientY: 500, pointerId: 1 })
    fireEvent.pointerUp(handle(), { clientY: 500, pointerId: 1 })
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('reports the height after each arrow key', () => {
    const onCommit = vi.fn()
    render(<Column onCommit={onCommit} />)
    fireEvent.keyDown(handle(), { key: 'ArrowDown' })
    fireEvent.keyDown(handle(), { key: 'ArrowDown' })
    expect(onCommit.mock.calls).toEqual([[424], [448]])
  })

  it('moves with the arrow keys, inside the same limits', () => {
    render(<Column start={MIN + 10} />)
    fireEvent.keyDown(handle(), { key: 'ArrowDown' })
    expect(heightOf()).toBe(`${MIN + 34}px`)
    fireEvent.keyDown(handle(), { key: 'ArrowUp' })
    fireEvent.keyDown(handle(), { key: 'ArrowUp' })
    expect(heightOf()).toBe(`${MIN}px`)
    fireEvent.keyDown(handle(), { key: 'a' })
    expect(heightOf()).toBe(`${MIN}px`)
  })
})
