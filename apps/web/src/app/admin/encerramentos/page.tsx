import { EncerramentosClient } from "@/components/admin/encerramentos-client";
import { requireAdmin } from "@/lib/admin-guard";
import { carregarTela } from "@/lib/encerramento/tela";

export const dynamic = "force-dynamic";

export default async function AdminEncerramentosPage() {
  await requireAdmin();
  const tela = await carregarTela();

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold tracking-tight">Lojas encerradas</h1>
        <p className="mt-1 text-sm text-aco">
          A política de privacidade promete apagar os dados em até 90 dias depois do encerramento. O que sai daqui não volta.
        </p>
      </div>

      <EncerramentosClient tela={tela} />
    </div>
  );
}
