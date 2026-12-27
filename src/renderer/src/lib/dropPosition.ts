// Where a track dropped on a list row lands.
//
// The list is thought of as having gaps: before row 0, between each pair of rows, after the
// last one. A drop goes into the gap nearest to the pointer, which is the one above the row
// when the pointer is in its top half and the one below when it is in its bottom half. That
// gap is numbered by the index the dropped track would have: 0 is before everything,
// `length` is after everything. It is also where the insertion line is drawn, so the line
// cannot say one thing and the drop do another.

/** The gap a pointer at `clientY` points at, over the row `rowIndex` occupying `rect`. */
export function insertionIndex(
  rowIndex: number,
  clientY: number,
  rect: { top: number; height: number }
): number {
  return clientY < rect.top + rect.height / 2 ? rowIndex : rowIndex + 1
}

/**
 * The index a track ends up at when it is moved from `fromIndex` into the gap `insertAt` of
 * its own list. Taking it out first shifts every later gap up by one, hence the adjustment.
 */
export function indexAfterMove(fromIndex: number, insertAt: number): number {
  return insertAt > fromIndex ? insertAt - 1 : insertAt
}
