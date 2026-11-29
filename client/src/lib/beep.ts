/**
 * A short alert tone for G8 (US-37), made with Web Audio so no sound file is needed. Browsers
 * keep audio suspended until the page has had a click, so `unlockSound` runs on the first one
 * (and on the sound toggle); until then a beep stays silent, never broken.
 */
let context: AudioContext | undefined;

function audio(): AudioContext | undefined {
  const Context = window.AudioContext;
  if (typeof Context !== 'function') return undefined;
  try {
    context ??= new Context();
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
    return context;
  } catch {
    return undefined;
  }
}

/** Called from a click: lets later beeps play. */
export function unlockSound(): void {
  audio();
}

export function beep(): void {
  const ctx = audio();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(880, now);
    oscillator.frequency.setValueAtTime(660, now + 0.15);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.4);
  } catch {
    // No sound: the card and the event still show it.
  }
}
