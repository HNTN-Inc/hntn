import { AuthForm } from "@/components/AuthForm";
export const metadata = { title: "Create your account" };
export default function Signup() {
  return <AuthForm mode="signup" next="/start" />;
}
