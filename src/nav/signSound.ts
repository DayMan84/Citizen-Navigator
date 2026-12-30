/** John's chime, when the file is there. A copy without it makes a similar one. */
let url: string | undefined
try {
  url = Object.values(import.meta.glob<string>('/src/sounds/beep-tone.mp3', { query: '?url', import: 'default', eager: true }))[0]
} catch { /* Outside Vite, as in the tests. */ }

let context: AudioContext | undefined
function chime() {
  context ??= new AudioContext()
  void context.resume()
  const start = context.currentTime + 0.02
  for (const [i, pitch] of [784, 622].entries()) {
    const tone = context.createOscillator(), level = context.createGain()
    tone.frequency.value = pitch
    level.gain.setValueAtTime(0, start + i * 0.38)
    level.gain.linearRampToValueAtTime(0.22, start + i * 0.38 + 0.015)
    level.gain.exponentialRampToValueAtTime(0.001, start + i * 0.38 + 0.8)
    tone.connect(level).connect(context.destination)
    tone.start(start + i * 0.38)
    tone.stop(start + i * 0.38 + 0.85)
  }
}

export function playSign() {
  try {
    if (!url) return chime()
    const sound = new Audio(url)
    sound.volume = 0.6
    void sound.play().catch(chime)
  } catch { /* No sound device. The sign still shows. */ }
}
