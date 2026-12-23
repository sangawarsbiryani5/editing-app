"use client";
import { useEffect, useRef, useState } from "react";
import { Compositor } from "@/engine/render";
import { loadFonts } from "@/engine/text";
import type { Template } from "@/lib/templates";

let comp: Compositor | null = null;
const none = { image: () => null, video: () => null, lut: () => null };

/** Draws a template with the real engine. Hovering plays the ones that move. */
export function TemplateArt({ t, width = 320 }: { t: Template; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null), [play, setPlay] = useState(false), k = width / t.w;
  useEffect(() => {
    let off = false, raf = 0;
    const see = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      see.disconnect();
      (async () => {
        const first = t.build();
        await loadFonts(first.tracks.flatMap((x) => x.clips));
        if (off || !ref.current) return;
        const d = t.build(), ctx = ref.current.getContext("2d")!; // built again now that the fonts can be measured
        comp ??= new Compositor();
        if (!play || t.kind === "photo") return comp.render(ctx, d, t.at, none, k);
        const end = Math.max(...d.tracks.flatMap((x) => x.clips.map((c) => c.start + c.duration))), t0 = performance.now();
        const tick = () => { if (off) return; comp!.render(ctx, d, ((performance.now() - t0) / 1000) % end, none, k); raf = requestAnimationFrame(tick); };
        tick();
      })();
    }, { rootMargin: "200px" });
    see.observe(ref.current!);
    return () => { off = true; see.disconnect(); cancelAnimationFrame(raf); };
  }, [t, k, play]);
  return <canvas ref={ref} width={Math.round(t.w * k)} height={Math.round(t.h * k)} onPointerEnter={() => setPlay(true)} onPointerLeave={() => setPlay(false)} className="block w-full bg-raised" style={{ aspectRatio: `${t.w} / ${t.h}` }} />;
}
