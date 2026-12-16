"use client";
/**
 * Главная: обложка → анкета → результат. Одна страница, три состояния.
 * Ответы живут только в памяти вкладки (useState). История — только если человек сам нажал
 * «Сохранить» (lib/history.ts, localStorage этого устройства).
 */
import { useEffect, useState } from "react";
import { CheckForm, EMPTY, toPerson, type Answers } from "@/components/CheckForm";
import { Results } from "@/components/Results";
import { useLang } from "@/components/LangProvider";
import { Mark } from "@/components/Header";
import { clearHistory, loadHistory, type Saved } from "@/lib/history";
import cv from "@/lib/data/cv_metrics.json";

type Stage = "intro" | "form" | "result";

function History() {
  const { t, lang } = useLang();
  const [items, setItems] = useState<Saved[]>([]);
  useEffect(() => setItems(loadHistory()), []);
  if (items.length === 0) return null;
  const loc = lang === "en" ? "en-GB" : lang === "uz" ? "uz-Latn" : "ru-RU";
  return (
    <section className="history">
      <div className="hist-head">
        <h2>{t("hist_title")}</h2>
        <button className="btn-link" onClick={() => { clearHistory(); setItems([]); }}>{t("hist_clear")}</button>
      </div>
      <p className="small">{t("hist_note")}</p>
      <div className="table-scroll">
        <table className="metrics">
          <thead>
            <tr><th></th><th>mmHg</th><th>{t("bmi")}</th><th>{t("hist_cvd")}</th><th>{t("hist_le8")}</th><th>{t("hist_heart")}</th></tr>
          </thead>
          <tbody>
            {items.map((h) => (
              <tr key={h.date}>
                <td>{new Date(h.date).toLocaleDateString(loc)}</td>
                <td>{Math.round(h.sbp)}/{Math.round(h.dbp)}</td>
                <td>{h.bmi.toFixed(1)}</td>
                <td>{h.cvd === null ? "—" : `${(h.cvd * 100).toFixed(1)}%`}</td>
                <td>{h.le8 === null ? "—" : Math.round(h.le8)}</td>
                <td>{h.heartAge === null ? "—" : Math.round(h.heartAge)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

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
        <p className="young-cta">{t("young_cta")}</p>
      </div>
      <ol className="facts">
        <li><span className="fact-n">#1</span><span>{t("fact_1")}</span></li>
        <li><span className="fact-n">{cv.cvd10.n.toLocaleString("ru-RU")}</span><span>{t("fact_2")}</span></li>
        <li><span className="fact-n">0</span><span>{t("fact_3")}</span></li>
      </ol>
      <History />
    </div>
  );
}
