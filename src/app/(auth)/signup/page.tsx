import { AuthForm } from "@/components/auth-form";
import { config } from "@/server/config";

export const metadata = { title: "Create account" };
export default function Page() {
  return <AuthForm mode="signup" on={{ google: config.google(), phone: config.phone(), mail: config.mail() }} />;
}
