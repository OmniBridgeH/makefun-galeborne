// Every sound, synthesised live with the Web Audio API: sea, wind, cannon, splash, coins, bell.

export function createSoundBoard() {
  const board = { context: null, master: null, sea: null, wind: null, noise: null, muted: false };

  board.start = () => {
    if (board.context) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    board.context = context;
    board.master = context.createGain();
    board.master.gain.value = board.muted ? 0 : 0.7;
    board.master.connect(context.destination);
    board.noise = makeNoiseBuffer(context, 3);
    board.sea = makeNoiseBed(context, board.master, board.noise, 'lowpass', 420, 0.16);
    board.wind = makeNoiseBed(context, board.master, board.noise, 'bandpass', 1300, 0.03);
  };

  board.toggleMute = () => {
    board.muted = !board.muted;
    if (board.master) board.master.gain.setTargetAtTime(board.muted ? 0 : 0.7, board.context.currentTime, 0.05);
    return board.muted;
  };

  board.updateAmbience = (windKnots, storm) => {
    if (!board.context) return;
    const t = board.context.currentTime;
    board.sea.gain.gain.setTargetAtTime(0.12 + storm * 0.2, t, 0.5);
    board.wind.gain.gain.setTargetAtTime(0.015 + (windKnots / 30) * 0.05 + storm * 0.08, t, 0.5);
    board.wind.filter.frequency.setTargetAtTime(900 + windKnots * 40 + storm * 600, t, 0.8);
  };

  board.cannon = (distance = 0) => {
    if (!board.context) return;
    const level = 1 / (1 + distance / 220);
    const t = board.context.currentTime;
    const thump = board.context.createOscillator();
    const thumpGain = board.context.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(110, t);
    thump.frequency.exponentialRampToValueAtTime(34, t + 0.5);
    thumpGain.gain.setValueAtTime(0.9 * level, t);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    thump.connect(thumpGain).connect(board.master);
    thump.start(t);
    thump.stop(t + 0.75);
    burst(board, 'lowpass', 900, 0.55 * level, 0.45);
  };

  board.splash = (distance = 0) => burst(board, 'bandpass', 700, 0.25 / (1 + distance / 200), 0.6);

  board.splinter = (distance = 0) => burst(board, 'highpass', 2200, 0.35 / (1 + distance / 200), 0.25);

  board.thunder = () => burst(board, 'lowpass', 220, 0.8, 2.6);

  board.coin = () => chime(board, [1318, 1760, 2093], 0.07, 0.18);

  board.bell = () => chime(board, [523, 784, 1046], 0.0, 0.22, 2.2);

  board.tick = () => chime(board, [880], 0, 0.06, 0.08);

  return board;
}

function makeNoiseBuffer(context, seconds) {
  const buffer = context.createBuffer(1, context.sampleRate * seconds, context.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 1234567;
  for (let i = 0; i < data.length; i += 1) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    data[i] = seed / 2147483648 - 1;
  }
  return buffer;
}

function makeNoiseBed(context, out, noise, type, frequency, gainValue) {
  const source = context.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  const gain = context.createGain();
  gain.gain.value = gainValue;
  source.connect(filter).connect(gain).connect(out);
  source.start();
  return { source, filter, gain };
}

function burst(board, type, frequency, level, decay) {
  if (!board.context) return;
  const t = board.context.currentTime;
  const source = board.context.createBufferSource();
  source.buffer = board.noise;
  const filter = board.context.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  const gain = board.context.createGain();
  gain.gain.setValueAtTime(level, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + decay);
  source.connect(filter).connect(gain).connect(board.master);
  source.start(t, Math.random() * 2);
  source.stop(t + decay + 0.05);
}

function chime(board, notes, step, level, decay = 0.4) {
  if (!board.context) return;
  const t0 = board.context.currentTime;
  notes.forEach((frequency, i) => {
    const t = t0 + i * step;
    const osc = board.context.createOscillator();
    const gain = board.context.createGain();
    osc.type = 'triangle';
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + decay);
    osc.connect(gain).connect(board.master);
    osc.start(t);
    osc.stop(t + decay + 0.05);
  });
}
