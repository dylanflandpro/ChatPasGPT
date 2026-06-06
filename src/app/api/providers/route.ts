import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { publicProviders } from "@/lib/llm/providers";

export const runtime = "nodejs";

export const GET = async (request: Request) => {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ providers: publicProviders() });
};
