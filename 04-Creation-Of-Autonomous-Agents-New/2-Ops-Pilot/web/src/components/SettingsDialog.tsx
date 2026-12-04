import React, { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  normalizeApiBaseUrl,
  SettingsValidationError,
} from "../state/settings.js";
import type { ThemePreference } from "../state/settings.js";

export interface SettingsDialogProps {
  apiBaseUrl: string | null;
  theme: ThemePreference;
  onSave: (apiBaseUrl: string, theme: ThemePreference) => void;
  onClose: () => void;
}

export default function SettingsDialog({
  apiBaseUrl,
  theme,
  onSave,
  onClose,
}: SettingsDialogProps) {
  const [urlDraft, setUrlDraft] = useState(apiBaseUrl ?? "");
  const [themeDraft, setThemeDraft] = useState(theme);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    urlInputRef.current?.focus();

    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled])',
        ),
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

  function submitSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      onSave(normalizeApiBaseUrl(urlDraft), themeDraft);
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(
        error instanceof SettingsValidationError
          ? error.message
          : "Não foi possível salvar as configurações. Verifique o armazenamento do navegador e tente novamente.",
      );
    }
  }

  return (
    <React.Fragment>
      <div className="dialog-backdrop">
        <div
          aria-labelledby="settings-title"
          aria-modal="true"
          className="settings-dialog"
          ref={dialogRef}
          role="dialog"
          tabIndex={-1}
        >
            <header className="settings-dialog-header">
              <h2 id="settings-title">Configurações da API</h2>
            <button
              className="button-secondary"
                aria-label="Fechar configurações"
              onClick={onClose}
              type="button"
            >
                Fechar
            </button>
            </header>
            <form className="settings-form" onSubmit={submitSettings}>
              <label htmlFor="api-base-url">URL base da API</label>
              <input
                autoComplete="url"
                id="api-base-url"
                inputMode="url"
                name="apiBaseUrl"
                placeholder="https://api.example/ops"
                ref={urlInputRef}
                type="text"
                value={urlDraft}
                onChange={(event) => {
                  setUrlDraft(event.target.value);
                  setErrorMessage(null);
                }}
              />
              <p className="settings-help">
                Informe uma URL HTTP(S) confiável. Não inclua credenciais,
                consulta ou fragmento.
              </p>
              <label htmlFor="theme-choice">Aparência</label>
              <select
                id="theme-choice"
                name="theme"
                value={themeDraft}
                onChange={(event) => {
                  const value = event.target.value;
                  if (
                    value === "system" ||
                    value === "light" ||
                    value === "dark"
                  ) {
                    setThemeDraft(value);
                  }
                }}
              >
                <option value="system">Usar preferência do sistema</option>
                <option value="light">Claro</option>
                <option value="dark">Escuro</option>
              </select>
              <p className="settings-help">
                O identificador do navegador é apenas um requisito do contrato
                atual; não autentica você.
              </p>
              {errorMessage ? (
                <p className="status-message status-error" role="alert">
                  {errorMessage}
                </p>
              ) : null}
              <div className="settings-actions">
                <button className="button-primary" type="submit">
                  Salvar configurações
                </button>
                <button
                  className="button-secondary"
                  onClick={onClose}
                  type="button"
                >
                  Cancelar
                </button>
              </div>
            </form>
        </div>
      </div>
    </React.Fragment>
  );
}
