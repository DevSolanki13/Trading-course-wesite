import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { localDemoEnabled } from "@/backend/purchase/mode";
import { LOCAL_SESSION_COOKIE, localSession } from "@/backend/local/auth";
import { uploadCommunityImage } from "@/backend/community/images";
import { AuthError } from "@/backend/auth/http";

export const dynamic = "force-dynamic";

async function requireAdmin(): Promise<boolean> {
  if (localDemoEnabled()) {
    const cookieStore = await cookies();
    const token = cookieStore.get(LOCAL_SESSION_COOKIE)?.value;
    const session = await localSession(token);
    return Boolean(session && session.role === "admin");
  }
  try {
    const { privileged } = await import("@/backend/auth/session");
    const context = await privileged(true);
    return context.profile.role === "admin";
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    if (!(await requireAdmin())) {
      return NextResponse.json(
        { error: "Unauthorized: Admin access required." },
        { status: 401 },
      );
    }
    return await uploadCommunityImage(request);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Image upload failed." },
      { status: 500 },
    );
  }
}
