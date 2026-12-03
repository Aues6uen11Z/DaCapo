import { useEffect, useId, useRef } from "react";
import { useApp } from "@/store/app";

// Reference coordinates relative to the shared wing root (674, 260); keep the fork and gaps intact.
const UPPER = "M0 -4 C-14 -26 -49 -81 -64 -98 C-74 -112 -85 -120 -95 -121 C-94 -104 -90 -89 -84 -76 C-119 -104 -152 -122 -177 -130 C-162 -110 -142 -98 -118 -89 C-142 -96 -174 -106 -196 -107 C-180 -90 -150 -78 -121 -69 L-100 -51 Q-67 -45 -42 -21 L-32 -21 Q-14 -10 0 -4Z";
const MIDDLE = "M0 0 C-32 -11 -54 -23 -78 -27 C-108 -34 -132 -25 -166 -32 Q-125 -5 -87 -3 L-49 6 Q-65 13 -95 17 Q-71 23 -49 17 L-59 25 Q-26 23 0 0Z";
const LOWER = "M0 5 Q-13 7 -28 12 L-18 15 C-43 28 -55 55 -65 80 C-45 65 -28 39 -15 31 Q-3 19 0 5Z";

const RIBBONS = [
  { root: [137, 27], length: 128, rise: 23, arc: -23, sway: 2.5, span: 7.1, speed: 2.6, offset: 0, sparks: 41,
    veil: "204 87 218", heat: "255 145 215", rim: "255 217 250", haze: "147 83 229" },
  { root: [136, 31], length: 36, rise: 31, arc: -14, sway: 1.55, span: 3.1, speed: 2.9, offset: 2.1, sparks: 9,
    veil: "173 96 226", heat: "244 147 222", rim: "255 221 251", haze: "126 87 227" },
  { root: [116, 14], length: 49, rise: -14, arc: 5, sway: 1.45, span: 3.15, speed: 2.3, offset: 4.4, sparks: 10,
    veil: "151 106 227", heat: "228 145 241", rim: "247 214 255", haze: "119 87 225" },
] as const;

const SECTIONS = 24;
const ink = (color: string, alpha: number) => `rgb(${color} / ${alpha})`;
const TAU = Math.PI * 2;
const smooth = (lo: number, hi: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return u * u * (3 - 2 * u);
};
const tipRamp = (root: string, tip: string) => {
  const from = root.split(" ").map(Number), to = tip.split(" ").map(Number);
  return Array.from({ length: SECTIONS + 1 }, (_, i) => {
    const t = smooth(.43, .9, i / SECTIONS);
    return from.map((c, j) => Math.round(c + (to[j] - c) * t)).join(" ");
  });
};
const RIBBON_COLORS = RIBBONS.map(({ haze, veil, heat, rim }) => ({
  haze: tipRamp(haze, "111 79 228"),
  veil: tipRamp(veil, "127 77 230"),
  heat: tipRamp(heat, "156 107 253"),
  rim: tipRamp(rim, "198 157 255"),
}));
const STOP_COLORS = {
  light: ["228 84 200", "242 138 220", "142 96 240", "182 150 252", "112 74 210"],
  dark: ["255 255 255", "255 194 242", "206 180 255", "186 226 255", "150 118 255"],
} as const;

function star4(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, rotation = 0) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? radius * .2 : radius, a = rotation + i * Math.PI / 4;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
}

