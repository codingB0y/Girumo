import argparse
import asyncio
import hashlib
import json
import os
import re
from pathlib import Path

from rich.console import Console
from rich.table import Table

from . import config
from . import rag as rag_mod

console = Console()

LANG_BY_SUFFIX = {
    ".ts": "typescript",
    ".tsx": "typescript",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".md": "markdown",
    ".json": "json",
    ".sql": "sql",
    ".yml": "yaml",
    ".yaml": "yaml",
}


def slugify(text: str) -> str:
    text = text.strip().lower()
    text = re.sub(r"[/\\]", "-", text)
    text = re.sub(r"[^a-z0-9\s_-]", "", text)
    text = re.sub(r"\s+", "-", text)
    text = re.sub(r"-+", "-", text).strip("-_")
    return text[:180] if text else "unknown"


def doc_id_for(rel_path: str) -> str:
    return f"doc-{hashlib.sha1(rel_path.encode()).hexdigest()[:12]}"


def discover_files() -> list[Path]:
    found: dict[Path, None] = {}
    for pattern in config.INCLUDE_GLOBS:
        for path in config.REPO_ROOT.glob(pattern):
            if not path.is_file():
                continue
            rel = path.relative_to(config.REPO_ROOT)
            rel_str = str(rel).replace("\\", "/")

            if any(part in config.EXCLUDE_DIR_NAMES for part in rel.parts):
                continue
            if any(rel_str.startswith(prefix) for prefix in config.EXCLUDE_PATH_PREFIXES):
                continue
            if rel_str.endswith(config.EXCLUDE_SUFFIXES):
                continue

            found[path] = None
    return sorted(found.keys())


def load_file_list(list_path: Path) -> tuple[list[Path], list[str]]:
    found: list[Path] = []
    missing: list[str] = []
    for raw_line in list_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip().replace("\\", "/")
        if not line or line.startswith("#"):
            continue
        candidate = config.REPO_ROOT / line
        if candidate.is_file():
            found.append(candidate)
        else:
            missing.append(line)
    return found, missing


