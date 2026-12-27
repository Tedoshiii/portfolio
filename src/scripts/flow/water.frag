#version 300 es
precision highp float;

// How many drops can fall at once. Keep equal to DROPS in water.ts
#define DROPS 4

// Merging: how busy the water must be before small shapes start to melt together,
// when that reaches full strength, and how strong it is (0 = off, at most 0.4)
#define CALM 0.002
#define BUSY 0.005
#define MERGE 0.4

// One small step of the water. Every pixel stores four numbers:
// x = height of the surface, y = how fast it rises or sinks,
// z = the average height lately. look.frag measures the waves from there,
// w = how busy the water has been lately
uniform sampler2D uState;
uniform vec2 uSize;   // page size in pixels
uniform vec2 uTexel;  // size of one cell
uniform vec4 uPath;   // where the cursor went in this step: from x, y to x, y
uniform float uWidth; // width of the wake
uniform vec4 uDrops[DROPS]; // circular ripples: x, y, radius, strength
uniform vec4 uSurge;  // a rolling wave: x, y, and its direction, longer means stronger
uniform float uSurgeWidth;
uniform float uWaveSpeed; // pixels per step

in vec2 vUv;
out vec4 result;

// Goes smoothly from -0.5 to 0.5
float soften(float x) {
	return 1.0 / (1.0 + exp(-2.4 * x)) - 0.5;
}

// The average of the four neighbours, this many cells away
vec4 nearby(float cells) {
	vec2 x = vec2(uTexel.x * cells, 0.0);
	vec2 y = vec2(0.0, uTexel.y * cells);
	return 0.25 * (
		texture(uState, vUv + x) + texture(uState, vUv - x) +
		texture(uState, vUv + y) + texture(uState, vUv - y)
	);
}

void main() {
	vec4 state = texture(uState, vUv);

	// Every point is pulled towards its neighbours: this makes the waves travel
	vec4 around = nearby(1.0);
	state.y = mix(state.y, around.y, 0.25); // smooths out tiny, jagged waves

	// Where many small waves have been crossing for a while, the liquid gets thicker:
	// it moves together with a wider area, so small shapes melt into bigger ones
	state.w = mix(around.w, abs(around.x - state.x), 0.008);
	float thickness = smoothstep(CALM, BUSY, state.w);
	state.y = mix(state.y, nearby(4.0).y, thickness * MERGE);

	float cells = uWaveSpeed / (uTexel.x * uSize.x); // how many cells a wave travels per step
	state.y += (around.x - state.x) * 4.0 * cells * cells;
	state.y *= 0.985;

	// Open edges: the outermost cells copy the wave that arrives from inside,
	// so it runs out of the page instead of bouncing back. The 0.02 brings the water
	// back to its normal level afterwards
	vec2 inward = step(vUv, uTexel) - step(1.0 - uTexel, vUv);
	if (inward != vec2(0.0)) {
		state.y = (texture(uState, vUv + inward * uTexel).x - state.x * 1.02) * cells;
	}

	state.x = (state.x + state.y) * 0.998;

	vec2 pixel = vUv * uSize;

	// The wake: push the water down along the cursor's path.
	// Neighbouring steps add up exactly, so the trail has no visible joints
	vec2 path = uPath.zw - uPath.xy;
	float moved = length(path);
	if (moved > 0.01) {
		vec2 direction = path / moved;
		vec2 from = (pixel - uPath.xy) / uWidth;
		float along = dot(from, direction);
		float side = dot(from, vec2(-direction.y, direction.x));
		float push = exp(-side * side) * (soften(along) - soften(along - moved / uWidth));
		// Faster strokes push harder. Slow waves pile up, so they get a smaller push
		state.y -= push * uWaveSpeed * (0.15 + 0.15 * min(moved / 8.0, 1.0));
	}

	// A surge is one curved wave that rolls forwards. Lifting the water is not enough:
	// it must also rise in front and sink behind, or it would spread both ways
	float strength = length(uSurge.zw);
	if (strength > 0.0) {
		vec2 forward = uSurge.zw / strength;
		vec2 from = (pixel - uSurge.xy) / uSurgeWidth;
		float side = dot(from, vec2(-forward.y, forward.x)) / 2.5;
		float ahead = dot(from, forward) + side * side; // the sides stay behind, like a bow
		float swell = exp(-ahead * ahead - side * side) * strength;
		state.x += swell;
		state.y += swell * 2.0 * ahead * uWaveSpeed / uSurgeWidth;
	}

	// Drops make rings that spread equally in all directions
	for (int i = 0; i < DROPS; i++) {
		vec2 fromDrop = (pixel - uDrops[i].xy) / uDrops[i].z;
		state.y -= exp(-dot(fromDrop, fromDrop)) * uDrops[i].w * uWaveSpeed;
	}

	state.z = mix(state.z, state.x, 0.03);

	result = clamp(state, -10.0, 10.0);
}
