#version 300 es
precision highp float;

// Draws the whole page: a calm page without colour, and the same page in paint below it.
// See stage.ts for where the values come from

// How much colour is left in the blocks before you hover (0 = grey, 1 = full colour),
// and how far the paint in the frame runs ahead of the blocks, in pixels
#define FADED_COLOR 0.10
#define BLOCKS_LATER 130.0
// How large the colours of the paint are, in pixels
#define PAINT_SIZE 300.0
// How deep the paint is (0 = black, 1 = exactly the colours in palettes.ts)
#define PAINT_SHADE 0.97
// The other colours in the blocks: how large their swirls are, in pixels
#define MIX_SIZE 210.0
// The glass: how much deeper the frames and how much lighter blocks and lines are than the paint,
// and how much a tile bends it
#define FRAME_DEPTH 0.45
#define BLOCK_GLASS 0.50
#define LINE_GLASS 0.38
#define GLASS_BEND 0.08
// How much the other tiles and their names fade while one is chosen (0 = off)
#define DIM 0.6
#define NAME_DIM 0.6
// How dark the shadows below the tiles are (0 = off)
#define SHADOW 0.22

#define INK vec3(0.075) // the black of the texts and lines
#define LETTER_STEP 8.0 // keep equal to map.ts

// The parts of the map
#define NAME vec3(1.0, 0.0, 0.0)
#define FRAME vec3(0.0, 1.0, 0.0)
#define OPENING vec3(0.0, 0.0, 1.0)

uniform sampler2D uCurrent; // how fast the liquid moves here, in pixels per second
uniform sampler2D uTrace;   // z = where the cursor has been lately
uniform sampler2D uShapes;  // the map of the page, see map.ts
uniform sampler2D uDetails;
uniform sampler2D uTexts;
uniform vec4 uLines[6]; // the texts of the links, first the menu, then the categories: left, top, right, bottom
uniform float uTurns[6]; // how far their letters have turned over, 0 to 1
uniform vec2 uSize; // page size in pixels
uniform float uTime;
uniform vec4 uTiles[3]; // left, top, right, bottom
uniform vec3 uHover;  // for each tile: 0 to 1
uniform vec2 uCursor;
uniform float uIntro; // 0 to 1
uniform vec3 uBrush[4]; // the colours, see palettes.ts
uniform vec3 uMix[3];

in vec2 vUv;
out vec4 result;

vec3 inked = vec3(0.0); // where the brush has uncovered the paint. pageAt() fills it in for the texts

float hoverOf(int tile) {
	return tile == 0 ? uHover.x : tile == 1 ? uHover.y : uHover.z;
}

// How much another tile is chosen instead of this one
float dimOf(int tile) {
	float others = tile == 0 ? max(uHover.y, uHover.z) : tile == 1 ? max(uHover.x, uHover.z) : max(uHover.x, uHover.y);
	return others * (1.0 - hoverOf(tile));
}

