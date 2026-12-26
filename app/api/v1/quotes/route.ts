import { NextResponse } from "next/server";
import { ApiAuthError, requireApiKey } from "@/lib/api-auth";
import { listQuotesForApi } from "@/lib/data/public-api";

export async function GET(request: Request): Promise<Response> {
  try {
    const { organizationId } = await requireApiKey(request);
    const quotes = await listQuotesForApi(organizationId);
    return NextResponse.json(quotes);
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    throw err;
  }
}
