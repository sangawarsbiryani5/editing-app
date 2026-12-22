"use client";
import { CheckCircle2, CircleAlert, Info, Loader2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from "react";
import { dismissToast, useToasts } from "@/lib/toast";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const LOOK = {
  primary: "bg-accent text-accent-ink hover:brightness-105 font-semibold",
  plain: "bg-raised text-ink hover:bg-hover font-medium",
  ghost: "text-muted hover:text-ink hover:bg-raised font-medium",
  danger: "bg-raised text-danger hover:bg-hover font-medium",
};
const BASE = "inline-flex items-center justify-center gap-2 rounded-lg transition-colors disabled:opacity-45 disabled:pointer-events-none whitespace-nowrap select-none";
type Look = { look?: keyof typeof LOOK; size?: "sm" | "md" | "lg" };
const SIZE = { sm: "h-8 px-3 text-[13px]", md: "h-9.5 px-4", lg: "h-11 px-5 text-[15px]" };

export function Button({ look = "plain", size = "md", busy, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & Look & { busy?: boolean }) {
  return (
    <button type="button" {...p} disabled={p.disabled || busy} className={cx(BASE, LOOK[look], SIZE[size], className)}>
      {busy && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}
export const ButtonLink = ({ look = "plain", size = "md", className, ...p }: ComponentProps<typeof Link> & Look) => <Link {...p} className={cx(BASE, LOOK[look], SIZE[size], className)} />;

export function IconButton({ label, active, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active} {...p}
      className={cx("inline-grid size-8 shrink-0 place-items-center rounded-md transition-colors disabled:opacity-35 disabled:pointer-events-none [&_svg]:size-4", active ? "bg-accent text-accent-ink" : "text-muted hover:bg-raised hover:text-ink", className)}>
      {children}
    </button>
  );
}

export const Input = ({ className, ...p }: ComponentProps<"input">) => (
  <input {...p} className={cx("h-10 w-full rounded-lg border border-line bg-bg px-3 text-ink placeholder:text-muted focus:border-accent focus:outline-none", className)} />
);

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block space-y-1.5"><span className="text-[13px] font-medium">{label}</span>{children}{hint && <span className="block text-[13px] text-muted">{hint}</span>}</label>;
}

export const Select = ({ className, ...p }: ComponentProps<"select">) => (
  <select {...p} className={cx("h-8 min-w-0 rounded-md border border-line bg-raised px-2 text-[13px] text-ink focus:border-accent focus:outline-none", className)} />
);

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-raised p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} title={o.title} aria-label={o.title} onClick={() => onChange(o.value)}
          className={cx("grid h-7 flex-1 place-items-center rounded-md px-2 text-[12.5px] font-medium transition-colors [&_svg]:size-4", o.value === value ? "bg-hover text-ink" : "text-muted hover:text-ink")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cx("flex items-center justify-between gap-3 text-[13px]", disabled && "opacity-45")}>
      <span>{label}</span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="relative h-[18px] w-8 shrink-0 rounded-full bg-hover transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-3.5 after:rounded-full after:bg-ink after:transition-transform peer-checked:bg-accent peer-checked:after:translate-x-3.5 peer-checked:after:bg-accent-ink peer-focus-visible:outline-2 peer-focus-visible:outline-accent" />
    </label>
  );
}

