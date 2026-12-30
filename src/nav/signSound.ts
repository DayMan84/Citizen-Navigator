/** The recorded chimes, when the files are there. A copy without them makes its own for the sign. */
let sign: string | undefined, cabin: string | undefined
try {
  sign = Object.values(import.meta.glob<string>('/src/sounds/*tritone*.{wav,mp3}', { query: '?url', import: 'default', eager: true }))[0]
  cabin = Object.values(import.meta.glob<string>(['/src/sounds/*chime*.{wav,mp3}', '!/src/sounds/*tritone*'], { query: '?url', import: 'default', eager: true }))[0]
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

function play(url: string, instead: () => void) {
  const sound = new Audio(url)
  sound.volume = 0.6
  void sound.play().catch(instead)
}

export function playSign() {
  try {
    if (sign) play(sign, chime)
    else chime()
  } catch { /* No sound device. The sign still shows. */ }
}

/** The cabin calls the pilot when everyone is aboard. Silent without the recording. */
export function playCabin() {
  try {
    if (cabin) play(cabin, () => {})
  } catch { /* No sound device. The message still shows. */ }
}
