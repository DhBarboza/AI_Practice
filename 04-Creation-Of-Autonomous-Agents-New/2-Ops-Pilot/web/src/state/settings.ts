import { z } from "zod";

export const SETTINGS_STORAGE_KEY = "opspilot.war-room.settings";

const ThemeSchema = z.enum(["system", "light", "dark"]);

const StoredSettingsSchema = z
  .object({
    apiBaseUrl: z.string().nullable(),
    userId: z.string().trim().min(1),
    theme: ThemeSchema,
  })
  .strict();

export type ThemePreference = z.infer<typeof ThemeSchema>;
export type WarRoomSettings = z.infer<typeof StoredSettingsSchema>;

export class SettingsValidationError extends Error {
  constructor() {
    super("Informe uma URL absoluta HTTP(S), sem credenciais, consulta ou fragmento.");
    this.name = "SettingsValidationError";
  }
}

export class SettingsStorageError extends Error {
  constructor() {
    super("Não foi possível carregar as configurações salvas neste navegador.");
    this.name = "SettingsStorageError";
  }
}

export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function normalizeApiBaseUrl(input: string): string {
  if (typeof input !== "string" || input.trim().length === 0) {
    throw new SettingsValidationError();
  }

  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new SettingsValidationError();
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username.length > 0 ||
    url.password.length > 0 ||
    url.search.length > 0 ||
    url.hash.length > 0
  ) {
    throw new SettingsValidationError();
  }

  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path}`;
}

function createBrowserUserId(): string {
  if (typeof crypto === "undefined" || typeof crypto.randomUUID !== "function") {
    throw new SettingsStorageError();
  }
  return `browser-${crypto.randomUUID()}`;
}

export function createDefaultSettings(
  createUserId: () => string = createBrowserUserId,
): WarRoomSettings {
  return {
    apiBaseUrl: null,
    userId: z.string().trim().min(1).parse(createUserId()),
    theme: "system",
  };
}

function validateSettings(input: unknown): WarRoomSettings {
  const parsed = StoredSettingsSchema.parse(input);
  return {
    ...parsed,
    apiBaseUrl:
      parsed.apiBaseUrl === null
        ? null
        : normalizeApiBaseUrl(parsed.apiBaseUrl),
  };
}

export function saveSettings(
  storage: SettingsStorage,
  input: WarRoomSettings,
): WarRoomSettings {
  const settings = validateSettings(input);
  storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  return settings;
}

export function loadSettings(
  storage: SettingsStorage,
  createUserId: () => string = createBrowserUserId,
): WarRoomSettings {
  try {
    const stored = storage.getItem(SETTINGS_STORAGE_KEY);
    if (stored === null) {
      return saveSettings(storage, createDefaultSettings(createUserId));
    }

    return validateSettings(JSON.parse(stored) as unknown);
  } catch (error) {
    if (error instanceof SettingsValidationError) throw error;
    throw new SettingsStorageError();
  }
}
