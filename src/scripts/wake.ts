import { Mesh, Program, RenderTarget, Texture, Triangle, type OGLRenderingContext } from 'ogl'
import vertex from './cover.vert?raw'
import stirFragment from './stir.frag?raw'
import waterFragment from './wake.frag?raw'

/** How fast the ripples travel, in pixels per second. Lower is calmer, 130 is the most it can handle. */
const RIPPLE_SPEED = 123

/** Width of the wake behind the cursor, in pixels. */
const WAKE_WIDTH = 16
/** How closely the wake follows the cursor: 1 is instant, lower is smoother. */
const FOLLOW = 0.16

/** Width of the paint that the cursor stirs, in pixels. */
const STIR_WIDTH = 42

/** Circular ripples: radius in pixels, strength, and how many rings they make. */
const HOVER_DROP = [14, 0.064, 3]
const PRESS_DROP = [43, 0.155, 1.5]
/** Distance between two rings, in pixels. */
const RING_GAP = 43
/** A drop bobs up and down, and every bob sends out a ring. This is the time per bob. */
const BOB_TIME = (RING_GAP / RIPPLE_SPEED) * 1000
/** A cursor resting on a tile makes a new drop after this many milliseconds. */
const DROP_EVERY = 3000

/** When a fast stroke slows down or turns, the water it pushed rolls on as a wave. */
const SURGE_SPEED = 450 // pixels per second needed to start one
const SURGE_WIDTH = 33 // pixels
const SURGE_HEIGHT = 4
/** A surge rises over this many steps, instead of popping up. */
const SURGE_STEPS = 24

/** How many drops can fall at once. Keep equal to DROPS in wake.frag. */
const DROPS = 4

/** The water is worked out on a grid of cells this many pixels wide. */
const CELL = 2
const STEP = 1000 / 120
/** How far a wave travels per step, in pixels. */
const WAVE_SPEED = (RIPPLE_SPEED * STEP) / 1000
/** Milliseconds until the colours have settled and the simulation can rest. */
const CALM_AFTER = 16000

