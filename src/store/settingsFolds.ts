import { create } from 'zustand'
import { useWindows } from './mapWindows'

/** The settings blocks that are open. Kept while the settings are open, and never saved. */
export const useSettingsFolds = create<{ open: string[] }>(() => ({ open: [] }))
const { setState: set } = useSettingsFolds

export const foldKey = (page: string, title: string) => `${page}/${title}`
export const toggleFold = (key: string) => set(({ open }) => ({ open: open.includes(key) ? open.filter((k) => k !== key) : [...open, key] }))
/** For links that lead to a certain setting. */
export const unfold = (...keys: string[]) => set(({ open }) => ({ open: [...new Set([...open, ...keys])] }))

// Settings always start with every block closed.
useWindows.subscribe((now, before) => {
  if (before.open.includes('settings') && !now.open.includes('settings')) set({ open: [] })
})
