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

/** Os números de uma página de venda (`path`, sem a busca) nos últimos `days` dias, contados no banco. */
export async function getAcquisitionReport(path: string, days: number): Promise<AcquisitionReport> {
  const { data, error } = await getSupabaseAdmin().rpc("acquisition_page_report", { p_path: path, p_days: days });
  if (error) throw new Error(`acquisition_page_report: ${error.message}`);
  return data as AcquisitionReport;
}
