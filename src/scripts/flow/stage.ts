import gsap from 'gsap'
import { Mesh, Program, Renderer, Triangle } from 'ogl'
import { createFluid, vertex } from './fluid'
import { createLinks } from './links'
import look from './look.frag?raw'
import { createMap, type Box } from './map'
import type { Palette } from './palettes'
import { createWater } from './water'

/** The page is drawn with at most this many pixels, so large, sharp screens stay smooth. */
const MOST_PIXELS = 4_500_000
/** Size 1, compared to the smallest side of the page. The brush and the blobs are measured in it. */
const SIZE = 0.055
const BRUSH_SIZE = 0.5
const BLOB_SIZE = 0.9
/** After this many milliseconds without any input, blobs of paint start to drift over the page. */
const IDLE_AFTER = 2500
/** How long a blob lives, how long it fades in and out, and the pause until the next one, in seconds. */
const BLOB_LIFE = 10
const BLOB_FADE = 2.5
const BLOB_PAUSE = 0.8
/** When this many frames in a row are slow, the page is drawn a little less sharp. */
const SLOW_FRAMES = 30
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
	const water = createWater(gl)
	const map = createMap(gl)

	// What the drawing program knows about the page. look.frag explains every value
	const uniforms = {
		uCurrent: { value: fluid.current },
		uTrace: { value: fluid.trace },
		uDragged: { value: fluid.dragged },
		uWater: { value: water.surface },
		uWaves: { value: 1 },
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
		uMuted: { value: Number(palette.muted ?? false) },
	}
	const mesh = new Mesh(gl, {
		geometry: new Triangle(gl),
		program: new Program(gl, { vertex, fragment: look, uniforms, depthTest: false }),
	})
	if (!gl.getProgramParameter(mesh.program.program, gl.LINK_STATUS)) throw new Error('The drawing program has a mistake')

	let width = 1
	let height = 1
	let sharpness = 1 // becomes lower on slow computers
	function resizeCanvas() {
		renderer.dpr = Math.min(devicePixelRatio, 2, Math.sqrt(MOST_PIXELS / (width * height))) * sharpness
		renderer.setSize(width, height)
	}
	function resize() {
		width = page.clientWidth
		height = page.clientHeight
		resizeCanvas()
		uniforms.uSize.value = [width, height]
		const { tiles, lines } = map.draw(page, Math.min(devicePixelRatio, 2))
		uniforms.uTiles.value = flat(tiles)
		uniforms.uLines.value = flat(lines)
		fluid.resize(width, height)
		water.resize(width, height)
	}
	new ResizeObserver(resize).observe(page)
	resize()

	// The cursor, and the brush that follows it a little slower: that is what stirs the liquid
	const cursor = { x: width * 0.5, y: height * 0.5 }
	const brush = { ...cursor }
	let lastInput = -Infinity
	/** The water counts upwards from the bottom of the page. */
	const upwards = ({ x, y }: typeof cursor) => ({ x, y: height - y })

	/** Puts the brush down at a new place, without a stroke from the old one. */
	function putBrush({ x, y }: typeof cursor) {
		Object.assign(brush, { x, y })
		water.jump(upwards(brush))
	}

	/** While nobody does anything, blobs of paint fade in, drift around and fade out again. */
	const blob = { ...cursor, age: Infinity, path: 0 }
	function drift(seconds: number) {
		blob.age += seconds
		const born = blob.age > BLOB_LIFE + BLOB_PAUSE
		if (born) {
			blob.age = 0
			blob.path += 5.3 // every blob takes another way
		}
		const t = blob.path + blob.age * 0.42
		blob.x = width * (0.5 + 0.42 * Math.sin(t + 4))
		blob.y = height * (0.5 + 0.36 * Math.sin(t * 1.53 + 5.2) + 0.05 * Math.sin(t * 6))
		if (born) putBrush(blob)
	}
	const blobSize = () => BLOB_SIZE * gsap.utils.clamp(0, 1, Math.min(blob.age, BLOB_LIFE - blob.age) / BLOB_FADE)

	const isIdle = () => performance.now() - lastInput > IDLE_AFTER
	/** Every input ends the blob, and the brush continues at the cursor. */
	function moveTo(place: typeof cursor, jump = false) {
		if (jump || isIdle()) putBrush(place)
		Object.assign(cursor, place)
		lastInput = performance.now()
		blob.age = Infinity
	}
	const placeOf = (event: PointerEvent) => {
		const box = page.getBoundingClientRect()
		return { x: event.clientX - box.left, y: event.clientY - box.top }
	}
	page.addEventListener('pointerenter', (event) => moveTo(placeOf(event), true))
	page.addEventListener('pointermove', (event) => moveTo(placeOf(event)))
	page.addEventListener('pointerdown', (event) => {
		moveTo(placeOf(event))
		water.drop(upwards(cursor), true)
	})
	for (const tile of page.querySelectorAll<HTMLElement>('[data-tile]')) {
		tile.addEventListener('pointerenter', (event) => {
			moveTo(placeOf(event))
			water.drop(upwards(cursor))
		})
	}

	const { tiles, lines } = createLinks(page, (index) => {
		const [left, top, right, bottom] = uniforms.uTiles.value[index]
		moveTo({ x: (left + right) / 2, y: (top + bottom) / 2 }, true)
		water.drop(upwards(cursor), true)
	})

	let visible = true
	new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(holder)

	let unused = 0 // seconds that didn't fill a whole step yet
	let slowFrames = 0
	const draw = (_time: number, delta: number) => {
		if (!visible) return
		const seconds = Math.min(delta / 1000, 0.05)
		uniforms.uTime.value += seconds

		// Slow computers get a slightly softer picture instead of a stuttering one
		slowFrames = delta > 24 && uniforms.uIntro.value === 1 ? slowFrames + 1 : 0
		if (slowFrames > SLOW_FRAMES && sharpness > 0.6) {
			sharpness -= 0.15
			slowFrames = 0
			resizeCanvas()
		}

		// Always the same steps, so the liquid behaves the same on every screen
		const idle = isIdle()
		for (unused = Math.min(unused + seconds, STEP * 2); unused >= STEP * 0.99; unused -= STEP) {
			if (idle) drift(STEP)
			const target = idle ? blob : cursor
			const size = idle ? blobSize() : BRUSH_SIZE
			const { x, y } = brush
			brush.x += (target.x - x) * 0.2
			brush.y += (target.y - y) * 0.2
			if (size > 0.05) fluid.update(STEP, [x, height - y, brush.x, height - brush.y], Math.min(width, height) * SIZE * size)
			else fluid.update(STEP, [0, 0, 0, 0], 1) // the liquid flows on without a brush
			if (uniforms.uWaves.value > 0) water.update(STEP, upwards(target), Math.max(size, 0.3))
		}
		uniforms.uHover.value = tiles.map(({ on }) => on)
		uniforms.uTurns.value = lines.map(({ turn }) => turn)
		uniforms.uCursor.value = [cursor.x, cursor.y]
		uniforms.uCurrent.value = fluid.current
		uniforms.uTrace.value = fluid.trace
		uniforms.uDragged.value = fluid.dragged
		uniforms.uWater.value = water.surface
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
		/** Turns the waves on or off. */
		wave(on: boolean) {
			gsap.to(uniforms.uWaves, { value: on ? 1 : 0, duration: 0.8, overwrite: true })
		},
		/** Changes the colours. They melt from the old ones into the new ones. */
		dye(palette: Palette) {
			const melt = { duration: 0.8, ease: 'power2.inOut', overwrite: true }
			gsap.to(uniforms.uBrush.value, { endArray: toNumbers(palette.brush), ...melt })
			gsap.to(uniforms.uMix.value, { endArray: toNumbers(palette.mix), ...melt })
			gsap.to(uniforms.uMuted, { value: Number(palette.muted ?? false), ...melt })
		},
	}
}
