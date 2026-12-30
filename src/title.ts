import './styles/title.css'
import type { TitlePresentation } from './nav/arrival'

/** Page for the title window over the game. The window closes itself, see electron/services/titleWindow.ts. */
const { kicker, title, where, detail, exit, body } = JSON.parse(decodeURIComponent(location.hash.slice('#title='.length))) as TitlePresentation

const card = document.createElement('div')
card.className = 'title'
card.dataset.exit = exit
if (body) card.classList.add('letter')
for (const [name, text] of Object.entries({ kicker, name: title, line: ' ', where, detail })) {
  if (!text) continue
  const part = document.createElement('div')
  part.className = `title-${name}`
  part.textContent = text
  card.append(part)
}
for (const text of body ?? []) {
  const part = document.createElement('p')
  part.textContent = text
  card.append(part)
}
// Long names shrink to fit on one line.
card.style.setProperty('--fit', String(Math.min(1, 20 / title.length)))
document.getElementById('root')!.replaceChildren(card)
