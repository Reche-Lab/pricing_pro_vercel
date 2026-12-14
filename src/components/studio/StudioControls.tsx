"use client";
import React, { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X, type LucideIcon } from "lucide-react";
import styles from "./studio.module.css";

export function StudioImageDialog({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      aria-label="Editor de imagem"
      data-theme="dark"
      className={styles.imageDialog}
      onCancel={(event) => {
        event.preventDefault();
        // Use the editor's own guarded exit so unsaved retouches are not discarded by Escape.
        dialog.current
          ?.querySelector<HTMLButtonElement>('[aria-label="Fechar editor"]')
          ?.click();
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}

export function StudioTool({
  icon: Icon,
  label,
  onClick,
  disabled,
  active,
}: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  const id = useId();
  return (
    <span className={styles.toolWrap}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        aria-pressed={active}
        disabled={disabled}
        onClick={(event) => {
          event.currentTarget.focus();
          onClick?.();
        }}
      >
        <Icon size={18} />
      </button>
      <span id={id} role="tooltip" className={styles.tooltip}>
        {label}
      </span>
    </span>
  );
}
export function StudioDialog({
  title,
  children,
  onClose,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      data-theme="dark"
      className={styles.dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close.current();
      }}
    >
      <header>
        <h2 id={titleId}>{title}</h2>
        <StudioTool
          icon={X}
          label="Fechar esta janela"
          disabled={busy}
          onClick={onClose}
        />
      </header>
      {children}
    </dialog>
  );
}
