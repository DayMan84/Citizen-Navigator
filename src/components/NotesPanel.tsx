import { useState } from 'react'
import { getBody } from '@/data/stanton'
import { systemName } from '@/data/systems'
import { useNotesStore, useSystemNotes } from '@/store/notesStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { PanelSection } from '@/components/PanelSection'

export function NotesPanel() {
  const notes = useSystemNotes()
  const removeNote = useNotesStore((s) => s.removeNote)
  const systemId = useSystemStore((s) => s.systemId)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)

  const show = (placeId: string) => {
    const nav = useNavStore.getState()
    nav.setSelectedBodyId(placeId)
    nav.requestFocus(placeId)
    nav.setInfoOpen(true)
  }

  return (
    <div className="notes-panel">
      <PanelSection
        title="Your notes"
        hint={`Places you’ve annotated in ${systemName(systemId)}. Click a name to see it on the map.`}
        actions={<span className="panel-count">{notes.length}</span>}
      >
        {notes.length === 0 ? (
          <p className="muted">
            No notes yet. Select an object and open the Notes tab on its card.
          </p>
        ) : (
          <ul className="notes-list">
            {notes.map((n) => {
              const place = getBody(n.placeId)
              const key = `${n.systemId}:${n.placeId}`
              const confirming = pendingDelete === key
              return (
                <li key={key} className={`notes-item${confirming ? ' confirming' : ''}`}>
                  <div className="notes-item-main">
                    <button
                      type="button"
                      className="notes-name"
                      title="Show on the map"
                      onClick={() => show(n.placeId)}
                    >
                      {n.placeName}
                    </button>
                    <span className="muted notes-where">
                      {place?.containerName ?? place?.kind ?? 'unmapped'}
                      {place?.poiType ? ` · ${place.poiType}` : ''}
                    </span>
                    <p className="notes-text">{n.text}</p>
                  </div>
                  {confirming ? (
                    <div className="notes-confirm">
                      <span>Delete this note?</span>
                      <button
                        type="button"
                        className="ghost-btn"
                        onClick={() => {
                          removeNote(n.placeId, n.systemId)
                          setPendingDelete(null)
                        }}
                      >
                        Delete
                      </button>
                      <button type="button" className="ghost-btn" onClick={() => setPendingDelete(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="notes-item-actions">
                      <button type="button" className="ghost-btn" onClick={() => show(n.placeId)}>
                        Show on map
                      </button>
                      {place && (
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => useNavStore.getState().setDestinationFromPlace(place)}
                        >
                          Route
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        title="Delete note"
                        onClick={() => setPendingDelete(key)}
                      >
                        ×
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </PanelSection>
    </div>
  )
}
