/** Saves a file in the player's downloads. */
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export const downloadJson = (text: string, name: string) => downloadBlob(new Blob([text], { type: 'application/json' }), name)
