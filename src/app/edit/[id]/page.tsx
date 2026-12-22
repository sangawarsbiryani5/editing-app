import { redirect } from "next/navigation";
import { Editor } from "@/editor/editor";
import { currentUser } from "@/server/auth";

export const metadata = { title: "Editor" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await currentUser())) redirect(`/login?next=/edit/${id}`);
  return <Editor id={id} />;
}
