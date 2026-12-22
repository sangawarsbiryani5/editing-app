import { SoonPage } from "@/components/pages";

export const metadata = { title: "AI images" };
export default function Page() {
  return <SoonPage title="AI images" items={["Pictures from a description", "Background removal", "Background replacement", "Object removal", "Upscaling", "Photo restoration"]} />;
}
