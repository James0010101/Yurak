/**
 * lib/clinical.ts — проверенные клинические формулы и правила (перенос из core/clinical.py, core/alerts.py).
 *
 * «Возраст сердца» — D'Agostino et al., Circulation 2008 (Framingham General CVD).
 * Коэффициенты сверены с framinghamheartstudy.org в первой версии проекта.
 * Есть анализы → лабораторная модель; нет → офисная модель по ИМТ.
 */
import type { Person } from "./model";
import { bmiOf } from "./model";

const LAB = {
  male: { age: 3.06117, tc: 1.1237, hdl: -0.93263, sbpU: 1.93303, sbpT: 1.99881, smk: 0.65451, dm: 0.57367 },
  female: { age: 2.32888, tc: 1.20904, hdl: -0.70833, sbpU: 2.76157, sbpT: 2.82263, smk: 0.52873, dm: 0.69154 },
};
const OFFICE = {
  male: { age: 3.11296, bmi: 0.79277, sbpU: 1.85508, sbpT: 1.92672, smk: 0.70953, dm: 0.5316 },
  female: { age: 2.72107, bmi: 0.51125, sbpU: 2.81291, sbpT: 2.88267, smk: 0.61868, dm: 0.77763 },
};
const DEFAULT_HDL = 45; // мг/дл, если человек не знает HDL, но знает общий холестерин

/** Диабет для формулы: диагноз ИЛИ глюкоза натощак ≥ 7.0 ммоль/л (126 мг/дл), критерий ВОЗ. */
export const diabetesForFormula = (p: Person) => p.diabetes || (p.glucoseMgdl !== null && p.glucoseMgdl >= 126);

/**
 * Возраст сердца: возраст, в котором «эталонный» человек (САД 125 без лечения,
 * ХС 180, HDL 45 или ИМТ 22.5, не курит, без диабета) имеет такой же риск.
 * Замкнутая формула: exp((L_человека − C_эталона) / β_возраста).
 */
export function heartAge(p: Person): { years: number; model: "lab" | "office" } {
  const s = p.male ? "male" : "female";
  const dm = diabetesForFormula(p) ? 1 : 0;
  const smk = p.smoker ? 1 : 0;
  let L: number, cRef: number, bAge: number, model: "lab" | "office";
  if (p.tcMgdl !== null) {
    const c = LAB[s];
    const hdl = p.hdlMgdl ?? DEFAULT_HDL;
    L = c.age * Math.log(p.age) + c.tc * Math.log(p.tcMgdl) + c.hdl * Math.log(hdl) +
      (p.bpMeds ? c.sbpT : c.sbpU) * Math.log(p.sbp) + c.smk * smk + c.dm * dm;
    cRef = c.tc * Math.log(180) + c.hdl * Math.log(45) + c.sbpU * Math.log(125);
    bAge = c.age;
    model = "lab";
  } else {
    const c = OFFICE[s];
    L = c.age * Math.log(p.age) + c.bmi * Math.log(bmiOf(p)) + (p.bpMeds ? c.sbpT : c.sbpU) * Math.log(p.sbp) +
      c.smk * smk + c.dm * dm;
    cRef = c.bmi * Math.log(22.5) + c.sbpU * Math.log(125);
    bAge = c.age;
    model = "office";
  }
  return { years: Math.min(95, Math.max(18, Math.exp((L - cRef) / bAge))), model };
}

export type Alert = { level: "urgent" | "soon"; key: string };

/** Находки, с которыми нужно к врачу независимо от прогноза. */
export function findAlerts(p: Person): Alert[] {
  const out: Alert[] = [];
  if (p.sbp >= 180 || p.dbp >= 110) out.push({ level: "urgent", key: "alert_bp_severe" }); // ESC/ESH 2018, 3-я степень АГ
  if (p.glucoseMgdl !== null && p.glucoseMgdl >= 126 && !p.diabetes) out.push({ level: "soon", key: "alert_glucose" }); // ВОЗ
  if (p.tcMgdl !== null && p.tcMgdl >= 290) out.push({ level: "soon", key: "alert_chol" }); // ≥ 7.5 ммоль/л
  if (bmiOf(p) >= 40) out.push({ level: "soon", key: "alert_bmi" }); // ожирение III степени, ВОЗ
  return out;
}

/**
 * Категории 10-летнего риска СМЕРТИ от ССЗ — по шкале SCORE (ESC 2016):
 * < 1 % низкий, 1–5 % умеренный, 5–10 % высокий, ≥ 10 % очень высокий.
 */
export type Band = "low" | "moderate" | "high" | "very_high";
export function cvdBand(risk: number): Band {
  if (risk >= 0.1) return "very_high";
  if (risk >= 0.05) return "high";
  if (risk >= 0.01) return "moderate";
  return "low";
}

/** Пороги приложения для скрининга диабета (не клинический стандарт — помечено в интерфейсе). */
export function diabetesBand(p: number): "low" | "moderate" | "high" {
  if (p >= 0.15) return "high";
  if (p >= 0.05) return "moderate";
  return "low";
}

// Единицы: 1 ммоль/л холестерина = 38.67 мг/дл, глюкозы = 18.016 мг/дл
export const CHOL = 38.67;
export const GLU = 18.016;
