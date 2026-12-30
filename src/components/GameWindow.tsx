import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

let opened = 0

/**
 * Draws its children into a window of their own over the game. electron/services/passengerWindows.ts gives the window
 * its size and place by its name. Without Electron it does nothing.
 */
export function GameWindow({ name, title, onClose, children }: { name: 'pax-bar' | 'pax-list'; title: string; /** The player closed it, or pressed Escape. */ onClose?: () => void; children: ReactNode }) {
  const [root, setRoot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const child = window.open('about:blank', `${name}-${++opened}`)
    if (!child) return
    const doc = child.document
    doc.title = title
    doc.documentElement.lang = 'en'
    for (const from of document.querySelectorAll<HTMLElement>('style, link[rel="stylesheet"]')) {
      const copy = doc.importNode(from, true)
      if (from instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = from.href
      doc.head.append(copy)
    }
    doc.body.className = 'game-window'
    const at = doc.createElement('div')
    at.id = 'root'
    doc.body.append(at)
    setRoot(at)
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose?.() }
    let mine = false
    const gone = () => { if (!mine) onClose?.() }
    doc.addEventListener('keydown', key)
    child.addEventListener('pagehide', gone)
    return () => { mine = true; setRoot(null); child.close() }
    // Opened once. onClose only sets state in a store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return root && createPortal(children, root)
}
