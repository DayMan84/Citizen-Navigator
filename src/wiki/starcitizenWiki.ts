export type WikiInfo = {
  title: string
  pageUrl: string
  classification?: string
  description: string
  services: string[]
  shops: string[]
  jurisdiction?: string
  operator?: string
  travel: { mapMarker?: boolean; quantumMarker?: boolean; hazards?: string }
  rawFound: boolean
}

function stripWiki(text: string) {
  return text
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/\[\[([^|\]]+)\|[^\]]+\]\]/g, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function sectionList(wikitext: string, heading: string): string[] {
  const re = new RegExp(`==+\\s*${heading}\\s*==+([\\s\\S]*?)(?==+|$)`, 'i')
  const m = wikitext.match(re)
  if (!m) return []
  return [...m[1].matchAll(/^\*\s*\[\[([^|\]]+)(?:\|[^\]]+)?\]\]|^\*\s*(.+)$/gm)]
    .map((x) => stripWiki(x[1] || x[2] || ''))
    .filter(Boolean)
    .slice(0, 24)
}

export function wikiPageUrl(title: string) {
  return `https://starcitizen.tools/${encodeURIComponent(title.replace(/ /g, '_'))}`
}

/** Resolve a map place name to a wiki page title via opensearch, then parse wikitext. */
export async function fetchWikiInfo(placeName: string): Promise<WikiInfo> {
  const empty: WikiInfo = {
    title: placeName,
    pageUrl: wikiPageUrl(placeName),
    description: 'No wiki entry found for this object yet.',
    services: [],
    shops: [],
    travel: {},
    rawFound: false,
  }

  try {
    if (!window.scNav?.wikiLookup) {
      // Fallback direct fetch (may be CORS-limited in some hosts).
      return await fetchWikiInfoDirect(placeName)
    }
    return (await window.scNav.wikiLookup(placeName)) as WikiInfo
  } catch {
    return empty
  }
}

export async function fetchWikiInfoDirect(placeName: string): Promise<WikiInfo> {
  const empty: WikiInfo = {
    title: placeName,
    pageUrl: wikiPageUrl(placeName),
    description: 'No wiki entry found for this object yet.',
    services: [],
    shops: [],
    travel: {},
    rawFound: false,
  }

  const searchUrl =
    `https://starcitizen.tools/api.php?action=opensearch&search=${encodeURIComponent(placeName)}&limit=5&format=json`
  const searchRes = await fetch(searchUrl)
  if (!searchRes.ok) return empty
  const searchJson = (await searchRes.json()) as [string, string[], string[], string[]]
  const titles = searchJson[1] ?? []
  const title =
    titles.find((t) => t.toLowerCase().includes(placeName.toLowerCase().slice(0, 8))) ?? titles[0]
  if (!title) return empty

  const parseUrl =
    `https://starcitizen.tools/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&format=json`
  const parseRes = await fetch(parseUrl)
  if (!parseRes.ok) return empty
  const parseJson = (await parseRes.json()) as { parse?: { title: string; wikitext?: { '*': string } } }
  const wt = parseJson.parse?.wikitext?.['*'] ?? ''
  if (!wt) return empty

  const loc = wt.match(/\{\{Location\s*([\s\S]*?)\}\}/i)
  const classification = loc?.[1]?.match(/\|classification\s*=\s*([^\n|]+)/i)?.[1]?.trim()
  const operator = loc?.[1]?.match(/\|operator\s*=\s*([^\n|]+)/i)?.[1]?.trim()
  const descBlock = wt.match(/==\s*In-game description\s*==([\s\S]*?)(?=\n==|$)/i)
  const lead = wt.match(/'''[^\n]+'''[^\n]*\n+([^\n={]+)/)
  const description = stripWiki(descBlock?.[1] || lead?.[1] || '') || stripWiki(wt.slice(0, 400))

  const jurisdiction = wt.match(/Jurisdiction\s*\|\s*\[\[([^\]]+)\]\]/i)?.[1]
  const services = [
    ...sectionList(wt, 'Services'),
    ...[...wt.matchAll(/Hangar\s*\([^)]+\)|Landing pad\s*\([^)]+\)|Docking|Vehicle services|Clinic|Commodity trading|Refinery/gi)].map(
      (m) => m[0],
    ),
  ]
  const shops = sectionList(wt, 'Shops')

  return {
    title: parseJson.parse?.title ?? title,
    pageUrl: wikiPageUrl(parseJson.parse?.title ?? title),
    classification: classification ? stripWiki(classification) : undefined,
    operator: operator ? stripWiki(operator) : undefined,
    jurisdiction: jurisdiction ? stripWiki(jurisdiction) : undefined,
    description,
    services: [...new Set(services)].slice(0, 16),
    shops: [...new Set(shops)].slice(0, 16),
    travel: {
      mapMarker: /Map marker\s*\|\s*✓/i.test(wt),
      quantumMarker: /Quantum marker\s*\|\s*✓/i.test(wt),
      hazards: wt.match(/Hazards\s*\|\s*([^\n|]+)/i)?.[1]?.trim(),
    },
    rawFound: true,
  }
}
