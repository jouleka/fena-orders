import { prefersReducedMotion } from './hooks'

/** Whichever draft counter is on screen: the receipt badge on wide screens, the bar on small ones. */
const draftCounter = () =>
  [...document.querySelectorAll<HTMLElement>('[data-draft-target]')].find((node) => node.offsetWidth > 0)

const centre = (node: Element) => {
  const box = node.getBoundingClientRect()
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}

/** Send a small copy of the product photo from its card to the draft counter, which bumps on arrival. */
export function flyToDraft(card: HTMLElement | null) {
  const target = draftCounter()
  const picture = card?.querySelector('.sprite')
  if (!target || !picture || prefersReducedMotion()) return
  const from = centre(picture)
  const to = centre(target)
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const ghost = picture.cloneNode() as HTMLElement
  ghost.className = 'sprite fly-ghost'
  ghost.style.left = from.x - 28 + 'px'
  ghost.style.top = from.y - 28 + 'px'
  document.body.append(ghost)
  const flight = [
    { translate: '0 0', scale: 0.6, opacity: 0 },
    { translate: '0 0', scale: 1, opacity: 1, offset: 0.15 },
    { translate: `${dx * 0.55}px ${dy * 0.45 + Math.min(-40, dy * 0.25 - 60)}px`, scale: 0.8, opacity: 1, offset: 0.6 },
    { translate: `${dx}px ${dy}px`, scale: 0.18, opacity: 0.5 }
  ]
  ghost.animate(flight, { duration: 620, easing: 'cubic-bezier(.4,0,.2,1)' }).finished.finally(() => {
    ghost.remove()
    target.animate({ scale: [1, 1.35, 1] }, { duration: 320, easing: 'cubic-bezier(.3,1.6,.5,1)' })
  })
}

const confettiColours = ['#d7ff3e', '#ff7a45', '#f6f1e7', '#58d6a4', '#b79bff']
const random = (from: number, to: number) => from + Math.random() * (to - from)

/** A short burst of paper confetti from an element, for the moment a payment lands. */
export function celebrate(origin: HTMLElement | null) {
  if (!origin || prefersReducedMotion()) return
  const { x, y } = centre(origin)
  const layer = document.createElement('div')
  layer.className = 'confetti'
  document.body.append(layer)
  confettiColours.forEach((colour) => {
    for (let n = 0; n < 9; n++) {
      const piece = layer.appendChild(document.createElement('i'))
      piece.style.cssText = `left:${x}px;top:${y}px;width:${random(6, 12)}px;height:${random(4, 12)}px;background:${colour}`
      const angle = random(-1.15, 0.15) * Math.PI
      const reach = random(120, 340)
      const [dx, dy] = [Math.cos(angle) * reach, Math.sin(angle) * reach]
      const fall = [
        { translate: '-50% -50%', rotate: '0deg' },
        { translate: `${dx}px ${dy}px`, rotate: random(0, 540) + 'deg', opacity: 1, offset: 0.45 },
        { translate: `${dx * 1.15}px ${dy + 260}px`, rotate: random(0, 900) + 'deg', opacity: 0 }
      ]
      piece.animate(fall, { duration: random(900, 1600), easing: 'cubic-bezier(.15,.7,.4,1)', fill: 'forwards' })
    }
  })
  setTimeout(() => layer.remove(), 1700)
}

export function shake(node: HTMLElement | null) {
  if (prefersReducedMotion()) return
  node?.animate({ translate: ['0', '-7px', '6px', '-4px', '2px', '0'] }, { duration: 380, easing: 'ease-out' })
}
