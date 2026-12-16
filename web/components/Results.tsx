"use client";
/** Результат: сначала красные флаги, потом главное число, затем объяснение и шаги. */
import { useMemo } from "react";
import { AGE_RANGE, bmiOf, cvdRisk, diabetesProb, explain, healthyTwin, type Person } from "@/lib/model";
import { cvdBand, diabetesBand, findAlerts, heartAge, CHOL } from "@/lib/clinical";
import { allSteps, steps } from "@/lib/advice";
import type { Key } from "@/lib/i18n";
import { useLang } from "./LangProvider";

const pct = (x: number) => (x < 0.001 ? "<0.1%" : `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`);

/** Шкала SCORE: 4 зоны, метка на логарифмической оси 0.2%…30%. */
function RiskScale({ risk }: { risk: number }) {
  const pos = (v: number) => (Math.log(v / 0.002) / Math.log(0.3 / 0.002)) * 100;
  const x = Math.min(100, Math.max(0, pos(Math.max(risk, 0.002))));
  return (
    <div className="scale" aria-hidden="true">
      <div className="scale-bands">
        <span className="b-low" style={{ width: `${pos(0.01)}%` }} />
        <span className="b-moderate" style={{ width: `${pos(0.05) - pos(0.01)}%` }} />
        <span className="b-high" style={{ width: `${pos(0.1) - pos(0.05)}%` }} />
        <span className="b-very_high" style={{ width: `${100 - pos(0.1)}%` }} />
      </div>
      <div className="scale-marker" style={{ left: `${x}%` }} />
      <div className="scale-ticks">
        {[0.01, 0.05, 0.1].map((v) => (
          <span key={v} style={{ left: `${pos(v)}%` }}>{v * 100}%</span>
        ))}
      </div>
    </div>
  );
}

