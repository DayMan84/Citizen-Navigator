import type { ReactNode } from 'react'
import { MoodFace } from '@/components/MoodFace'
import { useHub } from '@/hooks/useFold'
import { useTelemetry } from '@/hooks/useTelemetry'
import { armisticeOf, lawOf, type Emblem, type Law } from '@/nav/law'
import type { Mood } from '@/nav/passengers'
import { useOverlayStore } from '@/store/overlayStore'

const RED = '#ff5a4f'
const GREEN = '#27e03a'
const GOLD = '#ffcf6b'
const DARK = '#0a0f15'

export type Zone = { armistice?: boolean; law?: Law }

/** What is known about the zone the player is in, leaving out what is turned off. */
export function useZone(preview = false): Zone {
  const current = useTelemetry((s) => s.frame)
  const f = useHub((s) => s.held) ?? current
  const showArmistice = useOverlayStore((s) => s.showArmistice)
  const showLaw = useOverlayStore((s) => s.showLaw)
  const zone = preview ? { armistice: false, law: { emblem: 'uee', name: 'UEE' } as Law } : { armistice: armisticeOf(f), law: lawOf(f) }
  return { armistice: showArmistice ? zone.armistice : undefined, law: showLaw ? zone.law : undefined }
}

/** Three cartridges, 24 units across. In an armistice zone they are red and crossed out. */
export function Bullets({ armistice }: { armistice: boolean }) {
  const colour = armistice ? RED : GREEN
  const size = armistice ? 0.74 : 1
  return (
    <g className="zone-bullets" data-armistice={armistice}>
      <title>{armistice ? 'Armistice zone: weapons are not allowed' : 'No armistice: weapons can be used'}</title>
      <g transform={`scale(${size})`} fill={colour}>
        {[-7.4, 0, 7.4].map((x) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <path d="M-2.6 -3.4C-2.6 -7.4 -1.2 -9.8 0 -11C1.2 -9.8 2.6 -7.4 2.6 -3.4Z" />
            <path d="M-2.6 -2.2H2.6V7.2H-2.6Z" fillOpacity={0.8} />
            <path d="M-3.1 8.4H3.1V10.8H-3.1Z" />
          </g>
        ))}
      </g>
      {armistice && (
        <g fill="none" stroke={RED}>
          <path d="M-8 -8L8 8" stroke={DARK} strokeWidth={5} />
          <circle r={11.2} strokeWidth={2.2} />
          <path d="M-7.9 -7.9L7.9 7.9" strokeWidth={2.4} />
        </g>
      )}
    </g>
  )
}

const SHIELD = 'M0 -11.6L9.6 -8.4V-0.6C9.6 5.6 5.4 9.6 0 11.8C-5.4 9.6 -9.6 5.6 -9.6 -0.6V-8.4Z'
const STAR = 'M0 -5.4L1.5 -1.7L5.4 -1.5L2.4 1L3.4 4.8L0 2.7L-3.4 4.8L-2.4 1L-5.4 -1.5L-1.5 -1.7Z'

/** Our own simplified emblems. None is copied from the game, whose logos may not be altered. */
const EMBLEMS: Record<Exclude<Emblem, 'none'>, { colour: string; mark: ReactNode; bare?: boolean }> = {
  uee: {
    colour: '#8ec8ff', bare: true,
    mark: (
      <>
        <circle r={5.9} fill="#12365c" stroke="currentColor" strokeWidth={1.4} />
        <path d={STAR} transform="scale(.82)" fill="#fff" />
        {[-1, 1].map((side) => (
          <g key={side} transform={`scale(${side} 1)`} fill="currentColor">
            <path d="M7 -3.6L12 -8.6V-4.6L7.6 -1.2Z" />
            <path d="M7.4 0.2L11.6 -2.8V0.8L7.2 3.2Z" />
            <path d="M6.6 4.4L10.4 2.6V5.8L5 7Z" />
          </g>
        ))}
        <path d="M-3.4 8.2L0 11.4L3.4 8.2L0 9.2Z" fill="currentColor" />
      </>
    ),
  },
  hurston: { colour: '#ffb27a', mark: <path d="M-4.6 -5.4H-2V-1.2H2V-5.4H4.6V5.4H2V1.4H-2V5.4H-4.6Z" fill="currentColor" /> },
  microtech: {
    colour: '#9fe3ff',
    mark: <g stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">{[0, 60, 120].map((a) => <path key={a} transform={`rotate(${a})`} d="M0 -6V6M-1.9 -4.9L0 -3.1L1.9 -4.9M-1.9 4.9L0 3.1L1.9 4.9" fill="none" />)}</g>,
  },
  crusader: { colour: '#ffe08a', mark: <path d="M-1.4 -6.4H1.4V-2.6H5.4V0.2H1.4V6.6H-1.4V0.2H-5.4V-2.6H-1.4Z" fill="currentColor" /> },
  arccorp: { colour: '#ff9d8a', mark: <path d="M-6 4.8C-6 -8 6 -8 6 4.8H3.2C3.2 -3.6 -3.2 -3.6 -3.2 4.8Z" fill="currentColor" /> },
  local: { colour: GOLD, mark: <path d={STAR} fill="currentColor" /> },
}

/** Emblem of whoever polices the place, or a grey skull where nobody does. 24 units across. */
export function LawMark({ law }: { law: Law }) {
  if (law.emblem === 'none') {
    return (
      <g className="zone-law" data-law="none">
        <title>Uncontrolled space: no law, open PvP</title>
        <path d="M0 -11C-6.4 -11 -10 -7 -10 -1.8C-10 1.6 -8.4 3.8 -6 5V8.4C-6 9.8 -5.2 10.6 -4 10.6H4C5.2 10.6 6 9.8 6 8.4V5C8.4 3.8 10 1.6 10 -1.8C10 -7 6.4 -11 0 -11Z" fill="#a9b1b8" />
        <g fill={DARK}>
          <ellipse cx={-4} cy={-1.4} rx={2.7} ry={2.9} />
          <ellipse cx={4} cy={-1.4} rx={2.7} ry={2.9} />
          <path d="M0 2L1.6 5H-1.6Z" />
          <path d="M-2.6 7H-1.6V10.6H-2.6ZM-0.5 7H0.5V10.6H-0.5ZM1.6 7H2.6V10.6H1.6Z" />
        </g>
      </g>
    )
  }
  const { colour, mark, bare } = EMBLEMS[law.emblem]
  return (
    <g className="zone-law" data-law={law.emblem} color={colour}>
      <title>{`${law.name} jurisdiction`}</title>
      {!bare && <path d={SHIELD} fill="#101b28" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" />}
      {mark}
    </g>
  )
}

/** The icons side by side, with their right edge at the origin. `mood` is that of the passengers on board. */
export function ZoneIcons({ zone, mood, size = 1.35 }: { zone: Zone; mood?: Mood | null; size?: number }) {
  const icons = [
    mood && <MoodFace key="mood" mood={mood} />,
    zone.armistice !== undefined && <Bullets key="armistice" armistice={zone.armistice} />,
    zone.law && <LawMark key="law" law={zone.law} />,
  ].filter(Boolean)
  return (
    <g className="zone-marks" transform={`scale(${size})`}>
      {icons.map((icon, i) => <g key={i} transform={`translate(${(i + 1 - icons.length) * 28 - 12} 0)`}>{icon}</g>)}
    </g>
  )
}
