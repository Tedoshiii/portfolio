import gsap from 'gsap'
import { Mesh, Program, Renderer, Triangle } from 'ogl'
import { createFluid, vertex } from './fluid'
import { createLinks } from './links'
import look from './look.frag?raw'
import { createMap, type Box } from './map'
import type { Palette } from './palettes'

/** The page is drawn with at most this many pixels, so large, sharp screens stay smooth. */
const MOST_PIXELS = 4_500_000
/** Size of the cursor in the liquid, compared to the smallest side of the page. */
const CURSOR = 0.055
/** After this many milliseconds without a cursor, the liquid moves by itself. */
const IDLE_AFTER = 2500
const STEP = 1 / 60

/** The colours of a palette as plain numbers from 0 to 1, the way the graphics card wants them. */
const toNumbers = (colours: string[]) => colours.flatMap((colour) => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255))

const flat = (boxes: Box[]) => boxes.map(({ left, top, right, bottom }) => [left, top, right, bottom])
const emptyBoxes = (amount: number) => Array.from({ length: amount }, () => [0, 0, 0, 0])

/** Draws the whole page as one liquid surface. Throws when the browser can't do that. */
export async function createStage(page: HTMLElement, holder: HTMLElement, palette: Palette) {
	const renderer = new Renderer({ dpr: 1, alpha: false, depth: false, powerPreference: 'high-performance' })
	const { gl } = renderer
	if (!renderer.isWebgl2 || !gl.getExtension('EXT_color_buffer_float')) throw new Error('No WebGL 2')
	await Promise.all(['100px "Nineties Display"', '500 16px "General Sans"'].map((font) => document.fonts.load(font)))

	const fluid = createFluid(gl)
	const map = createMap(gl)

	// What the drawing program knows about the page. look.frag explains every value
	const uniforms = {
		uCurrent: { value: fluid.current },
		uTrace: { value: fluid.trace },
		uShapes: { value: map.shapes },
		uDetails: { value: map.details },
		uTexts: { value: map.texts },
		uSize: { value: [1, 1] },
		uTime: { value: 0 },
		uTiles: { value: emptyBoxes(3) },
		uLines: { value: emptyBoxes(6) },
		uHover: { value: [0, 0, 0] },
		uTurns: { value: [0, 0, 0, 0, 0, 0] },
		uCursor: { value: [0, 0] },
		uIntro: { value: 0 },
		uBrush: { value: toNumbers(palette.brush) },
		uMix: { value: toNumbers(palette.mix) },
	}
	const mesh = new Mesh(gl, {
		geometry: new Triangle(gl),
		program: new Program(gl, { vertex, fragment: look, uniforms, depthTest: false }),
	})
	if (!gl.getProgramParameter(mesh.program.program, gl.LINK_STATUS)) throw new Error('The drawing program has a mistake')

	let width = 1
	let height = 1
	function resize() {
		width = page.clientWidth
		height = page.clientHeight
		renderer.dpr = Math.min(devicePixelRatio, 2, Math.sqrt(MOST_PIXELS / (width * height)))
		renderer.setSize(width, height)
		uniforms.uSize.value = [width, height]
		const { tiles, lines } = map.draw(page, Math.min(devicePixelRatio, 2))
		uniforms.uTiles.value = flat(tiles)
		uniforms.uLines.value = flat(lines)
		fluid.resize(width, height)
	}
	new ResizeObserver(resize).observe(page)
	resize()

	// The cursor, and a slower point that follows it: that is what stirs the liquid
	const cursor = { x: width * 0.3, y: height * 0.3 }
	const brush = { ...cursor }
	let lastMove = -Infinity
	page.addEventListener('pointermove', (event) => {
		const box = page.getBoundingClientRect()
		const next = { x: event.clientX - box.left, y: event.clientY - box.top }
		if (performance.now() - lastMove > IDLE_AFTER) Object.assign(brush, next)
		Object.assign(cursor, next)
		lastMove = performance.now()
	})

	const { tiles, lines } = createLinks(page, (index) => {
		const [left, top, right, bottom] = uniforms.uTiles.value[index]
		Object.assign(cursor, { x: (left + right) / 2, y: (top + bottom) / 2 })
	})

	let visible = true
	new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(holder)

	let unused = 0 // seconds that didn't fill a whole step yet
	const draw = (_time: number, delta: number) => {
		if (!visible) return
		const now = performance.now()
		const seconds = Math.min(delta / 1000, 0.05)
		uniforms.uTime.value += seconds

		// Without a cursor, a slow, winding current crosses the page
		if (now - lastMove > IDLE_AFTER) {
			const t = uniforms.uTime.value * 0.5
			cursor.x = width * (0.5 + 0.42 * Math.sin(t * 0.83 + 4))
			cursor.y = height * (0.5 + 0.36 * Math.sin(t * 1.27 + 5.2) + 0.06 * Math.sin(t * 5))
		}
		// Always the same steps, so the liquid behaves the same on every screen
		for (unused = Math.min(unused + seconds, STEP * 3); unused >= STEP * 0.99; unused -= STEP) {
			const { x, y } = brush
			brush.x += (cursor.x - x) * 0.2
			brush.y += (cursor.y - y) * 0.2
			fluid.update(STEP, [x, height - y, brush.x, height - brush.y], Math.min(width, height) * CURSOR)
		}
		uniforms.uHover.value = tiles.map(({ on }) => on)
		uniforms.uTurns.value = lines.map(({ turn }) => turn)
		uniforms.uCursor.value = [cursor.x, cursor.y]
		uniforms.uCurrent.value = fluid.current
		uniforms.uTrace.value = fluid.trace
		renderer.render({ scene: mesh })
	}
	gsap.ticker.add(draw)

	gl.canvas.addEventListener('webglcontextlost', () => {
		gsap.ticker.remove(draw)
		gl.canvas.remove()
		delete page.dataset.live
	})
	holder.append(gl.canvas)
	page.dataset.live = ''
	gsap.to(uniforms.uIntro, { value: 1, duration: 2.6, ease: 'power3.out' })

	return {
		/** Changes the colours. They melt from the old ones into the new ones. */
		dye(palette: Palette) {
			const melt = { duration: 0.8, ease: 'power2.inOut', overwrite: true }
			gsap.to(uniforms.uBrush.value, { endArray: toNumbers(palette.brush), ...melt })
			gsap.to(uniforms.uMix.value, { endArray: toNumbers(palette.mix), ...melt })
		},
	}
}
