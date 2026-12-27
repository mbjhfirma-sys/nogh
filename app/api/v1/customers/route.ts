import { NextResponse } from "next/server";
import { ApiAuthError, requireApiKey } from "@/lib/api-auth";
import { listCustomersForApi } from "@/lib/data/public-api";

export async function GET(request: Request): Promise<Response> {
  try {
    const { organizationId } = await requireApiKey(request);
    const customers = await listCustomersForApi(organizationId);
    return NextResponse.json(customers);
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    throw err;
  }
}
