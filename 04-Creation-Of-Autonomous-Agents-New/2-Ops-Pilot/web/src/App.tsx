import { useEffect, useState } from "react";
import Chat from "./components/Chat.js";
import SettingsDialog from "./components/SettingsDialog.js";
import {
  createDefaultSettings,
  loadSettings,
  saveSettings,
  SettingsStorageError,
  SettingsValidationError,
} from "./state/settings.js";
import type { ThemePreference, WarRoomSettings } from "./state/settings.js";

export default function App() {
  const [settings, setSettings] = useState<WarRoomSettings | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    try {
      setSettings(loadSettings(window.localStorage));
    } catch (error) {
      setSettings(createDefaultSettings());
      setSettingsError(
        error instanceof SettingsValidationError ||
          error instanceof SettingsStorageError
          ? error.message
          : "Não foi possível carregar as configurações. Verifique o armazenamento do navegador.",
      );
    }
  }, []);

  useEffect(() => {
    if (!settings) return;
    if (settings.theme === "system") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.dataset.theme = settings.theme;
    }
  }, [settings]);

  function saveConnection(apiBaseUrl: string, theme: ThemePreference) {
    if (!settings) {
      throw new SettingsStorageError();
    }
    const updated = saveSettings(window.localStorage, {
      ...settings,
      apiBaseUrl,
      theme,
    });
    setSettings(updated);
    setSettingsError(null);
    setSettingsOpen(false);
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">Incident response</p>
          <h1>OpsPilot War Room</h1>
          <p className="header-description">
            Investigue alertas e coordene a resposta operacional.
          </p>
        </div>
        <button
          aria-label="Abrir configurações da API"
          className="button-secondary settings-trigger"
          onClick={() => setSettingsOpen(true)}
          type="button"
        >
          <svg
            aria-hidden="true"
            className="settings-icon"
            focusable="false"
            viewBox="0 0 24 24"
          >
            <path d="M12 2.75 13.1 4.9a7.8 7.8 0 0 1 1.9.8l2.3-.7 1.8 3.1-1.8 1.6a7.6 7.6 0 0 1 0 2.2l1.8 1.6-1.8 3.1-2.3-.7a7.8 7.8 0 0 1-1.9.8L12 18.8l-1.1-2.1a7.8 7.8 0 0 1-1.9-.8l-2.3.7-1.8-3.1 1.8-1.6a7.6 7.6 0 0 1 0-2.2L4.9 8.1l1.8-3.1 2.3.7a7.8 7.8 0 0 1 1.9-.8L12 2.75Z" />
            <circle cx="12" cy="10.8" r="2.5" />
          </svg>
          Configurações
        </button>
      </header>

      <main id="main-content" className="main-content">
        {settingsError ? (
          <p className="status-message status-error" role="alert">
            {settingsError} Abra as configurações e salve novamente para corrigir.
          </p>
        ) : null}
        <section className="conversation-panel" aria-label="Conversa">
          <Chat
            key={`${settings?.apiBaseUrl ?? ""}:${settings?.userId ?? ""}`}
            apiBaseUrl={settings?.apiBaseUrl ?? null}
            userId={settings?.userId ?? null}
          />
        </section>
      </main>
      {settingsOpen ? (
        <SettingsDialog
          apiBaseUrl={settings?.apiBaseUrl ?? null}
          theme={settings?.theme ?? "system"}
          onClose={() => setSettingsOpen(false)}
          onSave={saveConnection}
        />
      ) : null}
    </div>
  );
}
