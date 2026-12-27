/** Thickness of the borders of all three tiles, in pixels. Half pixels are fine. */
export const LINE = 1.5

/** The sheet of paint is this much larger than its frame on every side, so no edge is cut off. */
export const EXTRA = 2

/** Shapes are drawn with a line. Add this to a shape to fill it instead. */
export const FILLED = 'fill="black" stroke="none"'

// Browsers round the edges of normal boxes to whole pixels, so a line of 1.5px would be
// 1px on one side and 2px on the other. Shapes in an SVG picture are not rounded.

/** This many pixels away from the right or bottom edge of the picture. */
export const fromEnd = (pixels: number) => `calc(100% - ${pixels}px)`

/** The four sides of a frame, without its corners. Both distances start at the edge of the picture. */
export function sides(inside: number, corner: number) {
	const side = (x: string, y: string, width: string, height: string) =>
		`<rect ${FILLED} style="x:${x};y:${y};width:${width};height:${height}"/>`
	const start = `${inside}px`
	const end = fromEnd(inside + LINE)
	const length = fromEnd(corner * 2)
	return (
		side(`${corner}px`, start, length, `${LINE}px`) +
		side(`${corner}px`, end, length, `${LINE}px`) +
		side(start, `${corner}px`, `${LINE}px`, length) +
		side(end, `${corner}px`, `${LINE}px`, length)
	)
}

/** Turns shapes into a picture that a CSS mask can use. */
export const maskPicture = (shapes: string) =>
	`url("data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke="black" stroke-width="${LINE}">${shapes}</svg>`,
	)}")`
