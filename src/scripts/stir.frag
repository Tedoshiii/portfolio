precision highp float;

// How the water carries the colours. Every pixel stores four numbers:
// xy = how fast the paint moves here, zw = how far the paint here has been carried, both in pixels
uniform sampler2D uStir;
uniform sampler2D uWater; // the water surface, see wake.frag
uniform vec2 uSize;
uniform vec2 uTexel;
uniform vec4 uPath;       // where the cursor went in this step
uniform float uStirWidth;
uniform float uWaveSpeed; // pixels per step
uniform bool uThick;      // thick paint sticks to the cursor, thin paint swirls around it

varying vec2 vUv;

void main() {
	// Paint arriving here comes from a little further back, and brings its history along
	vec2 speed = texture2D(uStir, vUv).xy;
	vec2 origin = vUv - speed / uSize;
	vec4 state = texture2D(uStir, origin);

	// Blend with the neighbours, so colours that meet melt together instead of tearing
	vec4 around = 0.25 * (
		texture2D(uStir, origin + vec2(uTexel.x, 0.0)) + texture2D(uStir, origin - vec2(uTexel.x, 0.0)) +
		texture2D(uStir, origin + vec2(0.0, uTexel.y)) + texture2D(uStir, origin - vec2(0.0, uTexel.y))
	);
	state = mix(state, around, 0.6);
	state.zw += speed;

	// Paint slides down the slopes of the waves. Slow waves pass for longer, so they push less
	vec2 slope = vec2(
		texture2D(uWater, vUv + vec2(uTexel.x, 0.0)).x - texture2D(uWater, vUv - vec2(uTexel.x, 0.0)).x,
		texture2D(uWater, vUv + vec2(0.0, uTexel.y)).x - texture2D(uWater, vUv - vec2(0.0, uTexel.y)).x
	);
	state.xy -= slope * uWaveSpeed * 0.16;

	// The cursor pushes paint forwards, and it curls back on both sides
	vec2 path = uPath.zw - uPath.xy;
	float moved = length(path);
	if (moved > 0.01 && uThick) {
		vec2 from = vUv * uSize - uPath.xy;
		float along = clamp(dot(from, path) / (moved * moved), 0.0, 1.0);
		float away = length(from - path * along) / uStirWidth;
		state.xy = mix(state.xy, path * 0.6, exp(-away * away * 5.0));
	} else if (moved > 0.01) {
		vec2 forward = path / moved;
		vec2 sideways = vec2(-forward.y, forward.x);
		vec2 from = (vUv * uSize - uPath.zw) / uStirWidth;
		float along = dot(from, forward);
		float side = dot(from, sideways);
		vec2 curl = forward * (1.0 - 2.0 * side * side) + sideways * 2.0 * along * side;
		state.xy += curl * exp(-dot(from, from)) * min(moved, 14.0) * 0.035;
	}

	state.xy *= uThick ? 0.8 : 0.97; // the paint slows down
	state.zw *= uThick ? 0.9985 : 0.998; // and the gradient slowly finds its shape again

	gl_FragColor = state;
}
