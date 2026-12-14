"use client";
import React, { useRef, useState } from "react";
import { ImagePlus, Loader2, LockKeyholeOpen } from "lucide-react";
import { LibraryDialog } from "./LibraryUI";

export type ReplacementArtwork = {
  fileName: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  fileSize: number;
  dataUrl: string;
};
export function CommerceArtworkChangeDialog({
  name,
  approved,
  replace,
  onClose,
  onSave,
}: {
  name: string;
  approved: boolean;
  replace: boolean;
  onClose: () => void;
  onSave: (reason: string, file?: ReplacementArtwork) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [accepted, setAccepted] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const locked = useRef(false);
  return (
    <LibraryDialog
      title={replace ? "Substituir arte do pedido" : "Reabrir arte aprovada"}
      busy={busy}
      onClose={onClose}
    >
      <form
        className="grid min-w-0 gap-4 text-sm"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            locked.current ||
            reason.trim().length < 10 ||
            (approved && !accepted) ||
            (replace && !file)
          )
            return;
          locked.current = true;
          setBusy(true);
          setError("");
          try {
            let upload: ReplacementArtwork | undefined;
            if (replace && file) {
              if (
                !["image/png", "image/jpeg", "image/webp"].includes(
                  file.type,
                ) ||
                !file.size ||
                file.size > 3145728
              )
                throw new Error(
                  "Escolha uma imagem PNG, JPEG ou WebP de até 3 MB.",
                );
              const dataUrl = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () =>
                  typeof reader.result === "string"
                    ? resolve(reader.result)
                    : reject(new Error("Não foi possível ler a imagem."));
                reader.onerror = () =>
                  reject(new Error("Não foi possível ler a imagem."));
                reader.readAsDataURL(file);
              });
              upload = {
                fileName: file.name,
                mimeType: file.type as ReplacementArtwork["mimeType"],
                fileSize: file.size,
                dataUrl,
              };
            }
            await onSave(reason.trim(), upload);
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Não foi possível alterar a arte.",
            );
          } finally {
            locked.current = false;
            setBusy(false);
          }
        }}
      >
        <p className="break-words font-semibold">{name}</p>
        <p className="leading-6 text-zinc-400">
          {approved
            ? "A aprovação atual será invalidada. A nova versão precisará ser conferida novamente pelo cliente ou liberada internamente antes da produção."
            : "A nova imagem substituirá a arte atual desta face e precisará ser enquadrada e revisada."}{" "}
          O original e o histórico serão preservados.
        </p>
        {replace ? (
          <label className="grid min-w-0 gap-2">
            Nova imagem{" "}
            <span className="text-xs text-zinc-400">
              PNG, JPEG ou WebP · até 3 MB
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              required
              disabled={busy}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError("");
              }}
              className="min-h-11 w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-900 p-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-emerald-300 file:px-3 file:py-2 file:font-semibold file:text-emerald-950"
            />
          </label>
        ) : null}
        <label className="grid gap-2">
          Motivo da alteração
          <textarea
            required
            minLength={10}
            maxLength={500}
            rows={3}
            disabled={busy}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Ex.: Cliente enviou a marca corrigida pelo WhatsApp."
            className="min-h-24 w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-900 p-3 leading-6"
          />
        </label>
        <p className="text-xs leading-5 text-zinc-400">
          O usuário responsável, a data, o motivo e a versão ficarão registrados
          no pedido.
        </p>
        {approved ? (
          <label className="flex items-start gap-3 leading-6">
            <input
              type="checkbox"
              checked={accepted}
              disabled={busy}
              onChange={(event) => setAccepted(event.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 accent-emerald-400"
            />
            <span>
              Confirmo a alteração e a invalidação da aprovação anterior.
            </span>
          </label>
        ) : null}
        {error ? (
          <p role="alert" className="break-words text-rose-300">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-3 border-t border-zinc-800 pt-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="min-h-11 rounded-md border border-zinc-700 px-4"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={
              busy ||
              reason.trim().length < 10 ||
              (approved && !accepted) ||
              (replace && !file)
            }
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-emerald-300 px-4 py-2 font-semibold text-emerald-950 disabled:opacity-40"
          >
            {busy ? (
              <Loader2 size={17} className="animate-spin" />
            ) : replace ? (
              <ImagePlus size={17} />
            ) : (
              <LockKeyholeOpen size={17} />
            )}{" "}
            {busy
              ? "Salvando alteração..."
              : replace
                ? "Salvar nova arte"
                : "Reabrir e editar arte"}
          </button>
        </div>
      </form>
    </LibraryDialog>
  );
}
