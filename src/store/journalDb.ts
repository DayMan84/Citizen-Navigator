import { itemsDb, type Row } from './itemsDb'

/** The discovery journal, on this computer only. */
export type JournalRow = Row
export const { read: readJournal, write: writeJournal } = itemsDb('sc-nav-journal')
