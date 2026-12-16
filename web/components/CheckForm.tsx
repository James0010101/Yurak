"use client";
/**
 * Анкета. Хранит ответы как строки (так удобно вводить), а в Person превращает только
 * при расчёте. Анализы можно вводить в ммоль/л или мг/дл — внутри всё в мг/дл.
 */
import { useState } from "react";
import type { Person } from "@/lib/model";
import { CHOL, GLU } from "@/lib/clinical";
import { useLang } from "./LangProvider";
import type { Key } from "@/lib/i18n";

export type Answers = {
  age: string; male: boolean | null; height: string; weight: string; waist: string;
  sbp: string; dbp: string; bpMeds: boolean | null; smoker: boolean | null; diabetes: boolean | null;
  famDiab: "yes" | "no" | "dk" | null; famHeart: boolean | null; priorCvd: boolean | null;
  tc: string; hdl: string; glucose: string; units: "mmol" | "mgdl";
};

export const EMPTY: Answers = {
  age: "", male: null, height: "", weight: "", waist: "", sbp: "", dbp: "", bpMeds: false, smoker: false,
  diabetes: false, famDiab: "dk", famHeart: false, priorCvd: false, tc: "", hdl: "", glucose: "", units: "mmol",
};

const num = (s: string) => {
  const v = parseFloat(s.replace(",", "."));
  return Number.isFinite(v) ? v : null;
};

/** Проверка диапазонов: отсекаем опечатки (давление 1400, рост 17). */
export function toPerson(a: Answers): Person | null {
  const age = num(a.age), h = num(a.height), w = num(a.weight), sbp = num(a.sbp), dbp = num(a.dbp);
  if (age === null || h === null || w === null || sbp === null || dbp === null || a.male === null) return null;
  if (age < 18 || age > 100 || h < 120 || h > 230 || w < 30 || w > 250 || sbp < 80 || sbp > 260 || dbp < 40 || dbp > 160 || dbp >= sbp) return null;
  const lab = (s: string, f: number, lo: number, hi: number) => {
    const v = num(s);
    if (v === null) return null;
    const mg = a.units === "mmol" ? v * f : v;
    return mg >= lo && mg <= hi ? mg : null;
  };
  const waist = num(a.waist);
  return {
    age, male: a.male, sbp, dbp, bpMeds: !!a.bpMeds, heightCm: h, weightKg: w,
    waistCm: waist !== null && waist >= 50 && waist <= 200 ? waist : null,
    smoker: !!a.smoker, diabetes: !!a.diabetes,
    tcMgdl: lab(a.tc, CHOL, 80, 500), hdlMgdl: lab(a.hdl, CHOL, 15, 150), glucoseMgdl: lab(a.glucose, GLU, 40, 600),
    famDiabetes: a.famDiab === "yes" ? true : a.famDiab === "no" ? false : null,
    famHeart: !!a.famHeart, priorCvd: !!a.priorCvd,
  };
}

function Field({ label, help, unit, value, onChange, step = "1", id }: {
  label: string; help?: string; unit?: string; value: string; onChange: (v: string) => void; step?: string; id: string;
}) {
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">{label}</span>
      <span className="field-input">
        <input id={id} inputMode="decimal" type="text" value={value} onChange={(e) => onChange(e.target.value)} data-step={step} autoComplete="off" />
        {unit && <span className="unit">{unit}</span>}
      </span>
      {help && <span className="field-help">{help}</span>}
    </label>
  );
}

