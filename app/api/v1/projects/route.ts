import { NextResponse } from "next/server";
import { ApiAuthError, requireApiKey } from "@/lib/api-auth";
import { listProjectsForApi } from "@/lib/data/public-api";

export async function GET(request: Request): Promise<Response> {
  try {
    const { organizationId } = await requireApiKey(request);
    const projects = await listProjectsForApi(organizationId);
    return NextResponse.json(projects);
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    throw err;
  }
}
