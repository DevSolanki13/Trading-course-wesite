import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { localDemoEnabled } from "../purchase/mode";
import { LOCAL_SESSION_COOKIE, localSession } from "../local/auth";
import { hasEnrolledCourse } from "./service";

export interface CommunityViewer {
  id: string;
  name: string;
  email: string;
  role: "admin" | "support" | "student";
}

export async function resolveCommunityViewer(): Promise<CommunityViewer | null> {
  if (localDemoEnabled()) {
    const cookieStore = await cookies();
    const token = cookieStore.get(LOCAL_SESSION_COOKIE)?.value;
    const session = await localSession(token);
    if (!session) return null;
    return {
      id: session.id,
      name: session.name || session.email,
      email: session.email,
      role: session.role,
    };
  }

  try {
    const { admitted } = await import("../auth/session");
    const context = await admitted();
    return {
      id: context.user.id,
      name: context.profile.full_name || context.user.email || "Member",
      email: context.user.email || "",
      role: context.profile.role,
    };
  } catch {
    return null;
  }
}

/** Allows any signed-in user (admin, support, or student) to view Community feed and images. */
export async function requireCommunityAccess(): Promise<
  { viewer: CommunityViewer; isAdmin: boolean; isStaff: boolean } | { error: NextResponse }
> {
  const viewer = await resolveCommunityViewer();
  if (!viewer) {
    return {
      error: NextResponse.json({ error: "Please sign in to access Community." }, { status: 401 }),
    };
  }

  const isAdmin = viewer.role === "admin";
  const isStaff = viewer.role === "admin" || viewer.role === "support";
  return { viewer, isAdmin, isStaff };
}

/** Ensures only staff or students with at least one purchased course can post replies. */
export async function canReplyInCommunity(
  viewer: CommunityViewer,
  isStaff: boolean,
): Promise<boolean> {
  if (isStaff) return true;
  return hasEnrolledCourse(viewer.id);
}
