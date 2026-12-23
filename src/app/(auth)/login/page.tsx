import { AuthForm } from "@/components/auth-form";
import { config } from "@/server/config";

export const metadata = { title: "Sign in" };
export default function Page() {
  return <AuthForm mode="login" on={{ google: config.google(), phone: config.phone(), mail: config.mail() }} />;
}
