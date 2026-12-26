precision highp float;

uniform float uTime;
uniform vec2 uSize;            // tile size in pixels
uniform sampler2D uWater;     // the water surface, see wake.frag
uniform sampler2D uStir;      // how far the colours were carried, see stir.frag
uniform vec3 uSand;
uniform vec3 uRose;
uniform vec3 uMauve;
uniform vec3 uMist;

varying vec2 vUv;

// Bends the position a few times, so straight bands turn into liquid swirls
vec2 flow(vec2 p, float t) {
	for (float i = 1.0; i < 4.0; i++) {
		p.x += 0.4 / i * sin(i * 1.3 * p.y + t + i * 1.3);
		p.y += 0.4 / i * cos(i * 1.1 * p.x + t * 0.8 + i * 2.1);
	}
	return p;
}

void main() {
	// Compare the height with the neighbours: how steep is the water here, and how curved?
	vec2 near = 4.0 / uSize;
	float height = texture2D(uWater, vUv).x;
	float left = texture2D(uWater, vUv - vec2(near.x, 0.0)).x;
	float right = texture2D(uWater, vUv + vec2(near.x, 0.0)).x;
	float below = texture2D(uWater, vUv - vec2(0.0, near.y)).x;
	float above = texture2D(uWater, vUv + vec2(0.0, near.y)).x;
	vec2 slope = vec2(right - left, above - below);
	float crest = 4.0 * height - left - right - below - above;

	// Look up the colour where this paint came from. The waves bend it a little more
	vec2 pulled = texture2D(uStir, vUv).zw + slope * 45.0;
	float shortest = min(uSize.x, uSize.y);
	vec2 p = ((vUv - 0.5) * uSize - pulled) / shortest * 1.1;
	p = flow(p, uTime);

	// High and low water show slightly different colours, so every wave is tinted
	p += height * vec2(0.4, -0.28);

	// Mix the four colours, depending on where the bent position lands
	vec3 color = mix(uMauve, uMist, smoothstep(-1.0, 1.0, sin(p.x * 1.3 - p.y + uTime * 0.3)));
	color = mix(color, uRose, smoothstep(-0.3, 1.1, sin(p.y * 1.4 + p.x * 0.6 + 0.5 - uTime * 0.25)) * 0.85);
	color = mix(color, uSand, smoothstep(-0.1, 1.2, sin(p.x * 1.1 + p.y * 0.7 + 2.4 + uTime * 0.2)) * 0.9);

	// Soft light from the top left. Crests glow in the colour of the paint itself
	color += dot(slope, vec2(0.7, -0.7)) * 0.23;
	color += color * smoothstep(0.015, 0.22, crest) * 0.3;

	// A touch of noise hides visible steps between similar colours
	float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
	color += (noise - 0.5) / 128.0;

	gl_FragColor = vec4(color, 1.0);
}
