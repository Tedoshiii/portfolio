import { Mesh, Program, RenderTarget, Triangle, type OGLRenderingContext } from 'ogl'
import { vertex } from './fluid'
import fragment from './water.frag?raw'

type Point = { x: number; y: number }

/** How fast the ripples travel, in pixels per second. Lower is calmer. */
const RIPPLE_SPEED = 123
/** Width of the wake behind the cursor, in pixels, and how closely it follows (1 is instant). */
const WAKE_WIDTH = 16
const FOLLOW = 0.16

/** Circular ripples: radius in pixels, strength, and how many rings they make. */
const HOVER_DROP = [14, 0.064, 3]
const PRESS_DROP = [43, 0.155, 1.5]
/** Distance between two rings, in pixels. A drop bobs up and down, and every bob sends out a ring. */
const RING_GAP = 43
const BOB_TIME = RING_GAP / RIPPLE_SPEED
/** How many drops can fall at once. Keep equal to DROPS in water.frag. */
const DROPS = 4

/** When a fast stroke slows down or turns, the water it pushed rolls on as a wave. */
const SURGE_SPEED = 450 // pixels per second needed to start one
const SURGE_WIDTH = 33 // pixels
const SURGE_HEIGHT = 4
const SURGE_STEPS = 24 // it rises over this many steps, instead of popping up

/** The water is worked out on a grid. A cell is this many pixels wide, or more on very large screens. */
const CELL = 3
const MOST_CELLS = 200_000
const STEP = 1 / 120
/** How far a wave travels per step, in pixels. */
const WAVE_SPEED = RIPPLE_SPEED * STEP

/** The surface of the liquid: waves behind the cursor, and rings around drops. In here, y counts upwards. */
export function createWater(gl: OGLRenderingContext) {
	const { renderer } = gl
	const { HALF_FLOAT, RGBA16F } = gl as unknown as WebGL2RenderingContext
	const target = () => new RenderTarget(gl, { width: 1, height: 1, type: HALF_FLOAT, internalFormat: RGBA16F, depth: false })
	// Two pictures: read the last moment, write the next one, swap
	let read = target()
	let write = target()

	const uniforms = {
		uState: { value: read.texture },
		uSize: { value: [1, 1] },
		uTexel: { value: [1, 1] },
		uPath: { value: [0, 0, 0, 0] },
		uWidth: { value: WAKE_WIDTH },
		uDrops: { value: Array.from({ length: DROPS }, () => [0, 0, 1, 0]) },
		uSurge: { value: [0, 0, 0, 0] },
		uSurgeWidth: { value: SURGE_WIDTH },
		uWaveSpeed: { value: WAVE_SPEED },
	}
	const mesh = new Mesh(gl, {
		geometry: new Triangle(gl),
		program: new Program(gl, { vertex, fragment, uniforms, depthTest: false }),
	})

	let time = 0
	const trail = { x: 0, y: 0 }
	const drops = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, radius: 1, strength: 0, rings: 1, start: -Infinity }))
	let nextDrop = 0
	/** The fastest moment of the current stroke: x and y in pixels per step. */
	let peak = { x: 0, y: 0, speed: 0 }
	let surge = { x: 0, y: 0, forwardX: 0, forwardY: 0, height: 0, stepsLeft: 0 }

	/** How hard a drop pushes right now: up and down, a little weaker each time. */
	function bob({ start, strength, rings }: (typeof drops)[number]) {
		const bobs = (time - start) / BOB_TIME
		if (bobs > rings) return 0
		return strength * Math.sin(bobs * Math.PI * 2) * (1 - bobs / rings)
	}

	/** Watches the stroke, and lets go of a wave when it slows down or turns sharply. */
	function followStroke(x: number, y: number) {
		const speed = Math.hypot(x, y)
		if (speed > peak.speed) {
			peak = { x, y, speed }
			return
		}
		if (peak.speed < SURGE_SPEED * STEP) {
			peak.speed *= 0.95
			return
		}
		// How fast it still moves in the direction of the peak
		const onward = (x * peak.x + y * peak.y) / peak.speed
		if (onward > peak.speed * 0.45) return
		const height = SURGE_HEIGHT * Math.min(peak.speed / 7, 1)
		surge = { ...trail, forwardX: peak.x / peak.speed, forwardY: peak.y / peak.speed, height, stepsLeft: SURGE_STEPS }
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

	function step(cursor: Point) {
		time += STEP
		const { x, y } = trail
		trail.x += (cursor.x - x) * FOLLOW
		trail.y += (cursor.y - y) * FOLLOW
		followStroke(trail.x - x, trail.y - y)
		uniforms.uSurge.value = rollSurge()
		uniforms.uDrops.value = drops.map((drop) => [drop.x, drop.y, drop.radius, bob(drop)])
		uniforms.uPath.value = [x, y, trail.x, trail.y]
		uniforms.uState.value = read.texture
		renderer.render({ scene: mesh, target: write })
		;[read, write] = [write, read]
	}

	return {
		/** x = height of the surface, z = its average height lately. */
		get surface() {
			return read.texture
		},

		resize(width: number, height: number) {
			const cell = Math.max(CELL, Math.sqrt((width * height) / MOST_CELLS))
			const columns = Math.ceil(width / cell)
			const rows = Math.ceil(height / cell)
			read.setSize(columns, rows)
			write.setSize(columns, rows)
			uniforms.uSize.value = [width, height]
			uniforms.uTexel.value = [1 / columns, 1 / rows]
		},

		/** Moves the water on by this many seconds. A brush of size 1 makes a normal wake. */
		update(seconds: number, cursor: Point, brushSize: number) {
			uniforms.uWidth.value = WAKE_WIDTH * brushSize
			for (let i = Math.round(seconds / STEP); i > 0; i--) step(cursor)
		},

		/** Lets a drop fall. Reuses the oldest one. */
		drop({ x, y }: Point, pressed = false) {
			const [radius, strength, rings] = pressed ? PRESS_DROP : HOVER_DROP
			drops[nextDrop] = { x, y, radius, strength, rings, start: time }
			nextDrop = (nextDrop + 1) % DROPS
		},

		/** Starts at a new place, without drawing a wake from the old one. */
		jump(to: Point) {
			Object.assign(trail, { x: to.x, y: to.y })
			peak.speed = 0
		},
	}
}
