import { requireCommunityAccess } from "@/backend/community/access";
import { getCommunityImage } from "@/backend/community/images";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireCommunityAccess();
  if ("error" in access) return access.error;

  const { id } = await context.params;
  return getCommunityImage(id);
}
