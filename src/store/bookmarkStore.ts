import { useMemo } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { MapPlace } from '@/data/types'
import { useSystemStore } from '@/store/systemStore'

export type BookmarkGroup = { id: string; name: string; visible: boolean; color: string }

export type Bookmark = {
  id: string
  placeId: string
  name: string
  groupId: string
  note?: string
  createdAt: number
  /** Star system the place belongs to (absent on pre-multi-system bookmarks = Stanton). */
  systemId?: string
}

export const bookmarkSystem = (b: Bookmark) => b.systemId ?? 'stanton'

const GROUP_COLORS = ['#ffd84a', '#3dd6ff', '#ff8a2a', '#39ff9c', '#ff4f9a', '#c79bff']

type BookmarkState = {
  groups: BookmarkGroup[]
  bookmarks: Bookmark[]
  add: (place: MapPlace, groupId?: string) => void
  remove: (id: string) => void
  removePlace: (placeId: string) => void
  move: (id: string, groupId: string) => void
  setNote: (id: string, note: string) => void
  addGroup: (name: string) => string
  renameGroup: (id: string, name: string) => void
  removeGroup: (id: string) => void
  toggleGroup: (id: string) => void
}

const uid = () => Math.random().toString(36).slice(2, 10)

export const useBookmarkStore = create<BookmarkState>()(
  persist(
    (set, get) => ({
      groups: [{ id: 'general', name: 'General', visible: true, color: GROUP_COLORS[0] }],
      bookmarks: [],
      add: (place, groupId) =>
        set((s) => {
          const systemId = useSystemStore.getState().systemId
          if (s.bookmarks.some((b) => b.placeId === place.id && bookmarkSystem(b) === systemId)) return s
          return {
            bookmarks: [
              ...s.bookmarks,
              {
                id: uid(),
                placeId: place.id,
                name: place.name,
                groupId: groupId ?? s.groups[0]?.id ?? 'general',
                createdAt: Date.now(),
                systemId,
              },
            ],
          }
        }),
      remove: (id) => set((s) => ({ bookmarks: s.bookmarks.filter((b) => b.id !== id) })),
      removePlace: (placeId) =>
        set((s) => {
          const systemId = useSystemStore.getState().systemId
          return {
            bookmarks: s.bookmarks.filter((b) => !(b.placeId === placeId && bookmarkSystem(b) === systemId)),
          }
        }),
      move: (id, groupId) =>
        set((s) => ({ bookmarks: s.bookmarks.map((b) => (b.id === id ? { ...b, groupId } : b)) })),
      setNote: (id, note) =>
        set((s) => ({ bookmarks: s.bookmarks.map((b) => (b.id === id ? { ...b, note } : b)) })),
      addGroup: (name) => {
        const id = uid()
        const color = GROUP_COLORS[get().groups.length % GROUP_COLORS.length]
        set((s) => ({ groups: [...s.groups, { id, name, visible: true, color }] }))
        return id
      },
      renameGroup: (id, name) =>
        set((s) => ({ groups: s.groups.map((g) => (g.id === id ? { ...g, name } : g)) })),
      removeGroup: (id) =>
        set((s) => {
          if (s.groups.length <= 1) return s
          const groups = s.groups.filter((g) => g.id !== id)
          const fallback = groups[0].id
          return {
            groups,
            bookmarks: s.bookmarks.map((b) => (b.groupId === id ? { ...b, groupId: fallback } : b)),
          }
        }),
      toggleGroup: (id) =>
        set((s) => ({ groups: s.groups.map((g) => (g.id === id ? { ...g, visible: !g.visible } : g)) })),
    }),
    { name: 'sc-nav-bookmarks', version: 1 },
  ),
)

/** Bookmarks belonging to the given system. */
export function systemBookmarks(bookmarks: Bookmark[], systemId: string) {
  return bookmarks.filter((b) => bookmarkSystem(b) === systemId)
}

/** The active system's bookmarks (re-renders on bookmark or system change). */
export function useSystemBookmarks() {
  const all = useBookmarkStore((s) => s.bookmarks)
  const systemId = useSystemStore((s) => s.systemId)
  return useMemo(() => systemBookmarks(all, systemId), [all, systemId])
}

/** Place id → group colour for bookmarks (already scoped to a system) whose group is visible. */
export function visibleBookmarkColors(state: Pick<BookmarkState, 'groups' | 'bookmarks'>) {
  const groups = new Map(state.groups.map((g) => [g.id, g]))
  const out = new Map<string, string>()
  for (const b of state.bookmarks) {
    const g = groups.get(b.groupId)
    if (g?.visible) out.set(b.placeId, g.color)
  }
  return out
}
