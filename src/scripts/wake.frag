precision highp float;

// How many drops can fall at once. Keep equal to DROPS in wake.ts
#define DROPS 4

// One small step of the water. Every pixel stores two numbers:
// x = height of the surface, y = how fast it rises or sinks
uniform sampler2D uState;
uniform vec2 uSize;   // tile size in pixels
uniform vec2 uTexel;  // size of one cell
uniform vec4 uPath;   // where the cursor went in this step: from x, y to x, y
uniform float uWidth; // width of the wake
uniform vec4 uDrops[DROPS]; // circular ripples: x, y, radius, strength
uniform vec4 uSurge;  // a rolling wave: x, y, and its direction, longer means stronger
uniform float uSurgeWidth;
uniform float uWaveSpeed; // pixels per step

varying vec2 vUv;

// Goes smoothly from -0.5 to 0.5
float soften(float x) {
	return 1.0 / (1.0 + exp(-2.4 * x)) - 0.5;
}

void main() {
	vec4 state = texture2D(uState, vUv);

	// Every point is pulled towards its neighbours: this makes the waves travel
	vec2 around = 0.25 * (
		texture2D(uState, vUv + vec2(uTexel.x, 0.0)).xy + texture2D(uState, vUv - vec2(uTexel.x, 0.0)).xy +
		texture2D(uState, vUv + vec2(0.0, uTexel.y)).xy + texture2D(uState, vUv - vec2(0.0, uTexel.y)).xy
	);
	state.y = mix(state.y, around.y, 0.25); // smooths out tiny, jagged waves
	state.y += (around.x - state.x) * 1.2;
	state.y *= 0.985;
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
		// Faster strokes push harder
		state.y -= push * (0.16 + 0.16 * min(moved / 8.0, 1.0));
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
		state.y -= exp(-dot(fromDrop, fromDrop)) * uDrops[i].w;
	}

	gl_FragColor = clamp(state, -10.0, 10.0);
}
