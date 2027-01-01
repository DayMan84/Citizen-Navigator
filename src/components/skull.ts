import '@/styles/skull.css'

const BONE = '#e4e9ec'
const DARK = '#0a0f15'

/** Our own drawing of a skull, 24 units across and centred on the origin. The jaw chatters and the eyes glow. */
export const SKULL = `<g class="skull" stroke-linejoin="round">
<g class="skull-jaw"><path d="M-5.6 5.4H5.6L4.9 9.6Q4.5 11.2 2.9 11.2H-2.9Q-4.5 11.2 -4.9 9.6Z" fill="${BONE}" stroke="${DARK}" stroke-width=".7"/><path d="M-2.6 6.2V8.6M0 6.2V8.6M2.6 6.2V8.6" stroke="${DARK}" stroke-width=".9" fill="none"/></g>
<path d="M0 -11.4C6.6 -11.4 10.2 -7.2 10.2 -2.2C10.2 .8 9 2.6 7.2 3.6L6.5 6.8H-6.5L-7.2 3.6C-9 2.6 -10.2 .8 -10.2 -2.2C-10.2 -7.2 -6.6 -11.4 0 -11.4Z" fill="${BONE}" stroke="${DARK}" stroke-width=".7"/>
<path d="M-7.6 -1.6Q-7.4 -4.4 -4.4 -4.2Q-1.6 -4 -1.7 -1.2Q-2 1.6 -4.8 1.5Q-7.6 1.4 -7.6 -1.6ZM7.6 -1.6Q7.4 -4.4 4.4 -4.2Q1.6 -4 1.7 -1.2Q2 1.6 4.8 1.5Q7.6 1.4 7.6 -1.6ZM0 .9L1.5 3.7H-1.5Z" fill="${DARK}"/>
<path d="M-3.9 4.9V6.8M-1.3 4.9V6.8M1.3 4.9V6.8M3.9 4.9V6.8" stroke="${DARK}" stroke-width=".9" fill="none"/>
<g class="skull-eyes" fill="#ff4a3c"><circle cx="-4.6" cy="-1.4" r="1.35"/><circle cx="4.6" cy="-1.4" r="1.35"/></g>
</g>`
