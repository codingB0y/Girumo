import { NextRequest, NextResponse } from "next/server";
import { currentImpersonation } from "@/lib/admin/current-impersonation";

/**
 * GET — verifica se a sessão atual é uma impersonation
 * Retorna dados do admin ou { impersonating: false }
 */
export async function GET(req: NextRequest) {
  const data = await currentImpersonation(req.cookies);
  if (typeof data === "string") {
    return NextResponse.json({ impersonating: false });
  }

  return NextResponse.json({
    impersonating: true,
    adminEmail: data.adminEmail,
    tenantName: data.tenantName,
    tenantId: data.tenantId,
    startedAt: data.startedAt,
  });
}
