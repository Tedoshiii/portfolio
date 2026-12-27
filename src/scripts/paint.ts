import { Mesh, Program, Renderer, Triangle } from 'ogl'
import vertex from './cover.vert?raw'
import fragment from './paint.frag?raw'
import { createWake } from './wake'

/** true: every tile shows its own material. false: plain liquid paint on all three. */
const USE_MATERIALS = false
/** How fast the paint moves by itself. Brush hairs make every shift visible, so canvas needs less. */
const SPEED: Record<string, number> = { liquid: 0.9, pixels: 0.9, canvas: 0.13 }
const MAX_DENSITY = 1.5
const MATERIALS = ['liquid', 'pixels', 'canvas'] // same order as in paint.frag
const EDGE = 2 // a little extra around the wet area, hidden under the white

/** Reads a CSS colour variable as three numbers from 0 to 1. */
function readColor(name: string) {
	const context = document.createElement('canvas').getContext('2d')!
	context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
	context.fillRect(0, 0, 1, 1)
	return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((value) => value / 255)
}

/** Where the paint reacts to the cursor: left, bottom, right and top, from 0 to 1. */
function readWetArea(element: HTMLElement) {
	const wet = element.closest('a')?.querySelector('[data-wet]')
	if (!wet) return [0, 0, 1, 1]
	const tile = element.getBoundingClientRect()
	const area = wet.getBoundingClientRect()
	return [
		(area.left - EDGE - tile.left) / tile.width,
		(tile.bottom - area.bottom - EDGE) / tile.height,
		(area.right + EDGE - tile.left) / tile.width,
		(tile.bottom - area.top + EDGE) / tile.height,
	]
}

function createPaint(element: HTMLElement, index: number) {
	const renderer = new Renderer({ alpha: true, dpr: Math.min(devicePixelRatio, MAX_DENSITY) })
	const { gl } = renderer
	const material = USE_MATERIALS ? element.dataset.gradient! : 'liquid'
	const wake = createWake(gl, element, material === 'canvas')

	const uniforms = {
		uTime: { value: 0 },
		uSize: { value: [1, 1] },
		uWet: { value: [0, 0, 1, 1] },
		uMaterial: { value: MATERIALS.indexOf(material) },
		uDensity: { value: renderer.dpr },
		uWater: { value: wake.water },
		uStir: { value: wake.stir },
		uSand: { value: readColor('--paint-sand') },
		uRose: { value: readColor('--paint-rose') },
		uMauve: { value: readColor('--paint-mauve') },
		uMist: { value: readColor('--paint-mist') },
	}

	const mesh = new Mesh(gl, {
		geometry: new Triangle(gl),
		program: new Program(gl, { vertex, fragment, uniforms }),
	})

	let visible = true

	function draw(time: number) {
		if (!visible) return
		// Each tile starts at a different moment, so no two look the same
		uniforms.uTime.value = (time / 1000) * SPEED[material] + index * 10
		wake.update(time)
		uniforms.uWater.value = wake.water
		uniforms.uStir.value = wake.stir
		renderer.render({ scene: mesh })
	}

	new ResizeObserver(() => {
		const { clientWidth: width, clientHeight: height } = element
		if (!width || !height) return
		uniforms.uSize.value = [width, height]
		uniforms.uWet.value = readWetArea(element)
		renderer.setSize(width, height)
		wake.resize(width, height)
		draw(performance.now())
	}).observe(element)

	new IntersectionObserver(([entry]) => {
		visible = entry.isIntersecting
	}).observe(element)

	// If the graphics card gives up, remove the canvas and show the still gradient
	gl.canvas.addEventListener('webglcontextlost', () => {
		visible = false
		gl.canvas.remove()
	})

	element.append(gl.canvas)
	return draw
}

export function startPaint() {
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

	try {
		const elements = document.querySelectorAll<HTMLElement>('[data-gradient]')
		const paints = [...elements].map(createPaint)

		requestAnimationFrame(function loop(time) {
			paints.forEach((draw) => draw(time))
			requestAnimationFrame(loop)
		})
	} catch {
		// No WebGL: the still CSS gradient stays visible
	}
}
