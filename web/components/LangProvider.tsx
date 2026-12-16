"use client";
/**
 * Язык интерфейса: хранится в localStorage (это не медицинские данные), по умолчанию —
 * узбекский; если браузер на русском — русский.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { LANGS, tr, type Key, type Lang } from "@/lib/i18n";

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (k: Key, v?: Record<string, string | number>) => string };
const LangCtx = createContext<Ctx | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("uz");
  useEffect(() => {
    const saved = localStorage.getItem("yurak-lang") as Lang | null;
    if (saved && LANGS.includes(saved)) setLangState(saved);
    else if (navigator.language.toLowerCase().startsWith("ru")) setLangState("ru");
    else if (navigator.language.toLowerCase().startsWith("en")) setLangState("en");
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = (l: Lang) => {
    setLangState(l);
    localStorage.setItem("yurak-lang", l);
  };
  return <LangCtx.Provider value={{ lang, setLang, t: (k, v) => tr(lang, k, v) }}>{children}</LangCtx.Provider>;
}

export function useLang() {
  const c = useContext(LangCtx);
  if (!c) throw new Error("useLang вне LangProvider");
  return c;
}
