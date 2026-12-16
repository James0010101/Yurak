"use client";
/**
 * Результат. Порядок: красные флаги → главное число → объяснение → шаги → когда проверяться → 103.
 *
 * Главное число зависит от возраста:
 *  40–79 — риск смерти от ССЗ за 10 лет (нейросеть, перекалибровка под Узбекистан);
 *  18–39 — «здоровье сердца» по шкале AHA Life's Essential 8: 10-летний риск в этом возрасте
 *          почти всегда низкий и ничего не говорит, а привычки как раз сейчас и решают.
 */
import { useMemo, useState } from "react";
import { AGE_RANGE, bmiOf, cvdRisk, diabetesProb, dysglyProb, explain, healthyTwin, type Person } from "@/lib/model";
import { cvdBand, diabetesBand, findAlerts, heartAge, CHOL } from "@/lib/clinical";
import { allSteps, steps } from "@/lib/advice";
import { bpCategory, le8, lifetimeGroup, LIFETIME, screeningKeys, type MetricId } from "@/lib/health";
import { saveResult } from "@/lib/history";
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

/** Шкала 0–100 для «здоровья сердца»: три зоны AHA. */
function HealthScale({ score }: { score: number }) {
  return (
    <div className="scale" aria-hidden="true">
      <div className="scale-bands">
        <span className="b-very_high" style={{ width: "50%" }} />
        <span className="b-moderate" style={{ width: "30%" }} />
        <span className="b-good" style={{ width: "20%" }} />
      </div>
      <div className="scale-marker" style={{ left: `${Math.min(100, Math.max(0, score))}%` }} />
      <div className="scale-ticks">
        {[50, 80].map((v) => (
          <span key={v} style={{ left: `${v}%` }}>{v}</span>
        ))}
      </div>
    </div>
  );
}

const METRIC_TIP: Record<MetricId, Key> = {
  activity: "tip_activity", nicotine: "tip_nicotine", sleep: "tip_sleep", bmi: "tip_bmi",
  lipids: "tip_lipids", glucose: "tip_glucose", bp: "tip_bp",
};

