/**
 * The missions the player has accepted, from Game.log. It stays on this computer.
 *
 * The game writes each notice it shows: the title when a mission is accepted, and new objectives with their counts, such
 * as "Deliver 0/8 SCU of Beryl to Riker Memorial Spaceport". Objectives it shows without a notice are not in the log.
 * After every join it announces the missions that are still open again, with the same ids. Checked with logs of 5.0.
 */
export type LogGoal = { id: string; text: string; state: 'open' | 'done' | 'gone' }
export type LogMission = { id: string; title: string; goals: LogGoal[]; /** Left out while the player has it. */ end?: 'done' | 'dropped' | 'failed' }

const NOTICE = /<SHUDEvent_OnNotification> Added notification "(Contract Accepted|New Objective):\s*(.*?)[\s:]*" \[\d+\].*?MissionId: \[([\w-]+)\], ObjectiveId: \[([\w-]*)\]/
const STATE = /<Objective(?:Upserted|Complete)> .*?mission_id ([\w-]+) - objective_id ([\w-]+) - state MISSION_OBJECTIVE_STATE_([A-Z]+)/
const END = /<EndMission> .*?MissionId\[([\w-]+)\].*?CompletionType\[(\w+)\]/
const JOIN = /<Join PU>/
const ENDS = { Complete: 'done', Abandon: 'dropped' } as const
const MOST_MISSIONS = 40, MOST_GOALS = 60, MOST_TEXT = 200

export class MissionLog {
  list: LogMission[] = []
  private changed = false

  clear() {
    if (this.list.length) this.changed = true
    this.list = []
  }

  line(line: string) {
    // Most lines have nothing to do with missions, and the log can grow by thousands a minute.
    if (!line.includes('ission') && !line.includes('<Join PU>')) return
    if (JOIN.test(line)) return this.clear()

    const [, what, text, id, goalId] = NOTICE.exec(line) ?? []
    if (what === 'Contract Accepted') {
      this.list = [...this.list.filter((m) => m.id !== id), { id, title: text.slice(0, MOST_TEXT), goals: [] }].slice(-MOST_MISSIONS)
      this.changed = true
      return
    }
    if (what) {
      const goals = this.open(id)?.goals
      // An unfilled ~mission(...) or %ls says nothing to the player.
      if (!goals || !text || !goalId || /~mission\(|%\w/.test(text)) return
      const known = goals.find((g) => g.id === goalId)
      if (known) Object.assign(known, { text: text.slice(0, MOST_TEXT), state: 'open' })
      else if (goals.length < MOST_GOALS) goals.push({ id: goalId, text: text.slice(0, MOST_TEXT), state: 'open' })
      this.changed = true
      return
    }

    const state = STATE.exec(line)
    if (state) {
      const goal = this.open(state[1])?.goals.find((g) => g.id === state[2])
      const next = state[3] === 'COMPLETED' ? 'done' : state[3] === 'WITHDRAWN' ? 'gone' : 'open'
      if (!goal || goal.state === next) return
      goal.state = next
      this.changed = true
      return
    }

    const end = END.exec(line), mission = end && this.open(end[1])
    if (!mission) return
    mission.end = ENDS[end[2] as keyof typeof ENDS] ?? 'failed'
    this.changed = true
  }

  /** True once after something changed. */
  news() {
    const { changed } = this
    this.changed = false
    return changed
  }

  private open(id: string) { return this.list.find((m) => m.id === id && !m.end) }
}
