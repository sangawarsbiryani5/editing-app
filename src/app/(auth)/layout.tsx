import { redirect } from "next/navigation";
import { Suspense } from "react";
import { currentUser } from "@/server/auth";

export default async function Layout({ children }: { children: React.ReactNode }) {
  if (await currentUser()) redirect("/");
  return <Suspense>{children}</Suspense>;
}
