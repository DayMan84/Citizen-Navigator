import { useState } from 'react'
import { confirmShard, leaveShard, useShard } from '@/store/shardStore'
import { Tip } from '@/components/Tip'
import './markers.css'

/** Asks the player which shard they are on, or shows that they have said so. */
export function ShardPicker({ what }: { what: string }) {
  const { seen, name } = useShard()
  const [text, setText] = useState('')
  const [bad, setBad] = useState(false)
  if (name) {
    return (
      <div className="pins">
        <small>You get {what} from players on your shard, {name}. They are not told which shard it is.</small>
        <div className="pin-actions"><button type="button" onClick={leaveShard}>Not my shard anymore</button></div>
      </div>
    )
  }
  return (
    <form className="pins" onSubmit={async (e) => { e.preventDefault(); setBad(!(await confirmShard(text))) }}>
      <Tip about="your shard" tip={`Only players on the same shard share ${what}. The app sends a scrambled form of the shard’s name to match you, and never shows it to anyone else.`}><strong>Confirm your shard</strong></Tip>
      {seen && <div className="pin-actions"><button type="button" className="pin-primary" onClick={() => void confirmShard(seen)}>I am on {seen}</button></div>}
      <label>{seen ? 'Or type another one' : 'Shard'}<input type="text" maxLength={60} spellCheck={false} placeholder="pub_use1b_12345678_010" value={text} onChange={(e) => { setText(e.target.value); setBad(false) }} /></label>
      <small>To see it in the game, type <code>r_displayinfo 2</code> in the console.</small>
      {bad && <b role="alert">Type the whole name as the game shows it, such as pub_use1b_12345678_010</b>}
      <div className="pin-actions"><button type="submit" disabled={!text.trim()}>Confirm</button></div>
    </form>
  )
}
