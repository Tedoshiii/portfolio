import { Mesh, Program, RenderTarget, Triangle, type OGLRenderingContext } from 'ogl'

/** Height of the grid on which the currents are worked out, in cells. */
const CURRENT_CELLS = 144
/** Height of the grid that remembers where the cursor has been. Finer, because you see its edge. */
const TRACE_CELLS = 380
/** More rounds make the liquid swirl more, but cost more. */
const PRESSURE_ROUNDS = 10
/** How fast currents and traces fade. Higher is faster. */
const CURRENT_FADE = 1.5
const TRACE_FADE = 0.75
const SWIRL = 3.5
/** How fast colours that were dragged along find their way back. */
const DRAG_FADE = 0.55

/** Covers the whole picture. vUv is the position in it, from 0 to 1. */
export const vertex = `#version 300 es
in vec2 uv; in vec2 position; out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position, 0.0, 1.0); }`

const head = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 result;
uniform sampler2D uCurrent; uniform sampler2D uOther; uniform vec2 uCell; uniform vec2 uSize; uniform float uStep;
vec2 at(float x, float y) { return texture(uCurrent, vUv + vec2(x, y) * uCell).xy; }
`

const shaders = {
	/** Everything in the liquid is carried along by the current. Nothing flows in from outside the page. */
	carry: `uniform float uFade;
void main() {
	vec2 from = vUv - uStep * texture(uCurrent, vUv).xy / uSize;
	vec2 inside = step(vec2(0.0), from) * step(from, vec2(1.0));
	result = texture(uOther, from) * exp(-uFade * uStep) * inside.x * inside.y;
}`,

	/** Remembers how far the liquid here has been dragged along, in pixels. */
	drag: `uniform float uFade;
void main() {
	vec2 moved = uStep * texture(uCurrent, vUv).xy;
	result = vec4(texture(uOther, vUv - moved / uSize).xy * exp(-uFade * uStep) + moved, 0.0, 1.0);
}`,

	/** The cursor pushes the liquid between its last two positions. */
	push: `uniform vec4 uPath; uniform vec3 uForce; uniform float uRadius;
void main() {
	vec2 pixel = vUv * uSize; vec2 path = uPath.zw - uPath.xy;
	float along = clamp(dot(pixel - uPath.xy, path) / max(dot(path, path), 0.0001), 0.0, 1.0);
	float away = length(pixel - uPath.xy - path * along) / uRadius;
	float touched = exp(-away * away);
	result = texture(uOther, vUv);
	result.xyz = mix(result.xyz, vec3(uForce.xy, max(result.z, uForce.z)), touched);
}`,

	/** Strengthens small whirls, so the liquid curls instead of smearing. */
	swirl: `uniform float uSwirl;
float curl(float x, float y) { return at(x + 1.0, y).y - at(x - 1.0, y).y - at(x, y + 1.0).x + at(x, y - 1.0).x; }
void main() {
	vec2 slope = vec2(abs(curl(0.0, 1.0)) - abs(curl(0.0, -1.0)), abs(curl(-1.0, 0.0)) - abs(curl(1.0, 0.0)));
	slope /= length(slope) + 0.001;
	result = vec4(clamp(at(0.0, 0.0) + slope * curl(0.0, 0.0) * uSwirl * uStep, -3000.0, 3000.0), 0.0, 1.0);
}`,

	/** Liquid can't be squeezed: these three steps find where it piles up, and push it aside. */
	squeeze: `void main() { result = vec4(0.5 * (at(1.0, 0.0).x - at(-1.0, 0.0).x + at(0.0, 1.0).y - at(0.0, -1.0).y), 0.0, 0.0, 1.0); }`,
	pressure: `void main() {
	result = vec4(0.25 * (at(1.0, 0.0).x + at(-1.0, 0.0).x + at(0.0, 1.0).x + at(0.0, -1.0).x - texture(uOther, vUv).x), 0.0, 0.0, 1.0);
}`,
	release: `float p(float x, float y) { return texture(uOther, vUv + vec2(x, y) * uCell).x; }
