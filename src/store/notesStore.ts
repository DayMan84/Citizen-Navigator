import { useMemo } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useSystemStore } from '@/store/systemStore'

export type PlaceNote = {
  placeId: string
  placeName: string
  systemId: string
  text: string
  updatedAt: number
  group?: string
}
/** Holds place notes and mission notes. A note whose group is gone counts as having none. */
export type NoteGroup = { id: string; name: string; closed?: boolean }

type NotesState = {
  notes: PlaceNote[]
  groups: NoteGroup[]
  setNote: (placeId: string, placeName: string, text: string) => void
  removeNote: (placeId: string, systemId?: string) => void
  getNote: (placeId: string, systemId?: string) => PlaceNote | undefined
  moveNote: (note: PlaceNote, group: string | undefined) => void
  addGroup: (name: string) => void
  changeGroup: (id: string, to: Partial<Omit<NoteGroup, 'id'>>) => void
  removeGroup: (id: string) => void
  /** One place up or down the list. */
  shiftGroup: (id: string, by: 1 | -1) => void
}

export const useNotesStore = create<NotesState>()(
  persist(
    (set, get) => ({
      notes: [],
      groups: [],
      setNote: (placeId, placeName, text) => {
        const systemId = useSystemStore.getState().systemId
        const trimmed = text.trim()
        set((s) => {
          const old = s.notes.find((n) => n.placeId === placeId && n.systemId === systemId)
          const rest = s.notes.filter((n) => !(n.placeId === placeId && n.systemId === systemId))
          if (!trimmed) return { notes: rest }
          return {
            notes: [
              ...rest,
              { placeId, placeName, systemId, text: trimmed, updatedAt: Date.now(), ...(old?.group && { group: old.group }) },
            ],
          }
        })
      },
      removeNote: (placeId, systemId) => {
        const sid = systemId ?? useSystemStore.getState().systemId
        set((s) => ({
          notes: s.notes.filter((n) => !(n.placeId === placeId && n.systemId === sid)),
        }))
      },
      getNote: (placeId, systemId) => {
        const sid = systemId ?? useSystemStore.getState().systemId
        return get().notes.find((n) => n.placeId === placeId && n.systemId === sid)
      },
      moveNote: (note, group) => set((s) => ({ notes: s.notes.map((n) => (n.placeId === note.placeId && n.systemId === note.systemId ? { ...n, group } : n)) })),
      addGroup: (name) => { if (name.trim()) set((s) => ({ groups: [...s.groups, { id: crypto.randomUUID(), name: name.trim().slice(0, 60) }] })) },
      changeGroup: (id, to) => set((s) => ({ groups: s.groups.map((g) => (g.id === id ? { ...g, ...to } : g)) })),
      removeGroup: (id) => set((s) => ({ groups: s.groups.filter((g) => g.id !== id) })),
      shiftGroup: (id, by) => set((s) => {
        const groups = [...s.groups], i = groups.findIndex((g) => g.id === id)
        if (i < 0 || !groups[i + by]) return s
        ;[groups[i], groups[i + by]] = [groups[i + by], groups[i]]
        return { groups }
      }),
    }),
    { name: 'sc-nav-place-notes', version: 1 },
  ),
)

export function usePlaceNote(placeId: string | null) {
  const notes = useNotesStore((s) => s.notes)
  const systemId = useSystemStore((s) => s.systemId)
  return useMemo(
    () => (placeId ? notes.find((n) => n.placeId === placeId && n.systemId === systemId) : undefined),
    [notes, placeId, systemId],
  )
}
