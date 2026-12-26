import { ref, watch } from "vue";
import english from "./locales/en.json";
import diagnostics from "./locales/diagnostics.ru.json";
import codes from "./locales/codes.json";
export type Language = "ru" | "en";
const key = "builder.ui.language";
const initial = (): Language => {
  try {
    return localStorage.getItem(key) === "en" ? "en" : "ru";
  } catch {
    return "ru";
  }
};
export const language = ref<Language>(initial());
watch(
  language,
  (value) => {
    document.documentElement.lang = value;
    try {
      localStorage.setItem(key, value);
    } catch {
      /* still works for this view */
    }
  },
  { immediate: true, flush: "sync" },
);
const lookup = (table: Record<string, string>, id: string) =>
  Object.hasOwn(table, id) ? table[id] : id;
// Call only for copy owned by the application, never for a guild, flow name or user input.
export function tr(message: string, lang: Language = language.value): string {
  return lang === "en" ? lookup(english, message) : message;
}
export function displayCode(id: string) {
  const values = (codes as Record<string, string[]>)[id];
  return Array.isArray(values) ? values[language.value === "en" ? 1 : 0] : id;
}
export function feedback(message: string | null | undefined) {
  if (!message) return "";
  const installed = /^Установлено сценариев: (\d+)$/.exec(message);
  if (installed) return tr("Установлено сценариев:") + " " + installed[1];
  const removed = /^Удалено файлов: (\d+)$/.exec(message);
  if (removed) return tr("Удалено файлов:") + " " + removed[1];
  if (language.value === "ru") return lookup(diagnostics, message);
  return tr(message);
}
export function appJson(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    throw Error("Invalid JSON");
  }
}
