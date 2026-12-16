/**
 * lib/advice.ts — «что изменить»: правила из рекомендаций определяют, ЕСТЬ ли проблема,
 * а нейросеть считает, НАСКОЛЬКО шаг снизит риск. Шаги сортируются по пользе.
 */
import { cvdRisk, diabetesProb, bmiOf, type Person } from "./model";

export type Step = {
  id: "smoking" | "pressure" | "weight" | "cholesterol";
  cvdDelta: number; // на сколько процентных пунктов снизится риск смерти от ССЗ
  diabDelta: number;
  target?: { sbp?: number; dbp?: number; weightKg?: number; tcMgdl?: number };
};

export function steps(p: Person): Step[] {
  const base = { cvd: cvdRisk(p), diab: diabetesProb(p) };
  const out: Step[] = [];
  const add = (id: Step["id"], changed: Person, target?: Step["target"]) => {
    out.push({
      id,
      cvdDelta: (base.cvd - cvdRisk(changed)) * 100,
      diabDelta: p.diabetes ? 0 : (base.diab - diabetesProb(changed)) * 100,
      target,
    });
  };
  // ВОЗ / ESC 2021: отказ от курения — самый сильный шаг
  if (p.smoker) add("smoking", { ...p, smoker: false });
  // ESC/ESH: цель < 130/80; считаем эффект снижения до 125/78
  if (p.sbp >= 135 || p.dbp >= 85) {
    const t = { sbp: Math.min(p.sbp, 125), dbp: Math.min(p.dbp, 78) };
    add("pressure", { ...p, ...t }, t);
  }
  // ВОЗ: при ИМТ ≥ 25 реалистичная цель — минус 5–10 % веса; считаем −10 %, но не ниже ИМТ 24.9
  if (bmiOf(p) >= 25) {
    const minW = 24.9 * (p.heightCm / 100) ** 2;
    const w = Math.max(minW, p.weightKg * 0.9);
    const waist = p.waistCm === null ? null : p.waistCm * 0.93;
    // Похудение снижает риск в основном через давление: −1.05 / −0.92 мм рт. ст. на каждый кг
    // (метаанализ Neter et al., Hypertension 2003). Модель видит эффект только через эти пути.
    const kg = p.weightKg - w;
    add("weight", { ...p, weightKg: w, waistCm: waist, sbp: Math.max(110, p.sbp - 1.05 * kg), dbp: Math.max(70, p.dbp - 0.92 * kg) }, { weightKg: w });
  }
  // ≥ 5.2 ммоль/л (200 мг/дл): цель — снизить на ~20 %
  if (p.tcMgdl !== null && p.tcMgdl >= 200) {
    const tc = Math.max(160, p.tcMgdl * 0.8);
    add("cholesterol", { ...p, tcMgdl: tc }, { tcMgdl: tc });
  }
  return out.sort((a, b) => b.cvdDelta - a.cvdDelta);
}

/** Все шаги вместе — «если сделать всё». */
export function allSteps(p: Person): Person {
  let q = { ...p };
  for (const s of steps(p)) {
    if (s.id === "smoking") q.smoker = false;
    if (s.target?.sbp) q = { ...q, sbp: s.target.sbp, dbp: s.target.dbp ?? q.dbp };
    if (s.target?.weightKg) {
      const kg = q.weightKg - s.target.weightKg;
      q = { ...q, weightKg: s.target.weightKg, waistCm: q.waistCm === null ? null : q.waistCm * 0.93,
        sbp: Math.max(110, q.sbp - 1.05 * kg), dbp: Math.max(70, q.dbp - 0.92 * kg) };
    }
    if (s.target?.tcMgdl) q.tcMgdl = s.target.tcMgdl;
  }
  return q;
}
