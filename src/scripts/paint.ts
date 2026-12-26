import { Mesh, Program, Renderer, Triangle } from 'ogl'
import vertex from './cover.vert?raw'
import fragment from './paint.frag?raw'
import { createWake } from './wake'

const SPEED = 0.5
const MAX_DENSITY = 1.5

/** Reads a CSS colour variable as three numbers from 0 to 1. */
function readColor(name: string) {
	const context = document.createElement('canvas').getContext('2d')!
	context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
	context.fillRect(0, 0, 1, 1)
	return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((value) => value / 255)
}

function createPaint(element: HTMLElement, index: number) {
	const renderer = new Renderer({ alpha: true, dpr: Math.min(devicePixelRatio, MAX_DENSITY) })
	const { gl } = renderer
	const wake = createWake(gl, element)

	const uniforms = {
		uTime: { value: 0 },
		uSize: { value: [1, 1] },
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
		uniforms.uTime.value = (time / 1000) * SPEED + index * 10
		wake.update(time)
		uniforms.uWater.value = wake.water
		uniforms.uStir.value = wake.stir
		renderer.render({ scene: mesh })
	}

	new ResizeObserver(() => {
		const { clientWidth: width, clientHeight: height } = element
		if (!width || !height) return
		uniforms.uSize.value = [width, height]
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
