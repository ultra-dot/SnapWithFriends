let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (Ctor) {
      audioCtx = new Ctor()
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {})
  }
  return audioCtx
}

export function playCountdownBeep(isFinalTick = false): void {
  const ctx = getAudioContext()
  if (!ctx) return

  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(isFinalTick ? 880 : 620, ctx.currentTime)

  gain.gain.setValueAtTime(0.001, ctx.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14)

  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start()
  osc.stop(ctx.currentTime + 0.15)
}

export function playShutterSound(): void {
  const ctx = getAudioContext()
  if (!ctx) return

  // Crisp mechanical DSLR-like shutter burst (short filtered noise + click)
  const duration = 0.09
  const sampleCount = Math.floor(ctx.sampleRate * duration)
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate)
  const data = buffer.getChannelData(0)

  for (let i = 0; i < sampleCount; i++) {
    const env = Math.exp(-i / (sampleCount * 0.28))
    data[i] = (Math.random() * 2 - 1) * env
  }

  const noise = ctx.createBufferSource()
  noise.buffer = buffer

  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.setValueAtTime(1800, ctx.currentTime)
  filter.Q.setValueAtTime(1.1, ctx.currentTime)

  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.45, ctx.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration)

  noise.connect(filter)
  filter.connect(gain)
  gain.connect(ctx.destination)
  noise.start()
}
