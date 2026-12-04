import AuthPage from "@/frontend/pages/auth-page";
import { AdminDirectTerminal } from "@/frontend/components/admin/admin-direct-terminal";

export const metadata = {
  title: "Admin Portal Sign-In",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function AdminLogin({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const allowDirect =
    query.direct === "1" &&
    process.env.NODE_ENV !== "production" &&
    process.env.ENABLE_AGENT_DIRECT_LOGIN === "true";

  if (allowDirect) {
    return <AdminDirectTerminal />;
  }

  const next =
    typeof query.redirect === "string"
      ? query.redirect
      : typeof query.next === "string"
        ? query.next
        : "/admin";

  return <AuthPage mode="login" admin next={next} />;
}
