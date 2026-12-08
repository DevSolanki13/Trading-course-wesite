import { requirePurchaseUser } from "@/backend/purchase/pages";
import { purchaseCatalog, purchaseOrders } from "@/backend/purchase/repository";
import { localDemoEnabled } from "@/backend/purchase/mode";
import { getCommunityUnreadCount } from "@/backend/community/service";
import { PurchaseDashboard } from "@/frontend/components/purchase-dashboard";
import { redirect } from "next/navigation";
import "@/frontend/styles/learning.css";
import "@/frontend/styles/admin.css";
import "@/frontend/styles/auth.css";
import "@/frontend/styles/student-dashboard.css";
import "@/frontend/styles/video-learning.css";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Student Dashboard",
  robots: { index: false, follow: false },
};
export default async function Dashboard({
  searchParams,
}: {
  searchParams?: Promise<{ course?: string; lesson?: string; view?: string; tab?: string }>;
}) {
  const query = searchParams ? await searchParams : {};
  const user = await requirePurchaseUser("/dashboard");
  if (user.role === "admin") {
    redirect("/admin");
  }
  const [courses, orders, initialCommunityUnread] = await Promise.all([
    purchaseCatalog(user.id),
    purchaseOrders(user.id),
    getCommunityUnreadCount(user.id).catch(() => 0),
  ]);
  const viewParam = query.view || query.tab;
  const ownedCourses = courses.filter((c) => c.owned || c.accessExpiresAt);
  const initialView =
    viewParam === "courses" || viewParam === "study"
      ? "courses"
      : viewParam === "community"
        ? "community"
        : viewParam === "billing" || viewParam === "orders"
          ? "billing"
          : viewParam === "account" || viewParam === "profile" || viewParam === "devices"
            ? "account"
            : query.course || ownedCourses.length > 0
              ? "courses"
              : "explore";

  return (
    <PurchaseDashboard
      user={user}
      courses={ownedCourses}
      allCourses={courses}
      orders={orders}
      initialCommunityUnread={initialCommunityUnread}
      local={localDemoEnabled()}
      initialCourseSlug={query.course}
      initialLessonId={query.lesson}
      initialView={initialView}
    />
  );
}