/** Simulates the water surface of one tile and lets the cursor move through it. Thick paint sticks to the cursor. */
export function createWake(gl: OGLRenderingContext, element: HTMLElement, thick: boolean) {
	const flat = new Texture(gl)
	const wake = { water: flat, stir: flat, resize(_width: number, _height: number) {}, update(_now: number) {} }

	// Heights need finer numbers than normal colours. Without them, the surface just stays calm
	const { renderer } = gl
	if (!renderer.isWebgl2) return wake
	if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return wake
	const { HALF_FLOAT, RGBA16F } = gl as WebGL2RenderingContext

	const createTarget = () => new RenderTarget(gl, { width: 1, height: 1, type: HALF_FLOAT, internalFormat: RGBA16F, depth: false })

	const uniforms = {
		uState: { value: flat },
		uWater: { value: flat },
		uStir: { value: flat },
		uStirWidth: { value: STIR_WIDTH },
		uSize: { value: [1, 1] },
		uTexel: { value: [1, 1] },
		uPath: { value: [0, 0, 0, 0] },
		uWidth: { value: WAKE_WIDTH },
		uDrops: { value: Array.from({ length: DROPS }, () => [0, 0, 1, 0]) },
		uSurge: { value: [0, 0, 0, 0] },
		uSurgeWidth: { value: SURGE_WIDTH },
		uWaveSpeed: { value: WAVE_SPEED },
		uThick: { value: thick },
	}

	/** Keeps two pictures: reads the previous moment, writes the next one, then swaps them. */
	function createLayer(fragment: string) {
		const mesh = new Mesh(gl, {
			geometry: new Triangle(gl),
			program: new Program(gl, { vertex, fragment, uniforms, depthTest: false }),
		})
		let current = createTarget()
		let next = createTarget()
		return {
			texture: () => current.texture,
			step() {
				renderer.render({ scene: mesh, target: next })
				;[current, next] = [next, current]
			},
			resize(columns: number, rows: number) {
				current.setSize(columns, rows)
				next.setSize(columns, rows)
			},
		}
	}

	const water = createLayer(waterFragment)
	const stir = createLayer(stirFragment)

	const cursor = { x: 0, y: 0 }
	const trail = { x: 0, y: 0 }
	let hovering = false
	let lastTouch = -Infinity
	let lastDrop = 0
	/** The fastest moment of the current stroke: x and y in pixels per step. */
	let peak = { x: 0, y: 0, speed: 0 }
	let surge = { x: 0, y: 0, forwardX: 0, forwardY: 0, height: 0, stepsLeft: 0 }
	let nextDrop = 0
	const drops = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, radius: 1, strength: 0, rings: 1, start: -Infinity }))
	let lastStep = 0

	/** How hard a drop pushes right now: up and down, a little weaker each time. */
	function bob({ start, strength, rings }: (typeof drops)[number], now: number) {
		const bobs = (now - start) / BOB_TIME
		if (bobs < 0 || bobs > rings) return 0
		return strength * Math.sin(bobs * Math.PI * 2) * (1 - bobs / rings)
	}

	function step(now: number) {
		const { x, y } = trail
		trail.x += (cursor.x - x) * FOLLOW
		trail.y += (cursor.y - y) * FOLLOW

		followStroke(trail.x - x, trail.y - y)
		uniforms.uSurge.value = rollSurge()

		uniforms.uDrops.value = drops.map((drop) => [drop.x, drop.y, drop.radius, bob(drop, now)])
		uniforms.uPath.value = [x, y, trail.x, trail.y]

		uniforms.uState.value = water.texture()
		water.step()

		uniforms.uWater.value = water.texture()
		uniforms.uStir.value = stir.texture()
		stir.step()

		wake.water = water.texture()
		wake.stir = stir.texture()
	}

	wake.update = (now) => {
		if (hovering && now - lastDrop > DROP_EVERY) {
			lastDrop = now
			drop(cursor.x, cursor.y, HOVER_DROP)
		}
		if (now - lastTouch > CALM_AFTER) {
			wake.water = wake.stir = flat
			lastStep = now
			return
		}
		// Same speed on every screen, and no long catch-up after a pause
		lastStep = Math.max(lastStep, now - STEP * 8)
		for (; now - lastStep >= STEP; lastStep += STEP) step(lastStep)
	}

	wake.resize = (width, height) => {
		const columns = Math.ceil(width / CELL)
		const rows = Math.ceil(height / CELL)
		uniforms.uSize.value = [width, height]
		uniforms.uTexel.value = [1 / columns, 1 / rows]
		water.resize(columns, rows)
		stir.resize(columns, rows)
	}

	const target = element.closest('a') ?? element
	// On touch screens, sideways swipes move the water. Scrolling and pinch-zoom still work
	target.style.touchAction = 'pan-y pinch-zoom'

	/** Moves the cursor. The graphics card counts upwards from the bottom, so y is flipped. */
	function moveTo(event: PointerEvent) {
		const box = element.getBoundingClientRect()
		cursor.x = event.clientX - box.left
		cursor.y = box.bottom - event.clientY
		lastTouch = lastDrop = performance.now()
	}

	/** Lets a drop fall. Reuses the oldest one. */
	function drop(x: number, y: number, [radius, strength, rings]: number[]) {
		lastTouch = performance.now()
		drops[nextDrop] = { x, y, radius, strength, rings, start: lastTouch }
		nextDrop = (nextDrop + 1) % DROPS
	}

	/** Watches the stroke, and lets go of a wave when it slows down or turns sharply. */
	function followStroke(x: number, y: number) {
		const speed = Math.hypot(x, y)
		if (speed > peak.speed) {
			peak = { x, y, speed }
			return
		}
		if (peak.speed < (SURGE_SPEED * STEP) / 1000) {
			peak.speed *= 0.95
			return
		}
		// How fast it still moves in the direction of the peak
		const onward = (x * peak.x + y * peak.y) / peak.speed
		if (onward > peak.speed * 0.45) return

		surge = {
			x: trail.x,
			y: trail.y,
			forwardX: peak.x / peak.speed,
			forwardY: peak.y / peak.speed,
			height: SURGE_HEIGHT * Math.min(peak.speed / 7, 1),
			stepsLeft: SURGE_STEPS,
		}
		peak = { x: 0, y: 0, speed: 0 }
	}

	/** Moves the surge forwards while it rises, so all its water ends up in one wave. */
	function rollSurge() {
		if (surge.stepsLeft === 0) return [0, 0, 0, 0]
		surge.stepsLeft--
		surge.x += surge.forwardX * WAVE_SPEED
		surge.y += surge.forwardY * WAVE_SPEED
		const lift = surge.height / SURGE_STEPS
		return [surge.x, surge.y, surge.forwardX * lift, surge.forwardY * lift]
	}

	/** Starts at the cursor, so no wake is drawn from where it was before. */
	function enter(event: PointerEvent) {
		moveTo(event)
		Object.assign(trail, cursor)
		peak.speed = 0
	}

	target.addEventListener('pointerenter', (event) => {
		hovering = event.pointerType === 'mouse'
		enter(event)
		drop(cursor.x, cursor.y, HOVER_DROP)
	})
	target.addEventListener('pointerleave', () => (hovering = false))
	target.addEventListener('pointermove', moveTo)
	target.addEventListener('pointerdown', (event) => {
		enter(event)
		drop(cursor.x, cursor.y, PRESS_DROP)
	})

	// Keyboard visitors get a ripple from the middle
	target.addEventListener('focus', () => {
		if (target.matches(':focus-visible')) drop(element.clientWidth / 2, element.clientHeight / 2, PRESS_DROP)
	})

	return wake
}
