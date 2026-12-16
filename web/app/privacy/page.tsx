"use client";
import { useLang } from "@/components/LangProvider";

export default function Privacy() {
  const { t } = useLang();
  return (
    <article className="wrap page prose">
      <h1 className="display small-display">{t("p_title")}</h1>
      <p className="lead">{t("p_text")}</p>
    </article>
  );
}