// Keep the original stop burst on its own layer so it outlives the wing fade.
function releaseDust(width: number, cx: number, cy: number) {
  if (width < 150) return [];
  const R = Math.random;
  const reach = Math.min(138, Math.max(88, cx - 102));
  return Array.from({ length: 24 }, () => {
    const shard = R() >= .75;
    const u = shard ? .72 + R() * .28 : .18 + R() * .76, k = 1 - u;
    const x = cx - reach * (1.02 * u - .02 * u ** 3);
    const y = cy + 2 * k ** 3 + 16.5 * k * k * u - 10.8 * k * u * u + 1.2 * u ** 3;
    const dx = -reach * (1.02 - .06 * u * u), dy = 10.5 * k * k - 54.6 * k * u + 14.4 * u * u;
    const norm = Math.hypot(dx, dy);
    const span = 6.2 * k ** .72, side = R() < .68 ? 1 : -1;
    const along = (shard ? 10 : 7) + R() * 15, lift = (2 + R() * 5.5) * side;
    const pick = R(), kind = shard ? 3 : pick < .52 ? 0 : pick < .82 ? 1 : 2;
    const size = kind === 0 ? .55 + R() * .65 : kind === 1 ? 1 + R() * .95 : kind === 2 ? 1.8 + R() * 1.5 : 2 + R() * 2.3;
    return {
      x: x + (shard ? (R() - .5) * 3 : -dy / norm * span * side),
      y: y + (shard ? (R() - .5) * span * 2 : dx / norm * span * side),
      vx: (dx * along - (shard ? 0 : dy * lift)) / norm,
      vy: dy * along / norm + (shard ? (R() - .5) * 5 : dx * lift / norm),
      age: 0, ttl: shard ? .7 + R() * .9 : .9 + R() * 1.1, kind, size,
      tone: Math.floor(R() * 4), tw: 5 + R() * 8, ph: R() * TAU,
      rot: kind === 2 ? (R() - .5) * .45 : kind === 3 ? (R() - .5) * .7 : R() * TAU,
      spin: kind === 1 ? (R() - .5) * 2.6 : 0,
    };
  });
}

