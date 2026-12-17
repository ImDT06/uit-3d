// Am thanh tong hop bang Web Audio (khong can file am thanh)
import { useSettings } from "./settings";

let ctx = null;
let noise = null;

export function unlockAudio() {
  if (ctx) {
    if (ctx.state === "suspended") ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  // 1 giay nhieu trang dung lai cho moi tieng
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  if (ambWanted) startAmbience();
}

// ---------------------------------------------------------------- am thanh nen (gio + chim hot)
let amb = null;
let ambWanted = false;

export function setAmbience(on) {
  ambWanted = on;
  if (on) startAmbience();
  else stopAmbience();
}

function startAmbience() {
  if (!ctx || amb) return;
  const master = ctx.createGain();
  master.gain.value = useSettings.getState().volume;
  master.connect(ctx.destination);
  // gio: nhieu trang lap, loc thap, to nho theo tung con
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 380;
  lp.Q.value = 0.4;
  const wg = ctx.createGain();
  wg.gain.value = 0;
  src.connect(lp).connect(wg).connect(master);
  src.start();
  const gust = () => {
    const t = ctx.currentTime;
    wg.gain.setTargetAtTime(0.02 + Math.random() * 0.045, t, 1.6);
    lp.frequency.setTargetAtTime(260 + Math.random() * 420, t, 1.8);
  };
  gust();
  const gustTimer = setInterval(gust, 2600);
  // chim hot: chuoi 2-5 not ngan, cao do luot len/xuong, vi tri trai/phai ngau nhien
  let birdTimer = null;
  const chirp = () => {
    if (ctx.state === "running") {
      const t0 = ctx.currentTime;
      const base = 2300 + Math.random() * 2000;
      const k = 2 + Math.floor(Math.random() * 4);
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (pan) pan.pan.value = Math.random() * 1.6 - 0.8;
      const out = ctx.createGain();
      out.gain.value = 0.35 + Math.random() * 0.5; // gan / xa
      (pan ? out.connect(pan).connect(master) : out.connect(master));
      for (let i = 0; i < k; i++) {
        const t = t0 + i * (0.09 + Math.random() * 0.08);
        const dur = 0.05 + Math.random() * 0.09;
        const o = ctx.createOscillator();
        o.type = "sine";
        const f = base * (0.9 + Math.random() * 0.25);
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.35 : 0.75), t + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.045, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + dur + 0.02);
      }
    }
    birdTimer = setTimeout(chirp, 1200 + Math.random() * 4800);
  };
  birdTimer = setTimeout(chirp, 800);
  const unsub = useSettings.subscribe((s) => master.gain.setTargetAtTime(s.volume, ctx.currentTime, 0.1));
  amb = {
    stop: () => {
      clearInterval(gustTimer);
      clearTimeout(birdTimer);
      unsub();
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
      setTimeout(() => {
        src.stop();
        master.disconnect();
      }, 1500);
    },
  };
}

function stopAmbience() {
  amb?.stop();
  amb = null;
}

function burst({ freq, q = 1, dur, gain, type = "lowpass", pitchJitter = 0.15 }) {
  const vol = useSettings.getState().volume;
  if (!ctx || ctx.state !== "running" || vol <= 0) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 1 + (Math.random() - 0.5) * pitchJitter;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq * (1 + (Math.random() - 0.5) * pitchJitter);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain * vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

export const sfx = {
  step: (run) => burst({ freq: run ? 900 : 700, q: 0.8, dur: run ? 0.09 : 0.11, gain: run ? 0.35 : 0.25 }),
  jump: () => burst({ freq: 1400, q: 0.7, dur: 0.18, gain: 0.18, type: "bandpass" }),
  land: (strength = 1) => burst({ freq: 320, q: 0.9, dur: 0.16, gain: Math.min(0.3 + strength * 0.25, 0.7) }),
  click: () => burst({ freq: 2500, q: 2, dur: 0.04, gain: 0.15, type: "bandpass", pitchJitter: 0 }),
};
