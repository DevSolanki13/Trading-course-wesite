import { pageMetadata } from "@/frontend/lib/metadata";
export const metadata = pageMetadata(
  "Our approach",
  "A considered approach to trading education: context over calls, process over promises and clarity over noise.",
  "/about",
);
import AboutPage from "@/frontend/pages/about-page";
import { publicCatalog } from "@/backend/public/catalogue";
import { purchaseUser } from "@/backend/purchase/session";
export const dynamic = "force-dynamic";
export default async function About() {
  const [data, user] = await Promise.all([publicCatalog(), purchaseUser(false).catch(() => null)]);
  return <AboutPage content={data.content} user={!!user} />;
}
