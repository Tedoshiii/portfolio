precision highp float;

uniform float uTime;
uniform vec2 uSize;           // tile size in pixels
uniform vec4 uWet;            // the area that reacts to the cursor: left, bottom, right, top
uniform int uMaterial;        // which material the paint lies on, see below
uniform float uDensity;       // canvas pixels per CSS pixel
uniform sampler2D uWater;     // the water surface, see wake.frag
uniform sampler2D uStir;      // how far the colours were carried, see stir.frag
uniform vec3 uSand;
uniform vec3 uRose;
uniform vec3 uMauve;
uniform vec3 uMist;

varying vec2 vUv;

// The materials. Keep the order equal to MATERIALS in paint.ts. All sizes are in CSS pixels
#define LIQUID 0
#define PIXELS 1
#define CANVAS 2

// Pixels: the size of one, and how visible the lines between them are
#define PIXELS_SIZE 5.0
#define PIXELS_STRENGTH 0.07

// Canvas: how fine the hairs of the brush are, how far they drag the colours, how thick the
// paint is, and how dark the edges get
#define BRUSH_HAIRS 20.0
#define BRUSH_DRAG 46.0
#define THICKNESS 0.9
#define DARKNESS 0.6
#define CANVAS_WAVES 0.35 // how high the waves are, compared to the other materials

// The direction the light travels: from the top left to the bottom right
const vec2 LIGHT = vec2(0.7, -0.7);

float wet; // 1 where the paint reacts to the cursor, 0 where it stays calm
float waves = 1.0; // how high the waves are
float shine = 1.0; // 1 is glossy, 0 is matte: no reflections and no clear steps of colour

// Bends the position a few times, so straight bands turn into liquid swirls
vec2 flow(vec2 p, float t) {
	for (float i = 1.0; i < 4.0; i++) {
		p.x += 0.4 / i * sin(i * 1.3 * p.y + t + i * 1.3);
		p.y += 0.4 / i * cos(i * 1.1 * p.x + t * 0.8 + i * 2.1);
	}
	return p;
}

// x = height of the water, y = height of the waves alone, without slow, wide changes
vec2 heightAt(vec2 position) {
	vec4 water = texture2D(uWater, position);
	return vec2(water.x, water.x - water.z) * wet * waves;
}

// How much higher waves on the side of the light keep the light away, from 0 to 1.
// Looks towards the light in a few steps: the further away, the higher a wave must be
float shadowAt(vec2 position, float height) {
	float shadow = 0.0;
	for (float i = 1.0; i < 5.0; i++) {
		float away = i * 7.0; // pixels
		float above = heightAt(position - LIGHT * away / uSize).x - height;
		shadow = max(shadow, smoothstep(0.0, 0.7, above - away * 0.012));
	}
	return shadow;
}

// The gradient at a bent position
vec3 paint(vec2 p) {
	vec3 color = mix(uMauve, uMist, smoothstep(-1.0, 1.0, sin(p.x * 1.3 - p.y + uTime * 0.3)));
	color = mix(color, uRose, smoothstep(-0.3, 1.1, sin(p.y * 1.4 + p.x * 0.6 + 0.5 - uTime * 0.25)) * 0.85);
	return mix(color, uSand, smoothstep(-0.1, 1.2, sin(p.x * 1.1 + p.y * 0.7 + 2.4 + uTime * 0.2)) * 0.9);
}

// Makes colours richer (above 1) or greyer (below 1)
vec3 saturate(vec3 color, float amount) {
	return mix(vec3(dot(color, vec3(0.3, 0.6, 0.1))), color, amount);
}

// A random number from 0 to 1 that is always the same for the same position
float random(vec2 position) {
	return fract(sin(dot(position, vec2(12.9898, 78.233))) * 43758.5453);
}