type SliderProps = { label: string; value: number; min: number; max: number; step?: number; unit?: string; reset?: number; onChange: (v: number) => void; onDone?: () => void; extra?: ReactNode; disabled?: boolean };
/** Slider with a typed value. Double-click the label to reset. */
export function Slider({ label, value, min, max, step = 1, unit = "", reset, onChange, onDone, extra, disabled }: SliderProps) {
  const id = useId(), pct = (v: number) => ((Math.min(max, Math.max(min, v)) - min) / (max - min)) * 100, zero = min < 0 && max > 0 ? pct(0) : 0, now = pct(value);
  const digits = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== "" && Number.isFinite(+draft)) onChange(Math.min(max, Math.max(min, +draft))), onDone?.();
    setDraft(null);
  };
  return (
    <div className={cx("space-y-0.5", disabled && "pointer-events-none opacity-45")}>
      <div className="flex h-6 items-center gap-1">
        <label htmlFor={id} className="flex-1 truncate text-[13px] text-muted" title={reset === undefined ? undefined : "Double-click to reset"} onDoubleClick={() => reset !== undefined && (onChange(reset), onDone?.())}>{label}</label>
        {extra}
        <input aria-label={`${label} value`} inputMode="decimal" className="w-14 rounded bg-transparent px-1 text-right font-mono text-[12px] text-ink hover:bg-raised focus:bg-raised focus:outline-none"
          value={draft ?? `${value.toFixed(digits)}${unit}`} onFocus={(e) => (setDraft(value.toFixed(digits)), requestAnimationFrame(() => e.target.select()))} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      </div>
      <input id={id} type="range" className="slider" min={min} max={max} step={step} value={Math.min(max, Math.max(min, value))} onChange={(e) => onChange(+e.target.value)} onPointerUp={onDone} onKeyUp={onDone}
        style={{ "--a": `${Math.min(zero, now)}%`, "--b": `${Math.max(zero, now)}%` } as any} />
    </div>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => (e.preventDefault(), onClose())} onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      className={cx("m-auto max-h-[92dvh] w-[calc(100vw-24px)] overflow-auto rounded-2xl border border-line bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/60", wide ? "max-w-3xl" : "max-w-md")}>
      <div className="p-5" onKeyDown={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">{title}</h2><IconButton label="Close" onClick={onClose}><X /></IconButton></div>
        {children}
      </div>
    </dialog>
  );
}

export function Confirm({ title, text, action, onYes, onClose }: { title: string; text: string; action: string; onYes: () => unknown; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="text-muted">{text}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button look="ghost" onClick={onClose}>Cancel</Button>
        <Button look="danger" busy={busy} onClick={async () => { setBusy(true); try { await onYes(); } finally { onClose(); } }}>{action}</Button>
      </div>
    </Dialog>
  );
}

export function Toasts() {
  const list = useToasts((s) => s.list);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex flex-col items-center gap-2 px-4">
      {list.map((t) => (
        <div key={t.id} className="pointer-events-auto flex max-w-md items-start gap-2.5 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-[13.5px] text-ink shadow-xl">
          {t.kind === "error" ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" /> : t.kind === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" /> : <Info className="mt-0.5 size-4 shrink-0 text-muted" />}
          <span>{t.text}</span>
          <button type="button" aria-label="Dismiss" className="-mr-1 text-muted hover:text-ink" onClick={() => dismissToast(t.id)}><X className="size-4" /></button>
        </div>
      ))}
    </div>
  );
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="rounded-xl border border-dashed border-line px-6 py-12 text-center"><p className="font-semibold">{title}</p>{children && <div className="mx-auto mt-1.5 max-w-md text-muted">{children}</div>}</div>
);

export const Soon = ({ children = "Coming soon" }: { children?: ReactNode }) => <span className="rounded-full border border-line px-1.5 py-px text-[10.5px] font-medium text-muted">{children}</span>;

export function ColorInput({ value, onChange, onDone, label }: { value: string; onChange: (v: string) => void; onDone?: () => void; label: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <span className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-raised pl-1 pr-1.5">
      <input type="color" aria-label={label} value={value.slice(0, 7)} onChange={(e) => onChange(e.target.value)} onBlur={onDone} className="size-6 cursor-pointer appearance-none rounded border-0 bg-transparent p-0 [&::-moz-color-swatch]:rounded [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded [&::-webkit-color-swatch]:border-0" />
      <input aria-label={`${label} hex`} className="w-[4.6rem] bg-transparent font-mono text-[12px] uppercase focus:outline-none" value={text ?? value.slice(0, 7)} onChange={(e) => { setText(e.target.value); const v = e.target.value.replace(/^#?/, "#"); if (/^#[0-9a-f]{6}$/i.test(v)) onChange(v.toLowerCase()); }} onBlur={() => (setText(null), onDone?.())} />
    </span>
  );
}
