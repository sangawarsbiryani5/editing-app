import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { currentUser } from "@/server/auth";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const u = await currentUser();
  if (!u) redirect("/login");
  return <Shell name={u.name || u.email || u.phone || "You"}>{children}</Shell>;
}