// The finished liquid at one position: colour, light and shadow
vec3 liquid(vec2 position) {
	// Compare the height with the neighbours: how steep is the water here, and how curved?
	vec2 near = 4.0 / uSize;
	vec2 here = heightAt(position);
	vec2 left = heightAt(position - vec2(near.x, 0.0));
	vec2 right = heightAt(position + vec2(near.x, 0.0));
	vec2 below = heightAt(position - vec2(0.0, near.y));
	vec2 above = heightAt(position + vec2(0.0, near.y));
	float height = here.x;
	vec2 slope = vec2(right.x - left.x, above.x - below.x);
	float crest = 4.0 * height - left.x - right.x - below.x - above.x;

	// Bands: the wave height in clear steps, from -3 to 3, with smooth edges
	float steepness = length(vec2(right.y - left.y, above.y - below.y)) / 8.0;
	float steps = here.y / 0.12 + 0.5;
	float band = floor(steps) - 1.0 + clamp(fract(steps) * 0.12 / max(steepness, 0.0005), 0.0, 1.0);
	band = clamp(band, -3.0, 3.0) * shine;

	// Look up the colour where this paint came from. The waves bend it a little more
	vec2 pulled = texture2D(uStir, position).zw * wet;
	float zoom = 1.1 / min(uSize.x, uSize.y);
	vec2 start = ((position - 0.5) * uSize - pulled) * zoom;
	vec2 bend = slope * zoom;

	// How far the surface leans, from 0 (flat) to 1, and how much it faces the light
	vec2 lean = slope * 3.0 / sqrt(1.0 + dot(slope, slope) * 9.0);
	float tilt = length(lean);
	float facing = dot(lean, LIGHT);

	// Clear steps of colour inside the waves
	vec3 color = paint(flow(start - bend * 50.0, uTime) + height * vec2(0.2, -0.14) + band * vec2(0.22, -0.16));
	color *= 1.0 + band * 0.04;

	// Rich colour, deep on the dark side
	vec3 deep = saturate(color * color * 0.95, 2.2);
	color = saturate(color, 1.0 + tilt * 1.1);
	color = mix(color, deep, smoothstep(0.1, 0.5, -facing) * 0.7);

	// Depth: rounded shading, darker valleys, and soft shadows behind the waves
	color *= 1.0 + facing * 0.15;
	color *= 1.0 + 0.08 * clamp(here.y / 0.5, -1.0, 0.5);
	color = mix(color, deep * 0.85, shadowAt(position, height) * 0.11);

	// A gentle glow on the crests
	color += color * smoothstep(0.015, 0.22, crest) * 0.2 * shine;

	// The lamps: a bright reflection that fades out over the curve, with a soft halo around it
	float halo = smoothstep(0.05, 0.36, facing) * (1.0 - smoothstep(0.5, 0.85, facing));
	float core = smoothstep(0.31, 0.38, facing) * (1.0 - smoothstep(0.47, 0.62, facing));
	float rim = smoothstep(0.58, 0.8, -facing) * 0.3;
	color = mix(color, vec3(1.0, 0.99, 0.97), clamp(halo * 0.33 + core * 0.42 + rim, 0.0, 0.95) * shine);
	return clamp(color, 0.0, 1.0);
}

// A screen: every pixel has one colour, so the waves light them up one by one
vec3 pixels() {
	float size = floor(PIXELS_SIZE * uDensity + 0.5); // whole pixels, so the pattern is even
	vec2 cell = floor(gl_FragCoord.xy / size);
	vec2 toMiddle = ((cell + 0.5) * size - gl_FragCoord.xy) / uDensity;

	vec2 line = step(mod(gl_FragCoord.xy, size), vec2(1.0));
	float light = (random(cell) - 0.5) * 0.5 - max(line.x, line.y);
	return liquid(vUv + toMiddle / uSize) * (1.0 + light * PIXELS_STRENGTH);
}

// Random, but smooth: soft hills between 0 and 1
float hills(vec2 position) {
	vec2 id = floor(position);
	vec2 part = smoothstep(0.0, 1.0, position - id);
	return mix(
		mix(random(id), random(id + vec2(1.0, 0.0)), part.x),
		mix(random(id + vec2(0.0, 1.0)), random(id + vec2(1.0, 1.0)), part.x),
		part.y
	);
}

// Brushed paint: long, thin hills that follow the flow. They stick to the paint, so the cursor
// drags them along with the colours.
// x = broad strokes, y = the hairs of the brush
vec2 brushed(vec2 pixel) {
	vec2 pulled = texture2D(uStir, pixel / uSize).zw;
	vec2 p = flow((pixel - 0.5 * uSize - pulled) * 1.1 / min(uSize.x, uSize.y), uTime);
	return vec2(
		hills(p * vec2(5.0, 1.2) + 7.0),
		hills(p * vec2(BRUSH_HAIRS, 2.0)) * 0.6 + hills(p * vec2(BRUSH_HAIRS * 2.1, 3.0)) * 0.4
	);
}

// An oil painting, out of the dark into a glow. It is matte: shiny waves would
// hide the brushwork
vec3 painting() {
	vec2 pixel = vUv * uSize;
	vec2 brush = brushed(pixel);
	waves = CANVAS_WAVES;
	shine = 0.0;

	// The brush drags the colours along, so they meet in streaks
	float drag = (brush.x + brush.y * 0.5 - 0.75) * BRUSH_DRAG;
	vec3 color = liquid(vUv + vec2(0.4, 1.0) * drag / uSize);

	// The painting glows in the middle and sinks into the dark towards its edges
	float away = length((vUv - vec2(0.55, 0.6)) * vec2(1.4, 1.2)) + (brush.x - 0.5) * 0.45;
	float glow = 1.0 - smoothstep(0.15, 0.8, away);
	vec3 dark = saturate(color * color, 1.4) * (1.0 - DARKNESS * 0.5);
	color = mix(mix(color, dark, DARKNESS * 1.4), color * 1.1 + uSand * 0.06, glow);

	// Thick paint: the hills are lit from the top left
	vec2 behind = brushed(pixel - LIGHT * 2.0);
	float relief = (brush.y - behind.y) + (brush.x - behind.x) * 0.5;
	color *= 1.0 + clamp(relief * THICKNESS, -0.28, 0.24);
	return color;
}

void main() {
	vec2 inside = step(uWet.xy, vUv) * step(vUv, uWet.zw);
	wet = inside.x * inside.y;

	// The borders are always plain liquid, only the part that reacts to the cursor has a material
	vec3 color;
	if (wet < 0.5 || uMaterial == LIQUID) color = liquid(vUv);
	else if (uMaterial == PIXELS) color = pixels();
	else color = painting();

	// A touch of noise hides visible steps between similar colours
	color += (random(gl_FragCoord.xy) - 0.5) / 128.0;

	gl_FragColor = vec4(color, 1.0);
}
