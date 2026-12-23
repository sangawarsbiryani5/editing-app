import { APP_NAME } from "@/lib/brand";

export const Mark = ({ className = "size-7" }: { className?: string }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden><rect width="32" height="32" rx="8" fill="#ffb224" /><path d="M8 9h7v14H8zM18 9h6v6h-6zM18 17h6v6h-6z" fill="#221500" /></svg>
);
export const Logo = () => <span className="flex items-center gap-2.5 text-[17px] font-bold tracking-tight"><Mark />{APP_NAME}</span>;