/** `anchor` is the button centre measured from the header's right and top edges. */
export function StarTrail({ active, pulseKey, anchor }: { active: boolean; pulseKey: string; anchor: { x: number; y: number } }) {
  const id = `wing${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const reduced = useApp((s) => s.reduceMotion);
  const paused = useApp((s) => s.settingsOpen || Boolean(s.update.phase));
  const canvas = useRef<HTMLCanvasElement>(null);
  const exitCanvas = useRef<HTMLCanvasElement>(null);
  const dust = useRef<ReturnType<typeof releaseDust>>([]);
  const wasActive = useRef(active);
  const elapsed = useRef(0);

  useEffect(() => {
    const stopped = wasActive.current && !active;
    wasActive.current = active;
    if (!stopped && !dust.current.length) return;
    const canvas = exitCanvas.current!;
    const ctx = canvas.getContext("2d")!;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (stopped && !reduced && !media.matches) {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dust.current = releaseDust(width, width - anchor.x, anchor.y);
    }
    const clear = () => ctx.clearRect(0, 0, canvas.width, canvas.height);
    let frame = 0, previous = 0;
    const tick = (now: number) => {
      const dt = Math.min(.05, (now - previous) / 1000), drag = Math.exp(-dt * 1.05);
      previous = now;
      clear();
      const dark = document.documentElement.classList.contains("dark");
      const palette = dark ? STOP_COLORS.dark : STOP_COLORS.light;
      ctx.globalCompositeOperation = dark ? "lighter" : "source-over";
      for (let i = dust.current.length - 1; i >= 0; i--) {
        const d = dust.current[i];
        d.age += dt;
        if (d.age >= d.ttl) { dust.current.splice(i, 1); continue; }
        const t = elapsed.current + d.age, p = d.age / d.ttl;
        d.vx = (d.vx + Math.sin(t * 1.8 + d.ph) * 5 * dt) * drag;
        d.vy = (d.vy + Math.cos(t * 1.5 + d.ph * 1.6) * 4.5 * dt) * drag;
        d.x += d.vx * dt; d.y += d.vy * dt; d.rot += d.spin * dt;
        const pulse = Math.sin(t * d.tw + d.ph);
        const tw = d.kind === 2 ? .32 + .68 * pulse ** 2 : .74 + .26 * pulse;
        ctx.fillStyle = ink(palette[d.kind === 3 ? 4 : d.tone], smooth(0, .14, p) * (1 - smooth(.48, 1, p)) * tw);
        if (d.kind === 0) {
          ctx.beginPath(); ctx.arc(d.x, d.y, d.size, 0, TAU); ctx.fill();
        } else if (d.kind === 2) {
          star4(ctx, d.x, d.y, d.size * (.62 + .38 * tw), d.rot);
        } else {
          const shard = d.kind === 3;
          const w = d.size * (shard ? .5 : .66), h = shard ? .7 : d.size;
          ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot + (shard ? Math.atan2(d.vy, d.vx) : 0));
          ctx.beginPath(); ctx.moveTo(0, -h); ctx.lineTo(w, 0); ctx.lineTo(0, h); ctx.lineTo(-w, 0);
          ctx.closePath(); ctx.fill(); ctx.restore();
        }
      }
      if (dust.current.length) frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (reduced || media.matches) { dust.current = []; clear(); return; }
      if (paused || document.hidden || !dust.current.length) return;
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    };
    sync();
    media.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [active, anchor.x, anchor.y, paused, reduced]);

  useEffect(() => {
    const context = canvas.current!.getContext("2d")!;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    context.setTransform(2, 0, 0, 2, 0, 0);
    const draw = (seconds: number) => {
      context.clearRect(0, 0, 160, 50);
      for (const [index, ribbon] of RIBBONS.entries()) {
        const colors = RIBBON_COLORS[index];
        const [rootX, rootY] = ribbon.root;
        const time = seconds * ribbon.speed + ribbon.offset;
        const sample = (u: number) => {
          // A small lag toward the tip keeps the ribbon drifting as a whole.
          const drift = Math.sin(time * .78 - u * 1.4);
          const x = rootX - u * ribbon.length;
          const y = rootY + u * (ribbon.rise + ribbon.arc * u) + ribbon.sway * u * (2 - u) * drift;
          const width = ribbon.span * (.23 + Math.sin(Math.PI * u)) * (1 - .48 * u);
          const fade = Math.min(1, .26 + u * 8, (1 - u) * 4) * (1 - .46 * u) * Math.max(0, Math.min(1, (50 - y) / 8));
          const fray = Math.sin(u * 16 - time) * (.04 + .09 * u);
          const ember = .5 + .5 * Math.sin(u * 10 - time * 1.1);
          return { x, y, width, fade, fray, ember };
        };
        const sections = Array.from({ length: SECTIONS + 1 }, (_, i) => sample(i / SECTIONS));
        const band = (ramp: string[], half: number, shift: number, blur: string, opacity: (ember: number) => number, curl = 0) => {
          const wash = context.createLinearGradient(rootX, 0, rootX - ribbon.length, 0);
          context.beginPath();
          for (const [i, s] of sections.entries()) {
            const u = i / SECTIONS;
            wash.addColorStop(u, ink(ramp[i], s.fade * opacity(s.ember)));
            context.lineTo(s.x, s.y + s.width * (shift - curl * u ** 3 - half * (1 + s.fray)));
          }
          for (let i = SECTIONS; i >= 0; i--) {
            const s = sections[i];
            context.lineTo(s.x, s.y + s.width * (shift - curl * (i / SECTIONS) ** 3 + half * (1 - .6 * s.fray)));
          }
          context.closePath();
          context.fillStyle = wash;
          context.filter = blur;
          context.fill();
        };
        band(colors.haze, 1.48, .22, "blur(5px)", () => .28);
        band(colors.veil, 1, .1, "blur(2px)", (ember) => .3 + .14 * ember);
        band(colors.heat, .64, -.17, "blur(1.8px)", (ember) => .26 + .3 * ember);
        band(colors.rim, .21, -.52, "blur(1px)", (ember) => .2 + .46 * ember ** 2, 1.5);
        if (ribbon === RIBBONS[0]) {
          const base = sample(.69), bend = sample(.84), tip = sample(.97);
          const tipY = tip.y + 7.5 + .7 * Math.sin(time * .78 - 1.7);
          const light = context.createLinearGradient(base.x, 0, tip.x, 0);
          light.addColorStop(0, ink(ribbon.heat, 0));
          light.addColorStop(.38, ink(colors.heat[Math.round(.8 * SECTIONS)], .46));
          light.addColorStop(.77, ink(colors.rim[SECTIONS], .56));
          light.addColorStop(1, ink(colors.rim[SECTIONS], 0));
          context.beginPath();
          context.moveTo(base.x, base.y + base.width * .44);
          context.quadraticCurveTo(bend.x, bend.y + 5.4, tip.x, tipY);
          context.quadraticCurveTo(bend.x, bend.y + 8.5, base.x, base.y + base.width * .85);
          context.closePath();
          context.fillStyle = light;
          context.filter = "blur(.7px)";
          context.fill();
        }
        context.filter = "none";
        for (let i = 0; i < ribbon.sparks; i++) {
          const u = (seconds / (2.45 + i % 5 * .25) + i * .618 + ribbon.offset) % 1;
          const { x, y, width, fade } = sample(u);
          const starY = y + (width + u * 2) * Math.sin(i * 7.3) * (1 + u * .65);
          const flicker = .33 + .67 * Math.sin(seconds * 3.7 + i * 2) ** 2;
          const alpha = fade * flicker * Math.min(1, u * 9) * .92;
          const size = .3 + i % 5 * .1;
          const color = i % 4 === 0 ? "215 224 255" : "255 232 251";
          context.fillStyle = ink(color, alpha);
          context.beginPath();
          context.ellipse(x, starY, size, size * .78, 0, 0, Math.PI * 2);
          context.fill();
          if (i % 9 === 0) {
            context.fillStyle = ink(color, alpha * .78);
            star4(context, x, starY, 1.05 + .75 * flicker);
          }
        }
      }
    };
    let frame = 0;
    let previous = performance.now();
    const tick = (now: number) => {
      // Keep this 160 px effect at 30 fps without DOM updates.
      if (now - previous >= 1000 / 30) {
        elapsed.current += (now - previous) / 1000;
        previous = now;
        draw(elapsed.current);
      }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (reduced || media.matches) { draw(0); return; }
      if (!active || paused || document.hidden) return;
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    };
    draw(elapsed.current);
    sync();
    media.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [active, paused, reduced]);

  return (
    <>
      <div aria-hidden="true" data-wing-particles data-active={active} data-still={reduced} data-paused={paused}
        className="light-wing pointer-events-none absolute overflow-hidden"
        style={{ right: anchor.x - 8, top: anchor.y - 26, width: 160, height: 50, maxWidth: "calc(100% - 120px)" }}>
        <canvas ref={canvas} className="wing-trails absolute right-0" width="320" height="100" style={{ width: 160, height: 50 }} />
      </div>
    <svg
      aria-hidden="true"
      data-star-trail
      data-active={active}
      data-still={reduced}
      data-paused={paused}
      className="light-wing pointer-events-none absolute"
      width="160" height="50" viewBox="-700 -140 800 250" preserveAspectRatio="xMaxYMid slice"
      // Shift the shared root to the button's left rim so its small crystal branches remain visible.
      style={{ right: anchor.x - 8, top: anchor.y - 26, maxWidth: "calc(100% - 120px)" }}
    >
      <defs>
        <radialGradient id={`${id}-crystal`} cx="-69" cy="-46" r="145" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff4fe" stopOpacity=".97" />
          <stop offset=".32" stopColor="#f4e1fc" stopOpacity=".94" />
          <stop offset=".68" stopColor="#e6d2f9" stopOpacity=".9" />
          <stop offset="1" stopColor="#e7d8f7" stopOpacity=".78" />
        </radialGradient>
        <linearGradient id={`${id}-facet`} x1="-190" y1="-100" x2="-60" y2="-55" gradientUnits="userSpaceOnUse">
          <stop stopColor="#bfa0ef" stopOpacity=".63" />
          <stop offset=".45" stopColor="#c6a6f4" stopOpacity=".52" />
          <stop offset="1" stopColor="#ecd1f8" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-middle`} x1="-80" y1="-30" x2="-80" y2="25" gradientUnits="userSpaceOnUse">
          <stop stopColor="#c8a3ee" stopOpacity=".66" />
          <stop offset=".1" stopColor="#dac0f4" stopOpacity=".9" />
          <stop offset=".24" stopColor="#f4defa" stopOpacity=".95" />
          <stop offset=".55" stopColor="#fff2fd" stopOpacity=".98" />
          <stop offset=".82" stopColor="#efd6f7" stopOpacity=".9" />
          <stop offset="1" stopColor="#c6a6eb" stopOpacity=".8" />
        </linearGradient>
        <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="-170" y2="-100" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fffbff" />
          <stop offset=".55" stopColor="#ffe6fb" />
          <stop offset="1" stopColor="#fff9ff" />
        </linearGradient>
        <linearGradient id={`${id}-glow`}>
          <stop stopColor="#efabff" stopOpacity=".8" />
          <stop offset=".44" stopColor="#ec8af8" stopOpacity=".63" />
          <stop offset="1" stopColor="#f6c2ff" stopOpacity=".86" />
        </linearGradient>
        <filter id={`${id}-halo`} x="-32%" y="-45%" width="164%" height="190%">
          <feGaussianBlur stdDeviation="8" />
        </filter>
      </defs>
      <g fill={`url(#${id}-crystal)`} stroke={`url(#${id}-edge)`} strokeWidth=".45" strokeLinejoin="round">
        <g className="wing-feather wing-upper">
          <path d={UPPER} fill="none" stroke={`url(#${id}-glow)`} strokeWidth="13" filter={`url(#${id}-halo)`} />
          <path d={UPPER} vectorEffect="non-scaling-stroke" />
          <path d="M-196 -107 Q-154 -85 -118 -89 Q-93 -73 -60 -55 Q-88 -59 -121 -69 C-151 -81 -180 -93 -196 -107Z" fill={`url(#${id}-facet)`} stroke="none" />
          <path d="M-118 -89 Q-88 -75 -60 -55 M-84 -76 L-60 -55" fill="none" strokeWidth=".25" vectorEffect="non-scaling-stroke" />
        </g>
        <g className="wing-feather wing-middle" fill={`url(#${id}-middle)`}>
          <path d={MIDDLE} fill="none" stroke={`url(#${id}-glow)`} strokeWidth="13" filter={`url(#${id}-halo)`} />
          <path d={MIDDLE} vectorEffect="non-scaling-stroke" />
          <path d="M0 0 L-49 6 L-95 17 Q-55 22 0 0Z" fill="#af60db" fillOpacity=".35" stroke="none" />
          <path d="M-87 -3 L-49 6" fill="none" strokeWidth=".25" vectorEffect="non-scaling-stroke" />
        </g>
        <g className="wing-feather wing-lower">
          <path d={LOWER} fill="none" stroke={`url(#${id}-glow)`} strokeWidth="13" filter={`url(#${id}-halo)`} />
          <path d={LOWER} vectorEffect="non-scaling-stroke" />
          <path d="M-18 15 Q-26 39 -65 80 C-45 65 -28 39 -15 31 Q-3 19 0 5Z" fill="#9660df" fillOpacity=".42" stroke="none" />
        </g>
      </g>
      {active && <circle key={pulseKey} className="wing-flare" r="22" fill="#f2b9f3" />}
    </svg>
    <canvas ref={exitCanvas} aria-hidden="true" data-wing-exit-stars className="pointer-events-none absolute inset-0 size-full" />
    </>
  );
}