void main() { result = vec4(at(0.0, 0.0) - 0.5 * vec2(p(1.0, 0.0) - p(-1.0, 0.0), p(0.0, 1.0) - p(0.0, -1.0)), 0.0, 1.0); }`,
}

/** A real liquid the size of the page. The cursor stirs it, and leaves a trace that drifts away. */
export function createFluid(gl: OGLRenderingContext) {
	const { renderer } = gl
	gl.getExtension('EXT_color_buffer_float')
	gl.getExtension('OES_texture_float_linear')
	const { HALF_FLOAT, RGBA16F } = gl as unknown as WebGL2RenderingContext

	const target = () => new RenderTarget(gl, { width: 1, height: 1, type: HALF_FLOAT, internalFormat: RGBA16F, depth: false })
	/** Two pictures: read the last moment, write the next one, swap. */
	const pair = () => ({ read: target(), write: target() })
	const current = pair()
	const trace = pair()
	const dragged = pair()
	const pressure = pair()
	const squeezed = target()

	const uniforms: Record<string, { value: any }> = {
		uCurrent: { value: null },
		uOther: { value: null },
		uCell: { value: [1, 1] },
		uSize: { value: [1, 1] },
		uStep: { value: 0 },
		uFade: { value: 0 },
		uPath: { value: [0, 0, 0, 0] },
		uForce: { value: [0, 0, 0] },
		uRadius: { value: 1 },
		uSwirl: { value: SWIRL },
	}
	const geometry = new Triangle(gl)
	const meshes = Object.fromEntries(
		Object.entries(shaders).map(([name, body]) => [
			name,
			new Mesh(gl, { geometry, program: new Program(gl, { vertex, fragment: head + body, uniforms, depthTest: false, depthWrite: false }) }),
		]),
	) as unknown as Record<keyof typeof shaders, Mesh>

	function run(name: keyof typeof shaders, to: ReturnType<typeof pair> | RenderTarget, first: RenderTarget, second: RenderTarget) {
		const output = 'read' in to ? to.write : to
		uniforms.uCurrent.value = first.texture
		uniforms.uOther.value = second.texture
		renderer.render({ scene: meshes[name], target: output })
		if ('read' in to) [to.read, to.write] = [to.write, to.read]
	}

	return {
		get current() {
			return current.read.texture
		},
		get trace() {
			return trace.read.texture
		},

		get dragged() {
			return dragged.read.texture
		},

		resize(width: number, height: number) {
			const resizeTo = (cells: number, ...targets: RenderTarget[]) =>
				targets.forEach((one) => one.setSize(Math.round((cells * width) / height), cells))
			const scale = Math.min(1, width / height) // tall phones get the same amount of cells
			const cells = Math.round(CURRENT_CELLS / Math.max(scale, 0.6))
			resizeTo(cells, current.read, current.write, dragged.read, dragged.write, pressure.read, pressure.write, squeezed)
			resizeTo(TRACE_CELLS, trace.read, trace.write)
			uniforms.uCell.value = [1 / current.read.width, 1 / current.read.height]
			uniforms.uSize.value = [width, height]
		},

		/** Moves the liquid on by this many seconds. The path is in pixels, y counts upwards. */
		update(seconds: number, path: number[], radius: number) {
			uniforms.uStep.value = seconds
			const force = [(path[2] - path[0]) / seconds, (path[3] - path[1]) / seconds]
			const speed = Math.hypot(...force)

			if (speed > 1) {
				uniforms.uPath.value = path
				uniforms.uRadius.value = radius
				const limit = Math.min(1, 1800 / speed)
				uniforms.uForce.value = [force[0] * limit, force[1] * limit, 0]
				run('push', current, current.read, current.read)
				uniforms.uForce.value = [0, 0, Math.min(1, speed / 220)]
				uniforms.uRadius.value = radius * 1.15
				run('push', trace, current.read, trace.read)
			}
			run('swirl', current, current.read, current.read)
			run('squeeze', squeezed, current.read, current.read)
			for (let i = 0; i < PRESSURE_ROUNDS; i++) run('pressure', pressure, pressure.read, squeezed)
			run('release', current, current.read, pressure.read)
			uniforms.uFade.value = DRAG_FADE
			run('drag', dragged, current.read, dragged.read)
			uniforms.uFade.value = CURRENT_FADE
			run('carry', current, current.read, current.read)
			uniforms.uFade.value = TRACE_FADE
			run('carry', trace, current.read, trace.read)
		},
	}
}
