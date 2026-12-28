import { useState } from 'react'
import { PersonalMarkers } from './PersonalMarkers'
import { MissingPlaces } from './MissingPlaces'
import { PanelSection } from '@/components/PanelSection'
import { getBody } from '@/data/stanton'
import { useBookmarkStore, useSystemBookmarks } from '@/store/bookmarkStore'
import { useNavStore } from '@/store/navStore'

/** Grouped bookmarks: show/hide group markers, fly to, route, regroup, notes. */
export function BookmarksPanel({ onLocate }: { onLocate?: () => void }) {
  const groups = useBookmarkStore((s) => s.groups)
  const bookmarks = useSystemBookmarks()
  const { remove, move, setNote, addGroup, renameGroup, removeGroup, toggleGroup } = useBookmarkStore()
  const selectedId = useNavStore((s) => s.selectedBodyId)
  const add = useBookmarkStore((s) => s.add)
  const [newGroup, setNewGroup] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const selected = selectedId ? getBody(selectedId) : undefined
  const selectedMarked = Boolean(selected && bookmarks.some((b) => b.placeId === selected.id))

  const fly = (placeId: string) => {
    const nav = useNavStore.getState()
    nav.setSelectedBodyId(placeId)
    nav.requestFocus(placeId)
  }

  return (
    <div className="bm-panel panel-stack">
      <PersonalMarkers onLocate={onLocate} />
      <MissingPlaces onLocate={onLocate} />
      <PanelSection
        title="Bookmarks"
        hint="Saved places for this system. Group visibility also toggles map markers."
        actions={<span className="panel-count">{bookmarks.length}</span>}
      >
        {selected && !selected.id.startsWith('pin:') && !selectedMarked && (
          <button type="button" className="ghost-btn bm-add-selected" onClick={() => add(selected)}>
            + Bookmark {selected.name}
          </button>
        )}

        {groups.map((g) => {
          const items = bookmarks.filter((b) => b.groupId === g.id)
          return (
            <section key={g.id} className="bm-group">
              <header className="bm-group-head">
                <button
                  type="button"
                  className={`bm-eye ${g.visible ? 'on' : ''}`}
                  title={g.visible ? 'Hide markers on map' : 'Show markers on map'}
                  onClick={() => toggleGroup(g.id)}
                  style={{ color: g.color }}
                >
                  {g.visible ? '◉' : '○'}
                </button>
                {editing === g.id ? (
                  <input
                    autoFocus
                    defaultValue={g.name}
                    onBlur={(e) => {
                      renameGroup(g.id, e.target.value.trim() || g.name)
                      setEditing(null)
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  />
                ) : (
                  <span
                    className="bm-group-name"
                    onDoubleClick={() => setEditing(g.id)}
                    title="Double-click to rename"
                  >
                    {g.name}
                  </span>
                )}
                <span className="muted">{items.length}</span>
                {groups.length > 1 && (
                  <button
                    type="button"
                    className="icon-btn"
                    title="Delete group"
                    onClick={() => removeGroup(g.id)}
                  >
                    ×
                  </button>
                )}
              </header>
              {items.length === 0 && <p className="muted bm-empty">No bookmarks in this group.</p>}
              <ul>
                {items.map((b) => {
                  const place = getBody(b.placeId)
                  return (
                    <li key={b.id} className="bm-item">
                      <div className="bm-item-main">
                        <button type="button" className="bm-name" onClick={() => fly(b.placeId)} title="Fly to">
                          {b.name}
                        </button>
                        <span className="muted bm-where">
                          {place?.containerName ?? place?.shape ?? place?.kind ?? 'missing'}
                          {place?.poiType ? ` · ${place.poiType}` : ''}
                        </span>
                        <input
                          className="bm-note"
                          placeholder="bookmark note…"
                          value={b.note ?? ''}
                          onChange={(e) => setNote(b.id, e.target.value)}
                        />
                      </div>
                      <div className="bm-item-actions">
                        <button
                          type="button"
                          className="ghost-btn"
                          disabled={!place}
                          onClick={() => place && useNavStore.getState().setDestinationFromPlace(place)}
                        >
                          Route
                        </button>
                        {groups.length > 1 && (
                          <select
                            value={b.groupId}
                            onChange={(e) => move(b.id, e.target.value)}
                            title="Move to group"
                          >
                            {groups.map((og) => (
                              <option key={og.id} value={og.id}>
                                {og.name}
                              </option>
                            ))}
                          </select>
                        )}
                        <button type="button" className="icon-btn" title="Remove" onClick={() => remove(b.id)}>
                          ×
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </PanelSection>

      <PanelSection title="Groups" hint="Organize markers; eye toggles map visibility.">
        <form
          className="bm-new-group"
          onSubmit={(e) => {
            e.preventDefault()
            if (!newGroup.trim()) return
            addGroup(newGroup.trim())
            setNewGroup('')
          }}
        >
          <input value={newGroup} placeholder="New group name" onChange={(e) => setNewGroup(e.target.value)} />
          <button type="submit" className="ghost-btn">
            Add group
          </button>
        </form>
        <p className="muted bm-hint">Right-click any object on the map to bookmark, route, or measure.</p>
      </PanelSection>
    </div>
  )
}
