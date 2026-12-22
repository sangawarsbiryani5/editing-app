"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { APP_NAME } from "@/lib/brand";
import { api } from "@/lib/api";
import { Button, cx, Field, Input } from "./ui";
import { Logo } from "./logo";

export type Providers = { google: boolean; phone: boolean; mail: boolean };
type Mode = "login" | "signup" | "reset";

const GoogleIcon = () => <svg viewBox="0 0 24 24" className="size-4" aria-hidden><path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.5z" /><path fill="#34A853" d="M12 23.5c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3a11.5 11.5 0 0 0 10.2 6.3z" /><path fill="#FBBC05" d="M5.6 14.2a6.9 6.9 0 0 1 0-4.4v-3H1.8a11.5 11.5 0 0 0 0 10.4z" /><path fill="#EA4335" d="M12 5.1c1.7 0 3.2.6 4.4 1.7l3.3-3.3A11.5 11.5 0 0 0 1.8 6.8l3.8 3C6.5 7.1 9 5.1 12 5.1z" /></svg>;

export function AuthForm({ mode, on }: { mode: Mode; on: Providers }) {
  const q = useSearchParams(), [by, setBy] = useState<"email" | "phone">("email"), [f, setF] = useState({ name: "", email: "", password: "", phone: "", code: "" }), [sent, setSent] = useState(false), [error, setError] = useState(q.get("error") ?? ""), [busy, setBusy] = useState(false);
  const token = q.get("token"), next = q.get("next"), go = () => { location.href = next?.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/"; };
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "reset") {
        await api("auth/reset", { body: token ? { token, password: f.password } : { email: f.email } });
        if (token) return go();
        setSent(true);
      } else if (by === "phone") {
        const r = await api("auth/phone", { body: { phone: f.phone, ...(sent ? { code: f.code } : {}) } });
        if (r.ok) return go();
        setSent(true);
      } else {
        await api(`auth/${mode}`, { body: { name: f.name, email: f.email, password: f.password } });
        return go();
      }
    } catch (e: any) { setError(e.message); }
    setBusy(false);
  };
  const title = { login: "Welcome back", signup: `Create your ${APP_NAME} account`, reset: token ? "Choose a new password" : "Reset your password" }[mode];
  return (
    <main className="grid min-h-dvh place-items-center px-5 py-10">
      <div className="w-full max-w-[380px]">
        <Logo />
        <h1 className="mt-10 text-2xl font-bold tracking-tight">{title}</h1>
        <form onSubmit={submit} className="mt-6 space-y-4">
          {mode === "reset" ? (token ? <Field label="New password" hint="At least 8 characters"><Input type="password" autoComplete="new-password" required minLength={8} {...bind("password")} /></Field>
            : sent ? <p>If that email has an account, a reset link is on its way. It works for one hour.</p> : <Field label="Email"><Input type="email" autoComplete="email" required {...bind("email")} /></Field>)
          : by === "phone" ? <>
            <Field label="Phone number" hint="Include the country code"><Input type="tel" autoComplete="tel" required placeholder="+91 98765 43210" disabled={sent} {...bind("phone")} /></Field>
            {sent && <Field label="Code from the message"><Input inputMode="numeric" autoComplete="one-time-code" autoFocus required {...bind("code")} /></Field>}
          </> : <>
            {mode === "signup" && <Field label="Name"><Input autoComplete="name" required maxLength={80} {...bind("name")} /></Field>}
            <Field label="Email"><Input type="email" autoComplete="email" required {...bind("email")} /></Field>
            <Field label="Password" hint={mode === "signup" ? "At least 8 characters" : undefined}><Input type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={mode === "signup" ? 8 : undefined} {...bind("password")} /></Field>
          </>}
          {error && <p role="alert" className="text-[13.5px] text-danger">{error}</p>}
          {!(mode === "reset" && sent) && <Button type="submit" look="primary" size="lg" className="w-full" busy={busy}>{mode === "reset" ? (token ? "Save password" : "Send link") : by === "phone" ? (sent ? "Sign in" : "Send code") : mode === "login" ? "Sign in" : "Create account"}</Button>}
        </form>
        {mode === "login" && by === "email" && on.mail && <Link href="/reset" className="mt-3 inline-block text-[13.5px] text-accent-text">Forgot your password?</Link>}
        {mode !== "reset" && <>
          <div className="my-6 flex items-center gap-3 text-[12.5px] text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">or</div>
          <div className="space-y-2">
            <a href={on.google ? "/api/auth/google" : undefined} aria-disabled={!on.google} className={cx("flex h-11 items-center justify-center gap-2 rounded-lg border border-line font-medium", on.google ? "hover:bg-raised" : "cursor-not-allowed opacity-50")}><GoogleIcon />{on.google ? "Continue with Google" : "Google sign-in is not set up yet"}</a>
            <button type="button" disabled={!on.phone} onClick={() => { setBy(by === "phone" ? "email" : "phone"); setSent(false); setError(""); }} className="flex h-11 w-full items-center justify-center rounded-lg border border-line font-medium hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50">{!on.phone ? "Phone sign-in is not set up yet" : by === "phone" ? "Use email instead" : "Continue with phone"}</button>
          </div>
        </>}
        <p className="mt-8 text-[13.5px] text-muted">{mode === "login" ? <>New here? <Link className="font-medium text-accent-text" href="/signup">Create an account</Link></> : <>Already have an account? <Link className="font-medium text-accent-text" href="/login">Sign in</Link></>}</p>
      </div>
    </main>
  );
}
