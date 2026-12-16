"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LANGS } from "@/lib/i18n";
import { useLang } from "./LangProvider";

/** Знак: гранат (anor) — символ Узбекистана, разрез в форме сердца. Чистая геометрия, без иллюстраций. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M12 4h8l-1.5 3h-5z" fill="var(--anor-deep)" />
      <circle cx="16" cy="18" r="12" fill="var(--anor)" />
      <path d="M16 25c-4-2.6-6.5-5-6.5-7.6a3.3 3.3 0 0 1 6.5-1 3.3 3.3 0 0 1 6.5 1c0 2.6-2.5 5-6.5 7.6z" fill="var(--paper)" />
    </svg>
  );
}

export function Header() {
  const { lang, setLang, t } = useLang();
  const path = usePathname();
  const nav = [
    { href: "/", key: "nav_check" as const },
    { href: "/learn/", key: "nav_learn" as const },
    { href: "/method/", key: "nav_method" as const },
    { href: "/privacy/", key: "nav_privacy" as const },
  ];
  return (
    <header className="site-header no-print">
      <div className="wrap header-row">
        <Link href="/" className="wordmark" aria-label="Yurak">
          <Mark />
          <span>Yurak</span>
        </Link>
        <nav className="nav">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className={path === n.href ? "active" : ""}>
              {t(n.key)}
            </Link>
          ))}
        </nav>
        <div className="langs" role="group" aria-label="Language">
          {LANGS.map((l) => (
            <button key={l} onClick={() => setLang(l)} className={l === lang ? "on" : ""} aria-pressed={l === lang}>
              {l.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  const { t } = useLang();
  return (
    <footer className="site-footer">
      <div className="wrap footer-row">
        <p>{t("disclaimer")}</p>
        <a href="https://github.com/James0010101/Yurak" target="_blank" rel="noreferrer" className="no-print">
          {t("source_code")} ↗
        </a>
      </div>
    </footer>
  );
}
