"use client";

import { StudentDashboard } from "./student-dashboard";
import type { PurchaseUser, PurchaseCourse, PurchaseOrder } from "../../shared/purchase";

export function PurchaseDashboard({
  user,
  courses,
  allCourses,
  orders,
  initialCommunityUnread = 0,
  ordersOnly = false,
  local = false,
  initialCourseSlug,
  initialLessonId,
  initialView = "courses",
}: {
  user: PurchaseUser;
  courses: PurchaseCourse[];
  allCourses?: PurchaseCourse[];
  orders: PurchaseOrder[];
  initialCommunityUnread?: number;
  ordersOnly?: boolean;
  local?: boolean;
  initialCourseSlug?: string;
  initialLessonId?: string;
  initialView?: "courses" | "community" | "explore" | "billing" | "account";
}) {
  return (
    <StudentDashboard
      user={user}
      courses={courses}
      allCourses={allCourses}
      orders={orders}
      initialCommunityUnread={initialCommunityUnread}
      ordersOnly={ordersOnly}
      local={local}
      initialCourseSlug={initialCourseSlug}
      initialLessonId={initialLessonId}
      initialView={initialView}
    />
  );
}
export { StudentDashboard };