export function Results({ p, onEdit }: { p: Person; onEdit: () => void }) {
  const { t } = useLang();
  const [saved, setSaved] = useState(false);
  const alerts = findAlerts(p);
  const [lo, hi] = AGE_RANGE.cvd10;
  const cvdOk = !p.priorCvd && p.age >= lo && p.age <= hi;
  const diabOk = !p.priorCvd && p.age >= AGE_RANGE.undx_diab[0] && p.age <= AGE_RANGE.undx_diab[1];
  const young = p.age < lo;

  const r = useMemo(() => {
    const health = le8(p);
    if (p.priorCvd) return { health, risk: null, twin: null, dprob: null, gprob: null, heart: null, factors: [], steps: [], all: null };
    const risk = cvdOk ? cvdRisk(p) : null;
    return {
      health,
      risk,
      twin: cvdOk ? cvdRisk(healthyTwin(p)) : null,
      dprob: diabOk && !p.diabetes ? diabetesProb(p) : null,
      gprob: diabOk && !p.diabetes ? dysglyProb(p) : null,
      // Формула D'Agostino проверена для 30–74 лет
      heart: p.age >= 30 && p.age <= 79 ? heartAge(p) : null,
      factors: cvdOk ? explain(p, "cvd10").filter((f) => f.pp > 0) : [],
      steps: cvdOk ? steps(p) : [],
      all: cvdOk ? cvdRisk(allSteps(p)) : null,
    };
  }, [p, cvdOk, diabOk]);

  const band = r.risk != null ? cvdBand(r.risk) : null;
  const urgent = alerts.some((a) => a.level === "urgent");
  const nextKey: Key = urgent ? "next_urgent" : band ? (`next_${band}` as Key)
    : r.health.band === "low" ? "next_young_low" : "next_young";
  const chol = (mg: number) => `${(mg / CHOL).toFixed(1)} mmol/L`;
  const bpCat = bpCategory(p.sbp, p.dbp);
  const lg = lifetimeGroup(p);
  const lt = LIFETIME[p.male ? "male" : "female"];
  // Для 40+ не повторяем то, что уже есть в шагах нейросети (курение, давление, вес, холестерин)
  const covered = new Set<MetricId>(r.steps.map((s) => ({ smoking: "nicotine", pressure: "bp", weight: "bmi", cholesterol: "lipids" } as const)[s.id]));
  const weak = r.health.metrics
    .filter((m) => m.points !== null && m.points < 80 && !covered.has(m.id))
    .sort((a, b) => a.points! - b.points!);

  const share = async () => {
    const url = window.location.origin + "/";
    const text = t("share_text");
    if (navigator.share) {
      try { await navigator.share({ title: "Yurak", text, url }); } catch { /* пользователь закрыл окно */ }
    } else {
      window.open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`, "_blank", "noopener");
    }
  };
  const save = () => {
    saveResult({
      date: new Date().toISOString(), age: p.age, sbp: p.sbp, dbp: p.dbp, bmi: bmiOf(p),
      cvd: r.risk, le8: r.health.score, diab: r.dprob, heartAge: r.heart?.years ?? null,
    });
    setSaved(true);
  };

  return (
    <div className="results">
      <div className="res-top">
        <h1 className="res-title">{t("res_title")}</h1>
        <div className="res-actions no-print">
          <button className="btn-ghost" onClick={onEdit}>← {t("edit")}</button>
          <button className="btn-ghost" onClick={() => window.print()}>{t("print")}</button>
          <button className="btn-ghost" onClick={save} disabled={saved}>{saved ? t("saved") : t("save")}</button>
          <button className="btn-ghost" onClick={share}>{t("share")}</button>
        </div>
      </div>
      <p className="res-meta">
        {p.male ? t("male") : t("female")}, {p.age} · {Math.round(p.sbp)}/{Math.round(p.dbp)} mmHg{" "}
        <span className={`bp-chip bp-${bpCat}`}>{t(`bp_${bpCat}` as Key)}</span> · {t("bmi")} {bmiOf(p).toFixed(1)}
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

      {!p.priorCvd && p.age > hi && (
        <section className="block notice">
          <h2>{t("age_out_title")}</h2>
          <p>{t("age_old_text")}</p>
        </section>
      )}

      {/* Главное число для 40–79 */}
      {r.risk !== null && band && (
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

      {/* Главное число для молодых — здоровье сердца */}
      {young && !p.priorCvd && (
        <section className={`hero-result hband-${r.health.band ?? "none"}`}>
          <div className="hr-main">
            <p className="kicker">{t("le8_title")}</p>
            {r.health.score !== null ? (
              <>
                <p className="big-number">{Math.round(r.health.score)}<span className="of100">/100</span></p>
                <p className="band-label">{t(`le8_${r.health.band}` as Key)}</p>
                <HealthScale score={r.health.score} />
                <p className="small">{t("le8_scale", { n: r.health.known })}</p>
              </>
            ) : (
              <p>{t("le8_need_more")}</p>
            )}
          </div>
          <div className="hr-side">
            <p>{t("young_why")}</p>
            <p className="small">{t("le8_source")}</p>
          </div>
        </section>
      )}

      {!p.priorCvd && (r.heart || r.dprob !== null || p.diabetes) && (
        <div className="grid-2">
          {r.heart && (
            <section className="block">
              <p className="kicker">{t("res_heart_age")}</p>
              <p className="mid-number">{Math.round(r.heart.years)}</p>
              <p className="small">{t("res_heart_age_note", { age: p.age, model: r.heart.model === "office" ? t("model_office") : "" })}</p>
            </section>
          )}
          <section className="block">
            <p className="kicker">{t("res_diab")}</p>
            {p.diabetes ? (
              <p>{t("res_diab_known")}</p>
            ) : r.dprob !== null && r.gprob !== null ? (
              <>
                <p className="mid-number">{pct(r.dprob)}</p>
                <p className={`band-chip d-${diabetesBand(r.dprob)}`}>{t(`band_${diabetesBand(r.dprob)}` as Key)}</p>
                <p className="pre-line">{t("res_prediab", { v: pct(r.gprob) })}</p>
                <p>{diabetesBand(r.dprob) !== "low" || r.gprob >= 0.4 ? t("res_diab_advice") : p.age >= 35 ? t("res_diab_age") : ""}</p>
                <p className="small">{t("res_diab_note")}</p>
              </>
            ) : null}
          </section>
        </div>
      )}

      {/* Разбор по 7 показателям — для всех возрастов */}
      {!p.priorCvd && (
        <section className="block">
          <h2>{young ? t("le8_breakdown") : t("le8_title")}{!young && r.health.score !== null && <span className="h-score"> · {Math.round(r.health.score)}/100</span>}</h2>
          <p className="small">{t("le8_breakdown_note")}</p>
          <ul className="le8-list">
            {r.health.metrics.map((m) => (
              <li key={m.id} className={m.points === null ? "m-unknown" : m.points >= 80 ? "m-good" : m.points >= 50 ? "m-mid" : "m-bad"}>
                <span className="m-label">{t(`m_${m.id}` as Key)}</span>
                <span className="m-track"><span className="m-fill" style={{ width: `${m.points ?? 0}%` }} /></span>
                <span className="m-val">{m.points === null ? t("m_unknown") : m.points}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {r.factors.length > 0 && (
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

      {cvdOk && (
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

      {/* Привычки: советы по слабым показателям шкалы — главное для молодых, полезно всем */}
      {!p.priorCvd && weak.length > 0 && (
        <section className="block">
          <h2>{young ? t("res_steps") : t("habits_title")}</h2>
          <ol className="tips">
            {weak.map((m, i) => (
              <li key={m.id}>
                <span className="step-n">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <p className="step-title">{t(`m_${m.id}` as Key)} · {m.points}/100</p>
                  <p>{t(METRIC_TIP[m.id])}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Пожизненный риск — показываем до 60 лет: для молодых это самый наглядный аргумент */}
      {!p.priorCvd && p.age < 60 && (
        <section className="block">
          <h2>{t("lt_title")}</h2>
          <p>{t("lt_lead")}</p>
          <ul className="lt">
            <li className={lg === "optimal" ? "lt-on" : ""}><span className="lt-v">{lt.optimal}%</span><span>{t("lt_optimal")}</span></li>
            <li className={lg === "middle" || lg === "unknown" ? "lt-on" : ""}><span className="lt-v">≈{lt.all}%</span><span>{t("lt_all")}</span></li>
            <li className={lg === "major2" ? "lt-on" : ""}><span className="lt-v">{lt.major2}%</span><span>{t("lt_major2")}</span></li>
          </ul>
          <p className="small">{t(`lt_you_${lg}` as Key)} {t("lt_source")}</p>
        </section>
      )}

      {!p.priorCvd && (
        <section className="block">
          <h2>{t("scr_title")}</h2>
          <ul className="scr">
            {screeningKeys(p).map((k) => <li key={k}>{t(k as Key)}</li>)}
          </ul>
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
        <p className="small no-print"><a href="/learn/">{t("learn_more")} →</a></p>
      </section>
    </div>
  );
}
