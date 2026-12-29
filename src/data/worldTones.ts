import { BIOMES, type BiomeId } from '@/data/biomes'

/**
 * The ground of each world in its own colours, so that painted ground fits in with the map around it. A tone has a name,
 * a colour, and the colours of its darker and lighter parts.
 *
 * The colours are averages of ground that looks alike on the surface maps from VerseGuide. What that ground is called is
 * mostly a guess from its colour. For Hurston the six biome names come from the developers, and worldGround.ts says which
 * colours are guesses there. For Arial, Ita, Magda and Vuur the kinds of ground were told apart on screenshots from the game. Except for Vuur, their colours still come
 * from the map, as the air and the low sun tint the screenshots. Nyx I is not here, as its map is drawn with the colours of biomes.ts.
 */
export type Tone = [label: string, color: string, low: string, high: string]
export const WORLD_TONES: Record<string, Partial<Record<BiomeId, Tone>> | undefined> = {
  hurston: { sulfur: ['Acidic', '#d9d896', '#cdc985', '#e6e2a8'], iron: ['Acidic edge', '#b87a50', '#a96544', '#c98d60'], desert: ['Desert', '#7f4e4d', '#7c4948', '#855350'], trash: ['Trash', '#73585b', '#705356', '#765d61'], mined: ['Strip Mined', '#737467', '#756963', '#7a7a6c'], savanna: ['Savannah', '#958271', '#8c796c', '#a08d76'], tainted: ['Polluted Coast', '#788372', '#70806d', '#7d8777'], water: ['Ocean', '#667764', '#60735d', '#7b8675'], dunes: ['Pale sand', '#bf997b', '#b48d7a', '#c9a57e'], rock: ['Purple ground', '#87656a', '#7f5c63', '#8e6f6e'] },
  aberdeen: { scrub: ['Dead grassland', '#98856f', '#8f7d68', '#a08c76'], sulfur: ['Sulfur dust', '#a8947b', '#a49078', '#ae9a80'], desert: ['Brown ground', '#7a674c', '#716044', '#816e52'], rock: ['Dark rock', '#847561', '#7d6f5f', '#8b7a65'] },
  arial: { rock: ['Olive-brown ground', '#9f7f61', '#987558', '#a88c6e'], dunes: ['Pale tan sand', '#c1a182', '#b7997b', '#cfad8b'], iron: ['Rust-orange ground', '#c27043', '#b9653c', '#cc7849'], basalt: ['Dark rust edge', '#a96846', '#a45e3c', '#ae6e4b'], desert: ['Light orange ground', '#eba84b', '#e19843', '#f2b655'], sulfur: ['Yellow cores', '#f9d376', '#f6c869', '#fde78c'] },
  magda: { desert: ['Dusty pink ground', '#bc9990', '#b8958c', '#c1a196'], rock: ['Maroon rock', '#a08786', '#967d7c', '#a89391'], dunes: ['Peach ground', '#caaea4', '#c9ada3', '#cbb2a9'], frost: ['Blue frost', '#85a2ab', '#7498a3', '#8da8b1'], regolith: ['Blue-grey ground', '#a0a0a6', '#989b9f', '#aaa5af'], basalt: ['Dark grey veins', '#8d878e', '#867f86', '#908a91'] },
  ita: { basalt: ['Charcoal ground', '#635c5b', '#5a5252', '#706866'], rock: ['Grey rock', '#88817d', '#7c7572', '#948d89'], regolith: ['Grey-green ground', '#a09e97', '#9c9993', '#aaa7a0'], desert: ['Dusty red ground', '#aa8b84', '#a2837b', '#ad8f89'], iron: ['Orange-red edge', '#b88c80', '#b08275', '#c0968a'], frost: ['Pale streaks', '#b6b6ad', '#a9a9a1', '#c3c5bb'] },
  cellin: { ash: ['Pale ash', '#acafb3', '#a4a6ab', '#b6b9be'], rock: ['Rock', '#929499', '#898b90', '#9da0a4'], regolith: ['Dark dust', '#7f8185', '#73757a', '#87888d'], basalt: ['Dark rock', '#606165', '#545457', '#6c6d71'] },
  daymar: { desert: ['Desert', '#c0b0a6', '#b8a9a0', '#c8b7ab'], dunes: ['Pale sand', '#d4c2b6', '#ccbaae', '#dccdc1'], rock: ['Rock', '#ab9e96', '#a4978f', '#b2a59c'], salt: ['White ground', '#e7e3dd', '#e1dbd3', '#ede9e3'] },
  yela: { snow: ['Snow', '#fdfdfd', '#f6f7f8', '#ffffff'], ice: ['Ice', '#9ea8aa', '#939d9f', '#aab3b7'], frost: ['Frost', '#bec7ca', '#b4bec2', '#cdd4d6'], rock: ['Rock', '#848c8f', '#7a8285', '#8e9799'] },
  arccorp: { rock: ['Rock', '#978182', '#8e797a', '#9f8a8b'], iron: ['Reddish ground', '#8b7273', '#886d6e', '#907475'], basalt: ['Dark ground', '#807675', '#7c7272', '#847878'] },
  lyria: { ice: ['Dirty ice', '#8f98a6', '#838c9a', '#9aa3b1'], snow: ['Snow', '#fafbfe', '#eff3f9', '#ffffff'], frost: ['Frost', '#bdc2ca', '#b1b6bf', '#c9cdd5'], rock: ['Dark rock', '#6d7683', '#626c7b', '#757e8b'] },
  wala: { regolith: ['Dust', '#8e9196', '#84888c', '#9a9da1'], rock: ['Rock', '#787b7f', '#6e6f73', '#808488'], ash: ['Pale ground', '#cfd2d6', '#c3c7cb', '#dbdde1'] },
  microtech: { snow: ['Snow', '#fdfefe', '#f9f9fa', '#ffffff'], frost: ['Frost', '#d2d5d8', '#c5c9ce', '#dee0e1'], tundra: ['Tundra', '#7d715b', '#796d58', '#827762'], water: ['Water', '#617e9d', '#5d7a99', '#6884a0'], rock: ['Rock', '#7a7c88', '#747883', '#848690'] },
  calliope: { rock: ['Rock', '#6a7075', '#5f6469', '#757a7f'], snow: ['Snow', '#e8e9ed', '#e1e2e6', '#ecedf1'], frost: ['Frost', '#bec1c5', '#b1b5b9', '#caccd0'], regolith: ['Brown ground', '#818488', '#797d83', '#8f9192'] },
  clio: { water: ['Ocean', '#6a9290', '#699190', '#6f9590'], snow: ['Snow', '#fcfcfc', '#f8f7f7', '#ffffff'], rock: ['Rock', '#858181', '#7d7a7b', '#908988'], ice: ['Dirty ice', '#bab9b9', '#afadad', '#c5c5c5'] },
  euterpe: { ice: ['Frozen sea', '#c3c6ce', '#c0c3cc', '#caccd3'], snow: ['Snow', '#f9fafb', '#f1f3f4', '#fefefe'], rock: ['Rock', '#727c7b', '#6a7271', '#7d8887'], frost: ['Frost', '#a2aaa9', '#959e9e', '#afb6b5'] },
  'pyro-i': { rock: ['Rock', '#5a6167', '#505860', '#626970'], ash: ['Blue-grey ground', '#637686', '#5c6e7f', '#6c7f92'], basalt: ['Charred rock', '#313c47', '#26303a', '#394450'], crystal: ['Blue ground', '#5083a0', '#487995', '#558cac'] },
  monox: { iron: ['Red ground', '#ad5f57', '#a15650', '#ba655c'], desert: ['Desert', '#c68876', '#bd7d6e', '#d0947d'], rock: ['Dark rock', '#855d57', '#775751', '#91635c'], dunes: ['Pale sand', '#d3b0a8', '#cca59d', '#d8bcb5'] },
  bloom: { rock: ['Dark rock', '#615f5f', '#585757', '#6a6a68'], snow: ['Snow', '#fefefe', '#fcfcfc', '#ffffff'], savanna: ['Yellow ground', '#e3b836', '#d5ae3b', '#eec02f'], scrub: ['Brown ground', '#907d4d', '#82714b', '#9f894e'], water: ['Water', '#95aa9f', '#8f9692', '#99b3a6'] },
  'pyro-iv': { water: ['Sea', '#479087', '#479087', '#499187'], iron: ['Red ground', '#985c4d', '#925046', '#a06657'], scrub: ['Brown ground', '#a38376', '#9b786c', '#a88d80'], rock: ['Dark rock', '#6b625d', '#605c58', '#766a63'], regolith: ['Pale ground', '#aa9b8f', '#a49387', '#aea399'] },
  terminus: { rock: ['Rock', '#939493', '#8b8d8b', '#9b9d9b'], frost: ['Frost', '#b6bcba', '#acb2b1', '#c1c8c5'], ice: ['Pale ice', '#cbd8d7', '#c5cfcd', '#d4e4e3'], regolith: ['Dark ground', '#7f8486', '#767b7e', '#858a8a'] },
  ignis: { rock: ['Rock', '#9f816d', '#987b68', '#a98a71'], desert: ['Desert', '#caa988', '#bd9b7e', '#d6b490'], dunes: ['Pale sand', '#ddc09c', '#d8b895', '#e9c9a4'], frost: ['Blue-green ground', '#c1d0c0', '#bac7b6', '#c8d6c7'] },
  vatra: { rock: ['Rock', '#7d7a79', '#727071', '#87817e'], basalt: ['Dark rock', '#605d60', '#514f54', '#686566'], iron: ['Red-brown ground', '#8a736c', '#7e6962', '#967b74'], oil: ['Dark lakes', '#424246', '#3b3b3d', '#48474c'] },
  adir: { regolith: ['Grey dust', '#a0a7aa', '#949c9f', '#acb2b6'], ash: ['White ground', '#d7d7d8', '#cbcccd', '#dedede'], rock: ['Rock', '#777e83', '#6c7277', '#818a8e'], basalt: ['Obsidian', '#4c4d4f', '#3e4041', '#535657'], iron: ['Red rock', '#7a6668', '#735d60', '#886c6f'] },
  fairo: { iron: ['Red ground', '#b35440', '#aa4b39', '#c15e48'], rock: ['Dark red rock', '#974335', '#843b2f', '#a04c3a'], desert: ['Pale red ground', '#e48a6e', '#da7c62', '#ed9676'], dunes: ['Pale sand', '#f2b7a0', '#ecac94', '#f8c3af'], water: ['Blood-red ocean', '#5d2d37', '#5b2c36', '#69332e'] },
  fuego: { sulfur: ['Yellow ground', '#f5dab3', '#edd1ab', '#fce4bf'], dunes: ['Sand', '#dcc39e', '#ccb998', '#e8cda5'], rock: ['Rock', '#af9f82', '#a2937d', '#b8a684'], basalt: ['Dark ground', '#857f70', '#6d685c', '#958e7d'] },
  vuur: { regolith: ['Grey-brown soil', '#685f52', '#554e43', '#7d7466'], rock: ['Dark gravel', '#5e4d3e', '#4a3c30', '#7a6857'], desert: ['Orange sand', '#a3764a', '#83603c', '#bd9062'], dunes: ['Brown sand', '#66503f', '#554334', '#776150'], basalt: ['Dark rock', '#3f3932', '#302b25', '#554e46'], iron: ['Rust rock', '#74492f', '#5a3825', '#8f6242'] },
}
/** Worlds without a surface map. Their tones were read off the clearest screenshots and made a little lighter, so they are estimates. */
export const TONES_ESTIMATED = new Set(['vuur'])
export const toneOf = (bodyId: string | null | undefined, id: BiomeId) => (bodyId ? WORLD_TONES[bodyId]?.[id] : undefined)
/** What a biome is called on a world, and its colour there. */
export const labelOn = (bodyId: string | null | undefined, id: BiomeId) => toneOf(bodyId, id)?.[0] ?? BIOMES[id].label
export const colorOn = (bodyId: string | null | undefined, id: BiomeId) => toneOf(bodyId, id)?.[1] ?? BIOMES[id].color
