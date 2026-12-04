import { AdminDirectTerminal } from "@/frontend/components/admin/admin-direct-terminal";
import AuthPage from "@/frontend/pages/auth-page";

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
  const next =
    typeof query.redirect === "string"
      ? query.redirect
      : typeof query.next === "string"
        ? query.next
        : "/admin";

  return query.method === "staff" ? (
    <AuthPage mode="login" admin next={next} />
  ) : (
    <AdminDirectTerminal next={next} />
  );
}
