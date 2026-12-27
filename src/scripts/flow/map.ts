import { Texture, type OGLRenderingContext } from 'ogl'

export type Box = { left: number; top: number; right: number; bottom: number }
type Pen = CanvasRenderingContext2D

/** Thickness of the outlines, in pixels. */
const LINE = 1.5
/** The number of a letter is stored as a shade of green. Keep equal to LETTER_STEP in look.frag. */
const LETTER_STEP = 8

// What the colours on the shapes map mean
const NAME = '#f00'
const FRAME = '#0f0'
const OPENING = '#00f'
// And on the details map. The bevel of the picture frame is lit from the top left
const OUTLINE = '#ff8000'
const PLAIN = '#008000'
const BEVEL = { top: '#00a000', right: '#007200', bottom: '#005800', left: '#009000' }

/** Fills or outlines one shape. */
function paint(pen: Pen, colour: string, shape: () => void, how: 'fill' | 'stroke' = 'fill') {
	pen.beginPath()
	shape()
	pen.fillStyle = pen.strokeStyle = colour
	pen[how]()
}

/** Adds a rectangle. "grow" makes it larger on every side. */
function rect(pen: Pen, { left, top, right, bottom }: Box, grow = 0) {
	pen.rect(left - grow, top - grow, right - left + grow * 2, bottom - top + grow * 2)
}

/**
 * Draws the page as a map for the graphics card, exactly where the browser placed everything.
 * shapes: red = the name, green = the white frames, blue = the openings with paint.
 * details: red = outlines and dots, green = light and shade on the picture frame (half is neutral).
 * texts: red = the small texts, green = the number of the letter in its link, for the turning letters.
 */
