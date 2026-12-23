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
}

type NotesState = {
  notes: PlaceNote[]
  setNote: (placeId: string, placeName: string, text: string) => void
  removeNote: (placeId: string, systemId?: string) => void
  getNote: (placeId: string, systemId?: string) => PlaceNote | undefined
}

export const useNotesStore = create<NotesState>()(
  persist(
    (set, get) => ({
      notes: [],
      setNote: (placeId, placeName, text) => {
        const systemId = useSystemStore.getState().systemId
        const trimmed = text.trim()
        set((s) => {
          const rest = s.notes.filter((n) => !(n.placeId === placeId && n.systemId === systemId))
          if (!trimmed) return { notes: rest }
          return {
            notes: [
              ...rest,
              { placeId, placeName, systemId, text: trimmed, updatedAt: Date.now() },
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

export function useSystemNotes() {
  const notes = useNotesStore((s) => s.notes)
  const systemId = useSystemStore((s) => s.systemId)
  return useMemo(
    () =>
      notes
        .filter((n) => n.systemId === systemId)
        .sort((a, b) => b.updatedAt - a.updatedAt || a.placeName.localeCompare(b.placeName)),
    [notes, systemId],
  )
}
