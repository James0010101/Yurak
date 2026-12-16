"use client";
/**
 * «Знания»: короткие правила о давлении, нормах, инфаркте, инсульте и привычках.
 * Тексты — в lib/i18n_extra.ts (пункты списка разделены \n), источники перечислены внизу.
 */
import { useLang } from "@/components/LangProvider";
import type { Key } from "@/lib/i18n";

const SECTIONS: { t: Key; body: Key; tone?: "urgent" }[] = [
  { t: "l_mi_t", body: "l_mi", tone: "urgent" },
  { t: "l_stroke_t", body: "l_stroke", tone: "urgent" },
  { t: "l_bp_t", body: "l_bp" },
  { t: "l_norms_t", body: "l_norms" },
  { t: "l_young_t", body: "l_young" },
  { t: "l_food_t", body: "l_food" },
];

export default function Learn() {
  const { t } = useLang();
  return (
    <article className="wrap page prose learn">
      <h1 className="display small-display">{t("l_title")}</h1>
      <p className="lead">{t("l_lead")}</p>
      {SECTIONS.map((s, i) => (
        <section key={s.t} className={s.tone === "urgent" ? "learn-sec urgent" : "learn-sec"}>
          <h2><span className="sec-n">{String(i + 1).padStart(2, "0")}</span> {t(s.t)}</h2>
          <ul>
            {t(s.body).split("\n").map((line) => <li key={line}>{line}</li>)}
          </ul>
        </section>
      ))}
      <p className="small sources">{t("l_source")}</p>
    </article>
  );
}