def load_manifest() -> dict:
    if config.MANIFEST_PATH.exists():
        with open(config.MANIFEST_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def save_manifest(manifest: dict):
    with open(config.MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)


def _sha16(data: bytes) -> str:
    return hashlib.sha1(data).hexdigest()[:16]


def file_hash(path: Path) -> str:
    # Hash com fim de linha normalizado: `* text=auto` faz o checkout do Windows
    # sair em CRLF e o da nuvem em LF, e o hash dos bytes crus marcava o mesmo
    # arquivo como "mudado" ao trocar de máquina (reindexando à toa).
    return _sha16(path.read_bytes().replace(b"\r\n", b"\n"))


def known_hashes(path: Path) -> set[str]:
    """Hashes que contam como "não mudou": o normalizado e os de bytes crus
    (LF e CRLF) que manifests antigos gravaram antes da normalização."""
    lf = path.read_bytes().replace(b"\r\n", b"\n")
    return {_sha16(lf), _sha16(lf.replace(b"\n", b"\r\n"))}


def plan(full: bool, candidates: "list[Path] | None" = None) -> list[Path]:
    files = candidates if candidates is not None else discover_files()
    if full:
        return files

    manifest = load_manifest()
    # Arquivo com registro failed e versao que nao entrou. Ate 16/12/2026 o dedupe descartava
    # a versao nova e o manifest a marcava como pronta: 28 arquivos ficaram velhos no grafo.
    failed = rag_mod.failed_file_paths()
    changed = []
    for path in files:
        rel_str = str(path.relative_to(config.REPO_ROOT)).replace("\\", "/")
        if manifest.get(rel_str) not in known_hashes(path) or rel_str.replace("/", " » ") in failed:
            changed.append(path)
    return changed


async def run_index(
    full: bool,
    dry_run: bool,
    list_path: "Path | None" = None,
    retry_failed: bool = False,
):
    candidates = None
    if list_path is not None:
        candidates, missing = load_file_list(list_path)
        if missing:
            console.print(f"[yellow]{len(missing)} path(s) from list not found (skipped):[/yellow]")
            for m in missing:
                console.print(f"  - {m}")

    target_files = plan(full, candidates=candidates)

    if dry_run:
        table = Table(title=f"kg-index plan ({'full' if full else 'incremental'})")
        table.add_column("File")
        for path in target_files[:200]:
            table.add_row(str(path.relative_to(config.REPO_ROOT)))
        console.print(table)
        console.print(f"[bold]Total files to index:[/bold] {len(target_files)}")
        return

    if not target_files:
        console.print("[yellow]No files to index (up to date).[/yellow]")
        return

    # Um arquivo por lote, menores primeiro. Mandar a fila inteira de uma vez terminava
    # com tudo FAILED: de 24 a 28/10/2026 foram 0 de ~164 arquivos por noite. Assim o
    # manifest e gravado arquivo a arquivo, e o run para no primeiro que falhar (cota
    # diaria acabou). O limite por minuto quem segura e o llm.py.
    target_files = sorted(target_files, key=lambda p: p.stat().st_size)
    total = len(target_files)
    done = 0
    for start in range(0, total, BATCH_SIZE):
        batch = target_files[start:start + BATCH_SIZE]
        ok, attempted = await _index_batch(batch, retry_failed, changed_only=not full)
        done += ok
        console.print(f"[{start + len(batch)}/{total}] {ok}/{attempted} processed")
        if ok < attempted:
            console.print(
                f"[red]{total - done}/{total} file(s) not processed (quota?); "
                f"left out of the manifest for the next run.[/red]"
            )
            raise SystemExit(1)
    console.print("[green]Done.[/green]")


# 1, nao 3: um plano de 120 KB vira ~350 textos (trechos + entidades + relacoes), e tres
# deles passam da cota de 1000 textos/dia. O lote nunca fecharia.
BATCH_SIZE = int(os.environ.get("LIGHTRAG_BATCH_SIZE", "1"))


async def _index_batch(batch: "list[Path]", retry_failed: bool, changed_only: bool) -> "tuple[int, int]":
    """Indexa um lote e grava no manifest so o que terminou `processed`. Devolve (ok, tentados)."""
    manifest = load_manifest()

    texts, ids, file_paths = [], [], []
    pending_hashes: dict[str, tuple[str, str]] = {}  # doc_id -> (rel_str, hash)
    for path in batch:
        rel = path.relative_to(config.REPO_ROOT)
        rel_str = str(rel).replace("\\", "/")
        lang = LANG_BY_SUFFIX.get(path.suffix, "text")
        try:
            content = path.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue
        wrapped = f"FILE: {rel_str}\nLANG: {lang}\n---\n{content}"
        texts.append(wrapped)
        ids.append(doc_id_for(rel_str))
        # LightRAG normalizes file_path to its basename for internal dedup,
        # so plain "dir/route.ts" collides across every route.ts in the repo.
        # Flatten with a non-path separator to keep it globally unique.
        file_paths.append(rel_str.replace("/", " » "))
        pending_hashes[ids[-1]] = (rel_str, file_hash(path))

    if retry_failed:
        # Chamada de teste antes de apagar: com o teto de gasto (403) ou o credito (402)
        # estourado, a versao antiga saia do grafo e a nova nao entrava. Levanta e para aqui.
        await rag_mod.embedding_func(["ok"])
        # No incremental, todo arquivo do plano e novo ou mudou: a versao antiga sai.
        purge_result = await rag_mod.purge_stale_records(file_paths, include_processed=changed_only)
        console.print(
            f"[yellow]Purged {purge_result['deleted']}/{purge_result['matched']} "
            f"stale doc_status record(s) (originals + duplicate stragglers) "
            f"before retry.[/yellow]"
        )

    if not texts:
        return 0, 0
    await rag_mod.insert_batch(texts, ids=ids, file_paths=file_paths)

    # Manifest so com o que terminou `processed`. O LightRAG nao levanta erro quando
    # a cota diaria do Gemini acaba (429): o lote termina com docs FAILED e, antes
    # disto, o manifest marcava todos como indexados — a noite seguinte nao tentava
    # de novo (15/10/2026: 203 arquivos, 410 docs failed, manifest gravado inteiro).
    ok = rag_mod.processed_doc_ids(ids)
    for doc_id in ok:
        rel_str, digest = pending_hashes[doc_id]
        manifest[rel_str] = digest
    save_manifest(manifest)
    return len(ok), len(ids)


def main():
    parser = argparse.ArgumentParser(prog="kg-index")
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--incremental", action="store_true")
    parser.add_argument("--list", type=str, default=None, help="Path to a file with one relative repo path per line")
    parser.add_argument(
        "--retry-failed",
        action="store_true",
        help=(
            "Purge stale doc_status records (original + duplicate stragglers) "
            "for the target files before inserting, so LightRAG's filename "
            "dedup doesn't block reprocessing a previously-failed document."
        ),
    )
    args = parser.parse_args()

    list_path = Path(args.list).resolve() if args.list else None
    asyncio.run(
        run_index(
            full=args.full,
            dry_run=args.dry_run,
            list_path=list_path,
            retry_failed=args.retry_failed,
        )
    )


if __name__ == "__main__":
    main()