float random(vec2 p) {
	return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

// Smooth random hills, from 0 to 1
float hills(vec2 p) {
	vec2 id = floor(p);
	vec2 part = smoothstep(0.0, 1.0, p - id);
	return mix(
		mix(random(id), random(id + vec2(1.0, 0.0)), part.x),
		mix(random(id + vec2(0.0, 1.0)), random(id + vec2(1.0, 1.0)), part.x),
		part.y
	);
}

// Bends straight bands into liquid swirls
vec2 flow(vec2 p, float t) {
	for (float i = 1.0; i < 4.0; i++) {
		p.x += 0.4 / i * sin(i * 1.3 * p.y + t + i * 1.3);
		p.y += 0.4 / i * cos(i * 1.1 * p.x + t * 0.8 + i * 2.1);
	}
	return p;
}

// Four colours that melt into each other
vec3 blend(vec2 p, float t, vec3 a, vec3 b, vec3 c, vec3 d) {
	p = flow(p, t);
	vec3 color = mix(a, b, smoothstep(-1.0, 1.0, sin(p.x * 1.3 - p.y + t * 0.3)));
	color = mix(color, c, smoothstep(-0.3, 1.1, sin(p.y * 1.4 + p.x * 0.6 + 0.5 - t * 0.25)) * 0.9);
	return mix(color, d, smoothstep(-0.1, 1.2, sin(p.x * 1.1 + p.y * 0.7 + 2.4 + t * 0.2)) * 0.95);
}

// Distance to a tile, negative inside
float distanceTo(vec2 pixel, vec4 tile) {
	vec2 q = abs(pixel - (tile.xy + tile.zw) * 0.5) - (tile.zw - tile.xy) * 0.5;
	return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

// The main colour at a position on the page
vec3 paintAt(vec2 pixel) {
	return blend(pixel / PAINT_SIZE, uTime * 0.6, uBrush[0], uBrush[1], uBrush[2], uBrush[3]) * PAINT_SHADE;
}

// Other colours swirl through the main one, like paint that isn't fully mixed yet.
// The amount goes from 0 (only the main colour) to 1
vec3 mixedPaint(vec2 pixel, float amount) {
	float t = uTime * 0.45;
	vec2 p = flow(pixel / MIX_SIZE, t);
	p += 0.35 * flow(p.yx * 1.7 + 3.0, -t * 0.7);
	// Fine strands, as if a brush had pulled the colours along
	float strands = (hills(p * vec2(1.4, 7.0)) - 0.5) * 0.55;
	vec3 color = paintAt(pixel);
	color = mix(color, uMix[0], smoothstep(0.42, 1.05, sin(p.x * 1.5 + p.y * 0.6 + strands)) * amount);
	color = mix(color, uMix[1], smoothstep(0.52, 1.05, sin(p.y * 1.7 - p.x * 0.5 + 2.1 + strands)) * amount * 0.9);
	return mix(color, uMix[2], smoothstep(0.62, 1.05, sin((p.x + p.y) * 1.3 + 4.2 - strands)) * amount * 0.85);
}

// The soft shadow of a tile, from 0 to 1
float shadowOf(vec2 pixel, vec4 tile, float blur) {
	vec2 sides = smoothstep(-blur, blur, pixel - tile.xy) * smoothstep(-blur, blur, tile.zw - pixel);
	return sides.x * sides.y;
}

// A map position from page pixels
vec2 toMap(vec2 pixel) {
	return vec2(pixel.x, uSize.y - pixel.y) / uSize;
}

// Red, green and blue each look at a slightly different place, like light through thick glass
vec3 split(vec2 pixel, vec2 offset, vec3 part) {
	return vec3(
		dot(texture(uShapes, toMap(pixel + offset)).rgb, part),
		dot(texture(uShapes, toMap(pixel)).rgb, part),
		dot(texture(uShapes, toMap(pixel - offset)).rgb, part)
	);
}

// The higher of two values, but they melt together where they are close
float melt(float a, float b) {
	float near = max(0.18 - abs(a - b), 0.0) / 0.18;
	return max(a, b) + near * near * 0.045;
}

// Distance to a line between two points
float segment(vec2 p, vec2 a, vec2 b) {
	return length(p - a - (b - a) * clamp(dot(p - a, b - a) / dot(b - a, b - a), 0.0, 1.0));
}

// The small texts, from 0 to 1. They never bend, so you can always read them
float textAt(vec2 pixel) {
	float text = texture(uTexts, toMap(pixel)).r;
	for (int i = 0; i < 6; i++) {
		vec4 line = uLines[i];
		if (pixel.y < line.y || pixel.y > line.w) continue;
		float height = line.w - line.y;
		bool category = i > 2;
		// The name of a category slides aside, and makes room for an arrow
		float aside = category ? smoothstep(0.0, 0.8, uTurns[i]) : 0.0;
		vec2 p = pixel + vec2(aside * floor(height * 1.1), 0.0); // whole pixels, so it stays sharp
		if (p.x < line.x || pixel.x > line.z + 1.0) continue;
		text = 0.0;
		if (p.x < line.z) {
			// Every letter turns over to a copy of itself, one after the other
			float letter = texture(uTexts, toMap(vec2(p.x, line.y + height * 0.5))).g * 255.0 / LETTER_STEP;
			float turned = smoothstep(0.0, 0.55, uTurns[i] - letter * 0.018);
			p.y = line.y + mod(p.y - line.y + turned * height, height);
			text = texture(uTexts, toMap(p)).r;
		}
		if (category) {
			vec2 tip = vec2(line.z - 1.0 - (1.0 - aside) * height * 0.5, line.y + height * 0.52);
			float size = height * 0.22;
			float arrow = min(segment(pixel, tip, tip - vec2(height * 0.66, 0.0)), min(segment(pixel, tip, tip - vec2(size, size)), segment(pixel, tip, tip - vec2(size, -size))));
			text = max(text, (1.0 - smoothstep(0.3, 1.3, arrow)) * smoothstep(0.4, 1.0, aside));
			text *= 1.0 - NAME_DIM * dimOf(i - 3) * (1.0 - inked.g); // on paint it stays fully white
		}
	}
	return text;
}

// The page and the paint below it. The cursor is the brush that
// brings the paint up. Where it reaches a tile, the paint bleeds in and fills it
vec3 pageAt(vec2 pixel, vec2 speed, float trace) {
	int tile = 0;
	for (int i = 1; i < 3; i++) {
		if (distanceTo(pixel, uTiles[i]) < distanceTo(pixel, uTiles[tile])) tile = i;
	}
	float waves = hills(pixel / 46.0 + uTime * 0.35) - 0.5;
	float swell = hills(pixel / 130.0 - uTime * 0.25) - 0.5;

	// How far the paint has come: the brushstroke, and the flood that spreads from it through a tile.
	// The flood reaches the blocks a little later than the frame
	vec4 here = texture(uShapes, toMap(pixel));
	float hover = hoverOf(tile);
	float flood = hover * length(uSize) * 0.75 - length(pixel - uCursor) + waves * 70.0 + swell * 170.0 - here.b * BLOCKS_LATER;
	float flooded = smoothstep(-60.0, 60.0, flood) * smoothstep(0.0, 0.05, hover);
	float filled = flooded * clamp(here.g + here.b, 0.0, 1.0);
	float torn = trace + waves * 0.10;
	float depth = melt(torn, filled);
	vec3 open = smoothstep(vec3(0.262, 0.275, 0.288), vec3(0.292, 0.305, 0.318), vec3(depth));

	// Under the brush things bend, on the surface they stay in place. The tiles only sway softly,
	// so their straight lines never break
	float under = smoothstep(0.275, 0.45, torn);
	float inside = smoothstep(16.0, -10.0, distanceTo(pixel, uTiles[tile]));
	vec2 bend = (speed * 0.045 + vec2(waves, 0.0) * 12.0) * under;
	vec2 sway = speed * 0.016 * smoothstep(0.1, 0.9, trace);
	vec2 bent = pixel - mix(bend, sway, inside);
	vec2 fringe = (speed * 0.010 + vec2(1.4, 0.0)) * under * 0.5;
	vec3 name = split(bent, fringe, NAME);
	vec3 frame = split(bent, fringe * 0.4, FRAME);
	vec3 block = split(bent, fringe * 0.4, OPENING);
	vec4 detail = texture(uDetails, toMap(bent));
	float shade = detail.g - 0.5;

	// The paint, see palettes.ts: one large gradient below the whole page.
	// A tile bends it a little towards its middle, like thick glass
	vec2 middle = (uTiles[tile].xy + uTiles[tile].zw) * 0.5;
	vec2 place = bent - speed * 0.05;
	vec3 paint = paintAt(place);
	// It first fills with the colour of the brush, then the other colours start to mix in
	float mixing = max(smoothstep(20.0, 520.0, flood + here.b * BLOCKS_LATER) * hover, 0.55 * smoothstep(0.28, 0.75, torn));
	vec3 behindGlass = mixedPaint(mix(place - speed * 0.06, middle, GLASS_BEND), mix(0.5, 1.0, mixing));

	// The surface: paper, white frames, and blocks with hardly any colour left
	float tone = dot(behindGlass, vec3(0.35, 0.5, 0.15));
	// Soft shadows on the paper below the tiles. They grow when a tile lifts off
	float light = 1.0;
	for (int i = 0; i < 3; i++) {
		float lift = hoverOf(i);
		light *= 1.0 - shadowOf(pixel - vec2(0.0, 6.0 + 9.0 * lift), uTiles[i], 13.0 + 13.0 * lift) * SHADOW * (0.5 + lift);
	}
	vec3 surface = mix(vec3(0.925, 0.925, 0.918) * light, vec3(1.0 + min(shade, 0.0) * 0.8), frame);
	surface = mix(surface, mix(vec3(mix(0.66, 1.0, tone)), behindGlass, FADED_COLOR), block);
	// The outlines disappear where the paint has arrived, so no black edge stays behind
	float outline = detail.r * (1.0 - smoothstep(0.2, 0.35, flooded));
	surface = mix(surface, INK, max(name, vec3(outline)));
	// While another tile is chosen, this one steps back
	surface = mix(surface, vec3(0.88), max(max(frame, block), vec3(outline)) * dimOf(tile) * DIM);
	surface *= 1.0 - 0.12 * smoothstep(0.14, 0.28, depth);

	// Below: the paint itself. Frames and blocks are sheets of clear glass on top of it, so they are
	// lighter, most of all at the top left, where the light comes from
	vec2 across = clamp((bent - uTiles[tile].xy) / (uTiles[tile].zw - uTiles[tile].xy), 0.0, 1.0);
	float sheen = 1.25 - 0.5 * (across.x + across.y) * 0.5 - 0.25 * smoothstep(0.0, 1.0, across.y);
	// Frame, blocks and lines all show the same mixed paint, so its colours run on from one to the next
	vec3 below = mix(paint, mix(behindGlass, behindGlass * behindGlass, FRAME_DEPTH) * (1.0 + shade * 0.5), frame);
	below = mix(below, mix(behindGlass, vec3(1.0), BLOCK_GLASS * sheen), block);
	below = mix(below, mix(behindGlass, vec3(1.0), LINE_GLASS), detail.r);
	below = mix(below, vec3(1.0, 0.99, 0.97), name);
	inked = open;
	return mix(surface, below, open);
}

void main() {
	vec2 pixel = vec2(vUv.x, 1.0 - vUv.y) * uSize;
	// The average of a few places: large, soft movements instead of ragged ones
	vec2 speed = vec2(0.0);
	for (float x = -1.0; x < 2.0; x++) {
		for (float y = -1.0; y < 2.0; y++) speed += texture(uCurrent, vUv + vec2(x, y) * 11.0 / uSize).xy;
	}
	speed *= vec2(1.0, -1.0) / 9.0;
	float trace = texture(uTrace, vUv).z;

	// The start: the page rises out of moving water
	float calm = 1.0 - uIntro;
	if (calm > 0.0) {
		vec2 swirl = vec2(hills(pixel / 150.0 + uTime * 0.5), hills(pixel / 150.0 + 40.0 - uTime * 0.5)) - 0.5;
		speed += swirl * calm * calm * 3800.0;
	}

	vec3 color = pageAt(pixel, speed, trace);
	// The small texts: black on paper, white on paint
	color = mix(color, mix(INK, vec3(1.0), inked), textAt(pixel) * smoothstep(0.5, 0.95, uIntro));

	// A little grain
	color += (random(gl_FragCoord.xy + fract(uTime)) - 0.5) * 0.022;
	result = vec4(color, 1.0);
}