export function createMap(gl: OGLRenderingContext) {
	const createLayer = (background: string) => {
		const canvas = document.createElement('canvas')
		const texture = new Texture(gl, { generateMipmaps: false, premultiplyAlpha: false })
		return { canvas, texture, background, pen: canvas.getContext('2d')! }
	}
	const layers = { shapes: createLayer('#000'), details: createLayer(PLAIN), texts: createLayer('#000') }
	const shapes = layers.shapes.pen
	const details = layers.details.pen
	const texts = layers.texts.pen

	let origin = new DOMRect()
	const range = document.createRange()

	/** Where something is on the page. */
	function boxOf(element: Element | Range): Box {
		const { left, top, right, bottom } = element.getBoundingClientRect()
		return { left: left - origin.left, top: top - origin.top, right: right - origin.left, bottom: bottom - origin.top }
	}

	function clear(density: number) {
		for (const { canvas, pen, background } of Object.values(layers)) {
			canvas.width = Math.round(origin.width * density)
			canvas.height = Math.round(origin.height * density)
			pen.scale(canvas.width / origin.width, canvas.height / origin.height)
			pen.lineWidth = LINE
			pen.fillStyle = background
			pen.fillRect(0, 0, origin.width, origin.height)
		}
	}

	/** One word of the large name. */
	function drawName(word: HTMLElement) {
		const { fontSize, fontFamily } = getComputedStyle(word)
		const baseline = boxOf(word.querySelector('[data-baseline]')!).bottom
		shapes.font = `${fontSize} ${fontFamily}`
		shapes.fillStyle = NAME
		for (const letter of word.querySelectorAll('[data-letter]')) {
			shapes.fillText(letter.textContent!, boxOf(letter).left, baseline)
		}
	}

	/** All small texts inside an element. */
	function drawTexts(copy: Element) {
		// Letters may overlap a little, so their colours are added up
		texts.globalCompositeOperation = 'lighter'
		const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT)
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const parent = node.parentElement!
			const { fontWeight, fontSize, fontFamily } = getComputedStyle(parent)
			texts.font = `${fontWeight} ${fontSize} ${fontFamily}`
			const ascent = texts.measureText('x').fontBoundingBoxAscent
			const inLink = parent.matches('[data-line]')
			;[...node.textContent!].forEach((letter, i) => {
				range.setStart(node, i)
				range.setEnd(node, i + 1)
				const box = boxOf(range)
				if (box.right <= box.left) return
				if (inLink) paint(texts, `rgb(0 ${i * LETTER_STEP} 0)`, () => rect(texts, box))
				texts.fillStyle = '#f00'
				texts.fillText(letter, box.left, box.top + ascent)
			})
		}
		texts.globalCompositeOperation = 'source-over'
	}

	/** UX: a selected frame with blocks. */
	function drawDesign(tile: Element) {
		const frame = boxOf(tile)
		paint(shapes, FRAME, () => rect(shapes, frame))
		for (const block of tile.querySelectorAll('[data-wet] > *')) paint(shapes, OPENING, () => rect(shapes, boxOf(block)))
		paint(details, OUTLINE, () => rect(details, frame, -LINE / 2), 'stroke')
		for (const x of [frame.left, frame.right]) {
			for (const y of [frame.top, frame.bottom]) {
				const handle = { left: x - 7, right: x + 7, top: y - 7, bottom: y + 7 }
				paint(shapes, FRAME, () => rect(shapes, handle, LINE / 2))
				paint(details, PLAIN, () => rect(details, handle))
				paint(details, OUTLINE, () => rect(details, handle), 'stroke')
			}
		}
		return frame
	}

	/** Software: a browser window. */
	function drawBrowser(tile: Element) {
		const frame = boxOf(tile)
		const screen = boxOf(tile.querySelector('[data-wet]')!)
		const rounded = (pen: Pen, inset: number) =>
			pen.roundRect(frame.left + inset, frame.top + inset, frame.right - frame.left - inset * 2, frame.bottom - frame.top - inset * 2, 16 - inset)
		paint(shapes, FRAME, () => rounded(shapes, 0))
		// The screen is cut off at the round corners
		shapes.save()
		shapes.clip()
		paint(shapes, OPENING, () => rect(shapes, screen))
		shapes.restore()
		paint(details, OUTLINE, () => rounded(details, LINE / 2), 'stroke')
		for (let i = 0; i < 3; i++) {
			paint(details, OUTLINE, () => details.arc(frame.left + 19 + i * 15, (frame.top + LINE + screen.top) / 2, 5 - LINE / 2, 0, Math.PI * 2), 'stroke')
		}
		return frame
	}

	/** Illustration: a picture frame with cut corners and bevelled sides. */
	function drawPicture(tile: Element) {
		const frame = boxOf(tile)
		const opening = boxOf(tile.querySelector('[data-wet]')!)
		const cut = (pen: Pen, inset: number) => {
			const { left, top, right, bottom } = frame
			const radius = 9.5 + inset
			const quarter = Math.PI / 2
			const skip = Math.asin(inset / radius) // the arcs end a little earlier, so the sides move inwards too
			pen.arc(left, top, radius, quarter - skip, skip, true)
			pen.arc(right, top, radius, quarter * 2 - skip, quarter + skip, true)
			pen.arc(right, bottom, radius, quarter * 3 - skip, quarter * 2 + skip, true)
			pen.arc(left, bottom, radius, quarter * 4 - skip, quarter * 3 + skip, true)
			pen.closePath()
		}
		paint(shapes, FRAME, () => cut(shapes, 0))
		paint(shapes, OPENING, () => rect(shapes, opening))

		const corners = ({ left, top, right, bottom }: Box) => [[left, top], [right, top], [right, bottom], [left, bottom]]
		const outer = corners(frame)
		const inner = corners(opening)
		;[BEVEL.top, BEVEL.right, BEVEL.bottom, BEVEL.left].forEach((shade, i) => {
			const next = (i + 1) % 4
			paint(details, shade, () => [outer[i], outer[next], inner[next], inner[i]].forEach(([x, y]) => details.lineTo(x, y)))
		})
		paint(details, OUTLINE, () => cut(details, LINE / 2), 'stroke')
		return frame
	}

	return {
		shapes: layers.shapes.texture,
		details: layers.details.texture,
		texts: layers.texts.texture,

		/** Draws everything again. Returns where the tiles and the texts of the links are. */
		draw(page: HTMLElement, density: number) {
			origin = page.getBoundingClientRect()
			clear(density)
			page.querySelectorAll<HTMLElement>('[data-name]').forEach(drawName)
			page.querySelectorAll('[data-copy]').forEach(drawTexts)
			const tiles = [
				drawDesign(page.querySelector('.box')!),
				drawBrowser(page.querySelector('.window')!),
				drawPicture(page.querySelector('.picture')!),
			]
			const lines = [...page.querySelectorAll('[data-line]')].map((line) => {
				range.selectNodeContents(line)
				return boxOf(range)
			})
			for (const { canvas, texture } of Object.values(layers)) {
				texture.image = canvas
				texture.needsUpdate = true
			}
			return { tiles, lines }
		},
	}
}
