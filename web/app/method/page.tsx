"use client";
/** «Как это работает»: все цифры качества берутся из models/v2/cv_metrics.json, не вписаны руками. */
import cv from "@/lib/data/cv_metrics.json";
import { useLang } from "@/components/LangProvider";

const f = (x: number) => x.toFixed(3);

export default function Method() {
  const { t } = useLang();
  const rows = [
    { name: t("m_q_cvd"), nn: cv.cvd10.neural_net, lr: cv.cvd10.logistic_regression, ref: cv.cvd10.dagostino_2008_bmi, age: cv.cvd10.age_only, n: cv.cvd10.n, e: cv.cvd10.events },
    { name: t("m_q_diab"), nn: cv.undx_diab.neural_net, lr: cv.undx_diab.logistic_regression, ref: null, age: cv.undx_diab.age_only, n: cv.undx_diab.n, e: cv.undx_diab.events },
    { name: t("m_q_pre"), nn: cv.dysgly.neural_net, lr: cv.dysgly.logistic_regression, ref: null, age: cv.dysgly.age_only, n: cv.dysgly.n, e: cv.dysgly.events },
  ];
  return (
    <article className="wrap page prose">
      <h1 className="display small-display">{t("m_title")}</h1>
      <p className="lead">{t("m_lead")}</p>

      <h2><span className="sec-n">01</span> {t("m_data_t")}</h2>
      <p>{t("m_data", { n_cvd: cv.cvd10.n.toLocaleString("ru-RU"), n_diab: cv.undx_diab.n.toLocaleString("ru-RU") })}</p>

      <h2><span className="sec-n">02</span> {t("m_model_t")}</h2>
      <p>{t("m_model")}</p>

      <h2><span className="sec-n">03</span> {t("m_quality_t")}</h2>
      <div className="table-scroll">
        <table className="metrics">
          <thead>
            <tr><th>{t("m_q_head")}</th><th>{t("m_q_nn")}</th><th>{t("m_q_lr")}</th><th>{t("m_q_ref")}</th><th>{t("m_q_age")}</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>{r.name}<span className="small"> · n={r.n.toLocaleString("ru-RU")}, events={r.e}</span></td>
                <td className="hl">{f(r.nn.auc)}<span className="ci"> [{f(r.nn.auc_ci95[0])}–{f(r.nn.auc_ci95[1])}]</span></td>
                <td>{f(r.lr.auc)}</td>
                <td>{r.ref ? f(r.ref.auc) : "—"}</td>
                <td>{f(r.age.auc)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small">{t("m_q_note")}</p>
      <p className="small">{t("m_youngq", { d: f(cv.undx_diab.age_20_39.neural_net_auc), g: f(cv.dysgly.age_20_39.neural_net_auc) })}</p>

      <h2><span className="sec-n">04</span> {t("m_recal_t")}</h2>
      <p>{t("m_recal")}</p>

      <h2><span className="sec-n">05</span> {t("m_young_t")}</h2>
      <p>{t("m_young")}</p>

      <h2><span className="sec-n">06</span> {t("m_limits_t")}</h2>
      <p>{t("m_limits")}</p>

      <p className="small sources">
        NHANES 1999–2018 & NCHS Linked Mortality Files 2019 (CDC) · WHO Global Health Estimates 2000–2023 · WHO GHO / NCD-RisC ·
        D&apos;Agostino RB et al., Circulation 2008;117:743–753 · Neter JE et al., Hypertension 2003;42:878–884 · ESC SCORE (2016) · Lloyd-Jones DM et al., Circulation 2022;146:e18–e43 (Life's Essential 8) · Lloyd-Jones DM et al., Circulation 2006;113:791–798 · ESC 2024 Hypertension Guidelines
      </p>
    </article>
  );
}