function Choice<T extends string | boolean>({ label, value, options, onChange }: {
  label: string; value: T | null; options: { v: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      <span className="field-label">{label}</span>
      <div className="seg">
        {options.map((o) => (
          <button type="button" key={String(o.v)} role="radio" aria-checked={value === o.v}
            className={value === o.v ? "on" : ""} onClick={() => onChange(o.v)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CheckForm({ initial, onSubmit }: { initial: Answers; onSubmit: (a: Answers) => void }) {
  const { t } = useLang();
  const [a, setA] = useState<Answers>(initial);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof Answers>(k: K, v: Answers[K]) => setA((s) => ({ ...s, [k]: v }));
  const yn = [{ v: true, label: t("yes") }, { v: false, label: t("no") }];
  const u = a.units === "mmol" ? "mmol/L" : "mg/dL";
  const valid = toPerson(a) !== null;

  const Section = ({ n, title, children }: { n: string; title: Key; children: React.ReactNode }) => (
    <section className="form-sec">
      <div className="sec-head"><span className="sec-n">{n}</span><h2>{t(title)}</h2></div>
      <div className="sec-body">{children}</div>
    </section>
  );

  return (
    <form className="check-form" onSubmit={(e) => { e.preventDefault(); setTried(true); if (valid) onSubmit(a); }} noValidate>
      {Section({ n: "01", title: "sec_you", children: (<>
        <Field id="age" label={t("age")} value={a.age} onChange={(v) => set("age", v)} />
        <Choice label={t("sex")} value={a.male} options={[{ v: true, label: t("male") }, { v: false, label: t("female") }]} onChange={(v) => set("male", v)} />
        <Choice label={t("prior_cvd")} value={a.priorCvd} options={yn} onChange={(v) => set("priorCvd", v)} />
      </>) })}
      {Section({ n: "02", title: "sec_body", children: (<>
        <div className="pair">
          <Field id="height" label={t("height")} value={a.height} onChange={(v) => set("height", v)} />
          <Field id="weight" label={t("weight")} value={a.weight} onChange={(v) => set("weight", v)} />
        </div>
        <Field id="waist" label={t("waist")} help={t("waist_help")} value={a.waist} onChange={(v) => set("waist", v)} />
        <div className="pair">
          <Field id="sbp" label={t("sbp")} unit="mmHg" value={a.sbp} onChange={(v) => set("sbp", v)} />
          <Field id="dbp" label={t("dbp")} unit="mmHg" value={a.dbp} onChange={(v) => set("dbp", v)} />
        </div>
        <p className="field-help wide">{t("bp_help")}</p>
        <Choice label={t("bp_meds")} value={a.bpMeds} options={yn} onChange={(v) => set("bpMeds", v)} />
      </>) })}
      {Section({ n: "03", title: "sec_habits", children: (<>
        <Choice label={t("smoker")} value={a.smoker} options={yn} onChange={(v) => set("smoker", v)} />
        <Choice label={t("diabetes")} value={a.diabetes} options={yn} onChange={(v) => set("diabetes", v)} />
        <Choice label={t("fam_diab")} value={a.famDiab}
          options={[{ v: "yes", label: t("yes") }, { v: "no", label: t("no") }, { v: "dk", label: t("dont_know") }]}
          onChange={(v) => set("famDiab", v)} />
        <Choice label={t("fam_heart")} value={a.famHeart} options={yn} onChange={(v) => set("famHeart", v)} />
      </>) })}
      {Section({ n: "04", title: "sec_labs", children: (<>
        <p className="field-help wide">{t("labs_help")}</p>
        <Choice label={t("units")} value={a.units} options={[{ v: "mmol", label: "mmol/L" }, { v: "mgdl", label: "mg/dL" }]} onChange={(v) => set("units", v)} />
        <div className="trio">
          <Field id="tc" label={t("tc")} unit={u} value={a.tc} onChange={(v) => set("tc", v)} />
          <Field id="hdl" label={t("hdl")} unit={u} value={a.hdl} onChange={(v) => set("hdl", v)} />
          <Field id="glucose" label={t("glucose")} unit={u} value={a.glucose} onChange={(v) => set("glucose", v)} />
        </div>
      </>) })}
      <div className="form-submit">
        {tried && !valid && <p className="hint-error" role="alert">{t("required_hint")}</p>}
        <button type="submit" className="btn-primary">{t("calculate")} →</button>
      </div>
    </form>
  );
}
