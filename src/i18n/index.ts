import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import hi from './hi.json';

export const LANGUAGES = ['en', 'hi'] as const;
export type Language = (typeof LANGUAGES)[number];

// Only the chosen language is remembered in localStorage (never tokens or patient data).
const STORAGE_KEY = 'hms.lang';

const isLanguage = (v: unknown): v is Language => LANGUAGES.includes(v as Language);

function initialLanguage(): Language {
  const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY);
  return isLanguage(saved) ? saved : 'en';
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, hi: { translation: hi } },
  lng: initialLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false }, // React already escapes
});

// Keep <html lang> and localStorage in step with the chosen language.
const sync = (lng: string) => {
  document.documentElement.lang = lng;
  if (isLanguage(lng)) localStorage.setItem(STORAGE_KEY, lng);
};
sync(i18n.language);
i18n.on('languageChanged', sync);

export default i18n;
