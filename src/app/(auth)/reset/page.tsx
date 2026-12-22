import { AuthForm } from "@/components/auth-form";
import { config } from "@/server/config";

export const metadata = { title: "Reset password" };
export default function Page() {
  return <AuthForm mode="reset" on={{ google: config.google(), phone: config.phone(), mail: config.mail() }} />;
}