export function Results({ p, onEdit }: { p: Person; onEdit: () => void }) {
  const { t } = useLang();
  const alerts = findAlerts(p);
  const [lo, hi] = AGE_RANGE.cvd10;
  const cvdOk = !p.priorCvd && p.age >= lo && p.age <= hi;
  const diabOk = !p.priorCvd && p.age >= AGE_RANGE.undx_diab[0] && p.age <= AGE_RANGE.undx_diab[1];

  const r = useMemo(() => {
    if (p.priorCvd) return null;
    const risk = cvdOk ? cvdRisk(p) : null;
    const twin = cvdOk ? cvdRisk(healthyTwin(p)) : null;
    const dprob = diabOk && !p.diabetes ? diabetesProb(p) : null;
    return {
      risk, twin, dprob,
      heart: heartAge(p),
      factors: cvdOk ? explain(p, "cvd10").filter((f) => f.pp > 0) : [],
      steps: cvdOk ? steps(p) : [],
      all: cvdOk ? cvdRisk(allSteps(p)) : null,
    };
  }, [p, cvdOk, diabOk]);

  const band = r?.risk != null ? cvdBand(r.risk) : null;
  const urgent = alerts.some((a) => a.level === "urgent");
  const nextKey: Key = urgent ? "next_urgent" : band ? (`next_${band}` as Key) : "next_moderate";
  const chol = (mg: number) => `${(mg / CHOL).toFixed(1)} mmol/L`;

  return (
    <div className="results">
      <div className="res-top">
        <h1 className="res-title">{t("res_title")}</h1>
        <div className="res-actions no-print">
          <button className="btn-ghost" onClick={onEdit}>← {t("edit")}</button>
          <button className="btn-ghost" onClick={() => window.print()}>{t("print")}</button>
        </div>
      </div>
      <p className="res-meta">
        {p.male ? t("male") : t("female")}, {p.age} · {Math.round(p.sbp)}/{Math.round(p.dbp)} mmHg · {t("bmi")} {bmiOf(p).toFixed(1)}
      </p>

      {alerts.length > 0 && (
        <div className="alerts">
          {alerts.map((a) => (
            <p key={a.key} className={`alert alert-${a.level}`}><strong>!</strong> {t(a.key as Key)}</p>
          ))}
        </div>
      )}

      {p.priorCvd && (
        <section className="block notice">
          <h2>{t("prior_title")}</h2>
          <p>{t("prior_text")}</p>
        </section>
      )}

      {r && !cvdOk && (
        <section className="block notice">
          <h2>{t("age_out_title")}</h2>
          <p>{t("age_out_text")}</p>
        </section>
      )}

      {r && r.risk !== null && band && (
        <section className={`hero-result band-${band}`}>
          <div className="hr-main">
            <p className="kicker">{t("res_cvd")}</p>
            <p className="big-number">{pct(r.risk)}</p>
            <p className="band-label">{t(`band_${band}` as Key)}</p>
            <RiskScale risk={r.risk} />
            <p className="small">{t("band_scale")}</p>
          </div>
          <div className="hr-side">
            <p>
              {r.twin && r.risk / r.twin >= 1.15
                ? t("res_compare", { x: (r.risk / r.twin).toFixed(1), y: pct(r.twin) })
                : t("res_compare_same")}
            </p>
            <p className="small">{t("res_cvd_note")}</p>
          </div>
        </section>
      )}

      {r && (
        <div className="grid-2">
          <section className="block">
            <p className="kicker">{t("res_heart_age")}</p>
            <p className="mid-number">{Math.round(r.heart.years)}</p>
            <p className="small">{t("res_heart_age_note", { age: p.age, model: r.heart.model === "office" ? t("model_office") : "" })}</p>
          </section>
          <section className="block">
            <p className="kicker">{t("res_diab")}</p>
            {p.diabetes ? (
              <p>{t("res_diab_known")}</p>
            ) : r.dprob !== null ? (
              <>
                <p className="mid-number">{pct(r.dprob)}</p>
                <p className={`band-chip d-${diabetesBand(r.dprob)}`}>{t(`band_${diabetesBand(r.dprob)}` as Key)}</p>
                <p>{diabetesBand(r.dprob) !== "low" ? t("res_diab_advice") : p.age >= 35 ? t("res_diab_age") : ""}</p>
                <p className="small">{t("res_diab_note")}</p>
              </>
            ) : null}
          </section>
        </div>
      )}

      {r && r.factors.length > 0 && (
        <section className="block">
          <h2>{t("res_factors")}</h2>
          <p className="small">{t("res_factors_note")}</p>
          <ul className="bars">
            {r.factors.map((f) => {
              const max = r.factors[0].pp;
              return (
                <li key={f.group}>
                  <span className="bar-label">{t(`f_${f.group}` as Key)}</span>
                  <span className="bar-track"><span className="bar-fill" style={{ width: `${(f.pp / max) * 100}%` }} /></span>
                  <span className="bar-val">+{f.pp.toFixed(1)} {t("pp")}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {r && cvdOk && (
        <section className="block">
          <h2>{t("res_steps")}</h2>
          {r.steps.length === 0 ? (
            <p>{t("res_no_steps")}</p>
          ) : (
            <>
              <p className="small">{t("res_steps_note")}</p>
              <ol className="steps">
                {r.steps.map((s, i) => (
                  <li key={s.id}>
                    <span className="step-n">{String(i + 1).padStart(2, "0")}</span>
                    <div>
                      <p className="step-title">
                        {s.id === "pressure" && t("step_pressure", { sbp: s.target!.sbp!, dbp: s.target!.dbp! })}
                        {s.id === "smoking" && t("step_smoking")}
                        {s.id === "weight" && t("step_weight", { kg: Math.round(s.target!.weightKg!) })}
                        {s.id === "cholesterol" && t("step_cholesterol", { v: chol(s.target!.tcMgdl!) })}
                      </p>
                      <p className="small">{t(`step_${s.id}_how` as Key)}</p>
                    </div>
                    <div className="step-gain">
                      <span>−{Math.max(0, s.cvdDelta).toFixed(1)} {t("pp")}</span>
                      {s.diabDelta > 0.3 && <span className="small">−{s.diabDelta.toFixed(1)} {t("pp")} {t("diab_short")}</span>}
                    </div>
                  </li>
                ))}
              </ol>
              {r.all !== null && r.risk !== null && (
                <p className="all-steps">{t("res_all_steps", { from: pct(r.risk), to: pct(r.all) })}</p>
              )}
            </>
          )}
        </section>
      )}

      <section className="block next">
        <h2>{t("next_title")}</h2>
        <p className="next-text">{t(nextKey)}</p>
        {p.famHeart && <p>{t("fam_heart_note")}</p>}
      </section>

      <section className="emergency">
        <p className="em-title">{t("emergency_title")}</p>
        <p>{t("emergency_list")}</p>
      </section>
    </div>
  );
}
