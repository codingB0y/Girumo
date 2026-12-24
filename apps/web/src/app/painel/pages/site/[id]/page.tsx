import { EditorDaPagina } from "@/components/painel/modelos/editor";

/** Editor de uma página-modelo. A liberação e a loja são conferidas pela API, que responde 404. */
export default async function PainelPaginaDoSite({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditorDaPagina key={id} id={id} />;
}
