import gsap from 'gsap'

/** How long it takes until all letters of a link have turned over, in seconds. */
const TURN = 0.95

/** Calls the function with 1 when a mouse or the keyboard reaches a link, and with 0 when it leaves. */
function onHover(link: HTMLElement, change: (on: number, byKeyboard: boolean) => void) {
	link.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && change(1, false))
	link.addEventListener('pointerleave', () => change(0, false))
	link.addEventListener('focus', () => link.matches(':focus-visible') && change(1, true))
	link.addEventListener('blur', () => change(0, false))
}

/** Keeps track of what is hovered. The values run smoothly from 0 to 1, and the stage draws them. */
export function createLinks(page: HTMLElement, onFocus: (tile: number) => void) {
	/** How far the paint has filled each tile. */
	const tiles = [...page.querySelectorAll<HTMLElement>('[data-tile]')].map((link, index) => {
		const tile = { on: 0 }
		onHover(link, (on, byKeyboard) => {
			if (byKeyboard) onFocus(index)
			gsap.to(tile, { on, duration: on ? 1.4 : 1, ease: 'power2.inOut', overwrite: true })
		})
		return tile
	})
	/** How far the letters of each link have turned over: first the menu, then the categories. */
	const lines = [...page.querySelectorAll<HTMLElement>('[data-line]')].map((text) => {
		const line = { turn: 0 }
		onHover(text.closest('a')!, (turn) => gsap.to(line, { turn, duration: TURN, ease: 'none', overwrite: true }))
		return line
	})
	return { tiles, lines }
}
