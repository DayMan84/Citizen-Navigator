import { create } from 'zustand'

export type JournalPage = 'log' | 'guide' | 'notes' | 'goals' | 'replays' | 'photos' | 'settings'

/** The page of the journal that is open, or comes back when it opens again. */
export const useJournalPage = create<{ page: JournalPage }>(() => ({ page: 'log' }))
export const turnTo = (page: JournalPage) => useJournalPage.setState({ page })
