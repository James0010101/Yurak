"use client";
/**
 * Главная: обложка → анкета → результат. Одна страница, три состояния.
 * Ответы живут только в памяти вкладки (useState) — ни cookies, ни сервера.
 */
import { useState } from "react";
import { CheckForm, EMPTY, toPerson, type Answers } from "@/components/CheckForm";
import { Results } from "@/components/Results";
import { useLang } from "@/components/LangProvider";
import { Mark } from "@/components/Header";
import cv from "@/lib/data/cv_metrics.json";

type Stage = "intro" | "form" | "result";

export default function Home() {
  const { t } = useLang();
  const [stage, setStage] = useState<Stage>("intro");
  const [answers, setAnswers] = useState<Answers>(EMPTY);
  const go = (s: Stage) => {
    setStage(s);
    window.scrollTo({ top: 0 });
  };

  if (stage === "form")
    return (
      <div className="wrap page">
        <CheckForm initial={answers} onSubmit={(a) => { setAnswers(a); go("result"); }} />
      </div>
    );

  if (stage === "result") {
    const p = toPerson(answers);
    if (p) return <div className="wrap page"><Results p={p} onEdit={() => go("form")} /></div>;
  }

  return (
    <div className="wrap intro">
      <div className="intro-main">
        <p className="kicker"><Mark size={18} /> {t("tagline")}</p>
        <h1 className="display">{t("hero_title")}</h1>
        <p className="lead">{t("hero_lead")}</p>
        <button className="btn-primary" onClick={() => go("form")}>{t("start")} →</button>
      </div>
      <ol className="facts">
        <li><span className="fact-n">#1</span><span>{t("fact_1")}</span></li>
        <li><span className="fact-n">{cv.cvd10.n.toLocaleString("ru-RU")}</span><span>{t("fact_2")}</span></li>
        <li><span className="fact-n">0</span><span>{t("fact_3")}</span></li>
      </ol>
    </div>
  );
}
