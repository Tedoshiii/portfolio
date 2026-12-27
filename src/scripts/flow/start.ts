import gsap from 'gsap'
import { palettes } from './palettes'
import { createStage } from './stage'

/** Starts the title page: the liquid and the colour buttons. */
export async function startFlow() {
	const page = document.querySelector<HTMLElement>('[data-flow]')!
	const buttons = page.querySelectorAll<HTMLButtonElement>('[data-dye]')
	let palette = palettes[0]
	let stage: Awaited<ReturnType<typeof createStage>> | undefined

	/** Changes the colours. */
	function dye(next: number) {
		palette = palettes[next]
		buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === next)))
		stage?.dye(palette)
		// The still page mixes its gradient from these, see Gradient.astro
		const colours = [palette.brush[0], ...palette.mix]
		;['mauve', 'mist', 'rose', 'sand'].forEach((name, i) => page.style.setProperty(`--paint-${name}`, colours[i]))
	}
	dye(0)
	buttons.forEach((button, i) => button.addEventListener('click', () => dye(i)))

	const waves = page.querySelector<HTMLButtonElement>('[data-waves]')!
	waves.addEventListener('click', () => {
		const on = waves.getAttribute('aria-pressed') !== 'true'
		waves.setAttribute('aria-pressed', String(on))
		stage?.wave(on)
	})

	// Visitors who turned off animations keep the still page
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

	// Hide the texts until the liquid draws them, so they don't flash up
	const texts = page.querySelectorAll('[data-copy], [data-name]')
	gsap.set(texts, { opacity: 0 })
	try {
		stage = await createStage(page, page.querySelector('[data-stage]')!, palette)
	} catch (error) {
		console.warn('The liquid page is not available, showing the still one.', error)
	}
	gsap.set(texts, { clearProps: 'opacity' })
}
