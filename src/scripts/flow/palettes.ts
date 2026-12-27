/**
 * The colours of the title page.
 * brush = four shades of the main colour. They lie below the whole page, and the brush uncovers them.
 *         Texts turn white on them, so they shouldn't be too light.
 * mix = three colours that swirl through the main colour inside the tiles, like paint on a palette.
 *       Opposite colours turn grey where they meet (lime on purple), neighbours stay clean.
 * muted = true when the colours are calm already. The tiles then show one plain gradient of brush[0] and the mix colours.
 *         The colours of the others are toned down until ripples wake them.
 */
export type Palette = { name: string; brush: string[]; mix: string[]; muted?: boolean }

export const palettes: Palette[] = [
	{ name: 'Tangerine', brush: ['#fb6a10', '#ff8214', '#f4541c', '#fb8614'], mix: ['#ffd84f', '#ff4f7d', '#ffb3a0'] },
	{ name: 'Electric', brush: ['#6f6ae8', '#5490ff', '#7a62e6', '#8b86ee'], mix: ['#7df0d0', '#bc94ff', '#f0edfa'] },
	{ name: 'Reef', brush: ['#0f93ba', '#16a2c8', '#0b82ab', '#1fa9b8'], mix: ['#b9c43c', '#8ad69e', '#e4ee6a'] },
	{ name: 'Lilac', brush: ['#9a6bf2', '#a97df8', '#8a5fe6', '#b48cff'], mix: ['#ffc46b', '#fb8f3a', '#f3e6ff'] },
	{ name: 'Meadow', brush: ['#2f9f68', '#46ad72', '#258f68', '#5cb878'], mix: ['#d5ea3e', '#16a2c8', '#c9f2d0'] },
	{ name: 'Original', brush: ['#8b8194', '#8c90a2', '#a88a80', '#b39c78'], mix: ['#a9b4c2', '#b8948a', '#c9ad82'], muted: true },
]
