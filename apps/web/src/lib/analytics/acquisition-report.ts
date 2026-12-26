import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

export type ReportRow = { name: string; total: number };

export type AcquisitionReport = {
  visits: number;
  reachedPrice: number;
  whatsapp: ReportRow[];
  signups: ReportRow[];
  questions: ReportRow[];
  sources: ReportRow[];
};

/** Os números da página principal nos últimos `days` dias, contados no banco. */
export async function getAcquisitionReport(days: number): Promise<AcquisitionReport> {
  const { data, error } = await getSupabaseAdmin().rpc("acquisition_report", { p_days: days });
  if (error) throw new Error(`acquisition_report: ${error.message}`);
  return data as AcquisitionReport;
}
