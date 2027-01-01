import type { ReactNode } from 'react'
import { SKULL } from '@/components/skull'
import { MOOD_COLOURS, type Mood } from '@/nav/passengers'

const DARK = '#0a0f15'
const EYES = <><circle cx={-3.9} cy={-2.2} r={1.55} fill={DARK} stroke="none" /><circle cx={3.9} cy={-2.2} r={1.55} fill={DARK} stroke="none" /></>
const FROWN = 'M-5 6.4Q0 1.6 5 6.4'
/** Eyebrows that slope down to the nose, in anger. */
const CROSS = 'M-7 -6.4L-1.9 -4.2M7 -6.4L1.9 -4.2'

/** Our own drawings. The shapes differ as well as the colours, so they can be told apart without them. */
const FACES: Record<Exclude<Mood, 'Lost'>, ReactNode> = {
  Happy: <><path d="M-6 -1.8Q-3.9 -5 -1.8 -1.8M1.8 -1.8Q3.9 -5 6 -1.8" /><path d="M-5.8 1.6H5.8C5.2 5.6 3 7.4 0 7.4S-5.2 5.6 -5.8 1.6Z" fill={DARK} strokeLinejoin="round" /></>,
  Uncomfortable: <>{EYES}<path d="M-4.4 4.6H4.4" /></>,
  Agitated: <>{EYES}<path d="M1.6 -6.6L6.4 -5.4M-6.4 -5.4L-1.6 -5.4" /><path d="M-5.4 5.2L-2.7 3.4L0 5.2L2.7 3.4L5.4 5.2" strokeLinejoin="round" /></>,
  Unhappy: <>{EYES}<path d="M-6.6 -4.8L-2.4 -6.6M6.6 -4.8L2.4 -6.6" /><path d={FROWN} /></>,
  Angry: <>{EYES}<path d={CROSS} /><path d={FROWN} /></>,
  Furious: <>{EYES}<path d={CROSS} strokeWidth={2.4} /><path d="M-5.4 2.4H5.4V7H-5.4Z" fill="#fff" strokeLinejoin="round" /><path d="M-1.8 2.4V7M1.8 2.4V7" strokeWidth={1.2} /></>,
}

/** How the passengers feel, as a face 24 units across. A skull when they are dead. */
export function MoodFace({ mood }: { mood: Mood }) {
  return (
    <g className="zone-mood" data-mood={mood}>
      <title>{`Passengers: ${mood.toLowerCase()}`}</title>
      {mood === 'Lost' ? <g dangerouslySetInnerHTML={{ __html: SKULL }} /> : <>
        <circle r={11} fill={MOOD_COLOURS[mood]} />
        <g fill="none" stroke={DARK} strokeWidth={1.8} strokeLinecap="round">{FACES[mood]}</g>
      </>}
    </g>
  )
}
