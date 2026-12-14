"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  initialStudioArtwork,
  studioDocumentSchema,
  type StudioDocument,
  type StudioProject,
} from "@/domain/artwork/creation-studio";

export async function studioRequest<T>(
  url: string,
  body?: unknown,
  method = "POST",
): Promise<T> {
  const response = await fetch(
    url,
    body === undefined
      ? { cache: "no-store" }
      : {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  ).catch((error) => {
    throw new Error(
      "A conexão foi interrompida. Sua edição continua neste navegador; confira a conexão e tente novamente.",
      { cause: error },
    );
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      typeof data?.error === "string"
        ? data.error
        : "Não foi possível concluir. Tente novamente.",
    );
  return data as T;
}
export function useStudioProject(scope: string, variantId: string) {
  const [document, setDocument] = useState<StudioDocument>({
    name: "Nova arte",
    variantId,
    recipe: initialStudioArtwork(),
    retouchedAssetId: null,
  });
  const [projectId, setProjectId] = useState("");
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [status, setStatus] = useState("Carregando projetos…");
  const [error, setError] = useState("");
  const [recovery, setRecovery] = useState<StudioDocument | null>(null);
  const [history, setHistory] = useState<StudioDocument[]>([]),
    [future, setFuture] = useState<StudioDocument[]>([]);
  const [ready, setReady] = useState(false),
    [dirty, setDirty] = useState(false),
    [saving, setSaving] = useState(false);
  const revision = useRef(0),
    saved = useRef(""),
    current = useRef(document),
    identity = useRef(""),
    queue = useRef(Promise.resolve());
  current.current = document;
  const localKey = `admin-studio:${scope}`;
  const reload = useCallback(async () => {
    const data = await studioRequest<{ projects: StudioProject[] }>(
      "/api/studio/projects",
    );
    setProjects(data.projects);
    return data.projects;
  }, []);
  useEffect(() => {
    let active = true;
    void reload()
      .then(() => {
        if (!active) return;
        try {
          const stored = JSON.parse(localStorage.getItem(localKey) || "null");
          if (stored?.dirty) {
            const parsed = studioDocumentSchema.safeParse(stored.document);
            if (parsed.success) setRecovery(parsed.data);
          }
        } catch {}
        const id = crypto.randomUUID();
        identity.current = id;
        setProjectId(id);
        setReady(true);
        setStatus("Ainda não salva");
      })
      .catch((error) => {
        if (active) {
          setError(error.message);
          setStatus("Não foi possível carregar");
        }
      });
    return () => {
      active = false;
    };
  }, [localKey, reload]);
  useEffect(() => {
    if (!ready || recovery) return;
    try {
      localStorage.setItem(localKey, JSON.stringify({ document, dirty }));
    } catch {
      /* Server autosave remains available when browser storage is full. */
    }
  }, [document, dirty, ready, recovery, localKey]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (dirty || saving) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, saving]);
  const change = useCallback((next: StudioDocument) => {
    const previousDocument = current.current;
    setHistory((previous) => [...previous.slice(-19), previousDocument]);
    setFuture([]);
    current.current = next;
    setDocument(next);
    setDirty(true);
    setError("");
    setStatus("Alterações pendentes");
  }, []);
  const save = useCallback(async () => {
    const id = identity.current,
      snapshot = current.current,
      serialized = JSON.stringify(snapshot);
    if (!id) throw new Error("Aguarde o carregamento dos projetos.");
    const operation = queue.current
      .catch(() => {})
      .then(async () => {
        if (id !== identity.current || serialized === saved.current) return;
        const parsed = studioDocumentSchema.safeParse(snapshot);
        if (!parsed.success)
          throw new Error(
            "Informe o nome da arte e escolha um produto disponível.",
          );
        setSaving(true);
        setStatus("Salvando…");
        try {
          const result = await studioRequest<{ revision: number }>(
            "/api/studio/projects",
            { id, revision: revision.current, document: parsed.data },
            "PUT",
          );
          revision.current = result.revision;
          saved.current = serialized;
          const clean = JSON.stringify(current.current) === serialized;
          setDirty(!clean);
          setStatus(clean ? "Salvo na empresa" : "Alterações pendentes");
          setError("");
          await reload().catch(() => {});
        } catch (error) {
          setStatus("Edição preservada neste navegador");
          setError(error instanceof Error ? error.message : "Falha ao salvar.");
          throw error;
        } finally {
          setSaving(false);
        }
      });
    queue.current = operation;
    return operation;
  }, [reload]);
  useEffect(() => {
    if (!ready || !dirty || recovery || error) return;
    const timer = window.setTimeout(() => {
      void save().catch(() => {});
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [document, dirty, ready, recovery, error, save]);
  const open = (project?: StudioProject, recovered?: StudioDocument) => {
    const next =
      recovered ??
      (project
        ? {
            name: project.name,
            variantId: project.variantId,
            recipe: project.recipe,
            retouchedAssetId: project.retouchedAssetId,
          }
        : {
            name: "Nova arte",
            variantId,
            recipe: initialStudioArtwork(),
            retouchedAssetId: null,
          });
    const id = project?.id ?? crypto.randomUUID();
    identity.current = id;
    revision.current = project?.revision ?? 0;
    saved.current = project ? JSON.stringify(next) : "";
    setProjectId(id);
    current.current = next;
    setDocument(next);
    setHistory([]);
    setFuture([]);
    setDirty(Boolean(recovered));
    setError("");
    setRecovery(null);
    setStatus(project ? "Salvo na empresa" : "Ainda não salva");
  };
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    const before = current.current;
    setFuture((rest) => [before, ...rest]);
    setHistory((rest) => rest.slice(0, -1));
    current.current = previous;
    setDocument(previous);
    setDirty(true);
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    const before = current.current;
    setHistory((rest) => [...rest.slice(-19), before]);
    setFuture((rest) => rest.slice(1));
    current.current = next;
    setDocument(next);
    setDirty(true);
  };
  return {
    document,
    projectId,
    projects,
    status,
    error,
    recovery,
    ready,
    dirty,
    saving,
    change,
    save,
    open,
    undo,
    redo,
    canUndo: history.length > 0,
    canRedo: future.length > 0,
    dismissRecovery: () => setRecovery(null),
  };
}
