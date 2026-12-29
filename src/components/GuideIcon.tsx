import type { Category } from '@/nav/guide'

const shapes: Record<Category, string> = {
  geology: 'M2 20 9 6 13 13 16 9 22 20Z M9 6 10 12 8 20',
  flora: 'M12 22V9 M12 14C6 14 4 10 4 5C10 5 12 9 12 14 M12 12C12 7 15 4 20 4C20 9 17 12 12 12',
  fauna: 'M12 21C7 21 6 18 8 16C10 14 10 12 12 12S14 14 16 16C18 18 17 21 12 21Z M5 13V10 M9 8V5 M15 8V5 M19 13V10',
  weather: 'M7 13A4 4 0 0 1 7 5A6 6 0 0 1 18 6A3.5 3.5 0 0 1 18 13Z M8 17 7 21 M12 17 11 21 M16 17 15 21',
  air: 'M14 14V5A2 2 0 0 0 10 5V14A4.5 4.5 0 1 0 14 14Z M12 9V17 M17 6H20 M17 10H20',
  minerals: 'M7 3H17L22 9 12 21 2 9Z M2 9H22 M7 3 12 21 17 3',
  phenomena: 'M13 2 5 13H11L9 22 19 9H13Z',
  ruins: 'M3 21H21 M5 21V9 M10 21V9 M15 21V13 M19 21V16 M3 9H12 M4 5H11L12 9',
  derelicts: 'M3 20H21 M5 20V10L9 12V6L14 9V20 M14 14 19 16V20 M8 16H11',
  scenery: 'M3 5H21V19H3Z M3 16 9 10 13 14 16 11 21 16 M16 8H16.1',
}
export const GuideIcon = ({ category, size = 18 }: { category: Category; size?: number }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round"><path d={shapes[category]} /></svg>
)
