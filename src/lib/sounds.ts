let audioContext: AudioContext | null = null

function getContext() {
    if (typeof window === 'undefined') return null
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    audioContext ??= new Ctor()
    return audioContext
}

/** Browsers only allow sound after the user has interacted with the page once. */
export function unlockAudioOnFirstInteraction() {
    const unlock = () => {
        getContext()?.resume()
        window.removeEventListener('pointerdown', unlock)
        window.removeEventListener('keydown', unlock)
    }
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
}

function tone(ctx: AudioContext, frequency: number, start: number, duration: number, type: OscillatorType = 'sine', volume = 0.25) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(frequency, start)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(start + duration + 0.05)
}

function play(pattern: (ctx: AudioContext, t: number) => void) {
    const ctx = getContext()
    if (!ctx) return
    ctx.resume().then(() => pattern(ctx, ctx.currentTime + 0.05)).catch(() => undefined)
}

/** Voting has started: bright rising alarm, repeated twice. */
export const playStartAlarm = () => play((ctx, t) => {
    for (let round = 0; round < 2; round++) {
        [523, 659, 784, 1047].forEach((f, i) => tone(ctx, f, t + round * 0.9 + i * 0.16, 0.22, 'triangle', 0.3))
    }
})

/** Last minute: urgent repeated beeps. */
export const playFinalMinuteAlarm = () => play((ctx, t) => {
    for (let i = 0; i < 6; i++) tone(ctx, i % 2 ? 880 : 988, t + i * 0.22, 0.16, 'square', 0.18)
})

/** Voting has ended: low falling tone. */
export const playEndAlarm = () => play((ctx, t) => {
    [660, 523, 392].forEach((f, i) => tone(ctx, f, t + i * 0.35, 0.5, 'sine', 0.3))
})
