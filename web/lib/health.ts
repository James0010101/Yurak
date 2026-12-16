/**
 * lib/health.ts — оценки, которые не требуют нейросети и работают с 18–20 лет.
 *
 * 1. Life's Essential 8 (AHA, Lloyd-Jones et al., Circulation 2022; doi:10.1161/CIR.0000000000001078):
 *    «здоровье сердца» 0–100. Каждый показатель — 0–100 баллов по официальной таблице,
 *    итог — простое среднее. Питание (8-й показатель) требует анкеты MEPA из 16 вопросов,
 *    часть которых не подходит для Узбекистана, поэтому считаем по 7 показателям и пишем это.
 * 2. Категория давления по ESC 2024.
 * 3. Группа пожизненного риска (Lloyd-Jones et al., Circulation 2006; doi:10.1161/CIRCULATIONAHA.105.548206):
 *    показываем только числа из реферата статьи — без выдуманных промежуточных значений.
 */
import { bmiOf, type Person } from "./model";

export type Nicotine = "never" | "quit5" | "quit1" | "quit0" | "vape" | "current";
export type MetricId = "activity" | "nicotine" | "sleep" | "bmi" | "lipids" | "glucose" | "bp";
export type Metric = { id: MetricId; points: number | null };

/** Физическая активность: минуты умеренной или интенсивной нагрузки в неделю. */
export function activityPoints(min: number | null): number | null {
  if (min === null) return null;
  if (min >= 150) return 100;
  if (min >= 120) return 90;
  if (min >= 90) return 80;
  if (min >= 60) return 60;
  if (min >= 30) return 40;
  if (min >= 1) return 20;
  return 0;
}

/** Никотин. Минус 20 баллов, если дома курят в помещении (кроме случая, когда уже 0). */
export function nicotinePoints(n: Nicotine | null, secondhand: boolean): number | null {
  if (n === null) return null;
  const base = { never: 100, quit5: 75, quit1: 50, quit0: 25, vape: 25, current: 0 }[n];
  return secondhand && base > 0 ? Math.max(0, base - 20) : base;
}

/** Сон: среднее число часов за ночь. */
export function sleepPoints(h: number | null): number | null {
  if (h === null) return null;
  if (h >= 7 && h < 9) return 100;
  if (h >= 9 && h < 10) return 90;
  if (h >= 6 && h < 7) return 70;
  if ((h >= 5 && h < 6) || h >= 10) return 40;
  if (h >= 4 && h < 5) return 20;
  return 0;
}

export function bmiPoints(bmi: number): number {
  if (bmi < 25) return 100;
  if (bmi < 30) return 70;
  if (bmi < 35) return 30;
  if (bmi < 40) return 15;
  return 0;
}

/** Липиды: «не-ЛПВП» холестерин = общий − ЛПВП (мг/дл). Минус 20, если это значение на лечении. */
export function lipidPoints(tc: number | null, hdl: number | null, treated: boolean): number | null {
  if (tc === null || hdl === null) return null;
  const non = tc - hdl;
  const base = non < 130 ? 100 : non < 160 ? 60 : non < 190 ? 40 : non < 220 ? 20 : 0;
  return treated ? Math.max(0, base - 20) : base;
}

/** Глюкоза: натощак (мг/дл) или HbA1c (%). При диабете нужен HbA1c. */
export function glucosePoints(diabetes: boolean, fbg: number | null, a1c: number | null): number | null {
  if (diabetes) {
    if (a1c === null) return null;
    return a1c < 7 ? 40 : a1c < 8 ? 30 : a1c < 9 ? 20 : a1c < 10 ? 10 : 0;
  }
  if (fbg === null && a1c === null) return null;
  // если известны оба — берём худший (так осторожнее)
  const high = (fbg !== null && fbg >= 126) || (a1c !== null && a1c >= 6.5);
  const pre = (fbg !== null && fbg >= 100) || (a1c !== null && a1c >= 5.7);
  // Глюкоза на уровне диабета без диагноза: в таблице AHA такой строки нет. Наше соглашение (описано
  // на странице «Как это работает»): 40 баллов, как «диабет с HbA1c < 7», и одновременно красный флаг.
  if (high) return 40;
  return pre ? 60 : 100;
}

/** Давление. Минус 20, если человек принимает таблетки от давления. */
export function bpPoints(sbp: number, dbp: number, treated: boolean): number {
  const base = sbp >= 160 || dbp >= 100 ? 0 : sbp >= 140 || dbp >= 90 ? 25 : sbp >= 130 || dbp >= 80 ? 50 : sbp >= 120 ? 75 : 100;
  return treated ? Math.max(0, base - 20) : base;
}

export type LE8 = { score: number | null; metrics: Metric[]; known: number; band: "high" | "moderate" | "low" | null };

/** Итог: среднее известных показателей. Считаем, только если известно ≥ 5 из 7 (иначе число мало что значит). */
export function le8(p: Person): LE8 {
  const metrics: Metric[] = [
    { id: "activity", points: activityPoints(p.activityMin) },
    { id: "nicotine", points: nicotinePoints(p.nicotine, p.secondhand) },
    { id: "sleep", points: sleepPoints(p.sleepH) },
    { id: "bmi", points: bmiPoints(bmiOf(p)) },
    { id: "lipids", points: lipidPoints(p.tcMgdl, p.hdlMgdl, p.lipidMeds) },
    { id: "glucose", points: glucosePoints(p.diabetes, p.glucoseMgdl, p.hba1c) },
    { id: "bp", points: bpPoints(p.sbp, p.dbp, p.bpMeds) },
  ];
  const known = metrics.filter((m) => m.points !== null);
  if (known.length < 5) return { score: null, metrics, known: known.length, band: null };
  const score = known.reduce((s, m) => s + (m.points as number), 0) / known.length;
  // Категории AHA: высокий ≥ 80, средний 50–79, низкий < 50
  const band = score >= 80 ? "high" : score >= 50 ? "moderate" : "low";
  return { score, metrics, known: known.length, band };
}

/** Категории давления ESC 2024: не повышенное < 120/70, повышенное 120–139/70–89, гипертензия ≥ 140/90. */
export type BpCat = "normal" | "elevated" | "hypertension";
export function bpCategory(sbp: number, dbp: number): BpCat {
  if (sbp >= 140 || dbp >= 90) return "hypertension";
  if (sbp >= 120 || dbp >= 70) return "elevated";
  return "normal";
}

/**
 * Группа по Lloyd-Jones 2006 (определения факторов — из той же статьи):
 *  оптимально: холестерин < 180 мг/дл, давление < 120/80, не курит, нет диабета;
 *  «серьёзный» фактор: холестерин ≥ 240, давление ≥ 160/100 или лечение, курение, диабет.
 * Если холестерин не известен — группу «оптимально» подтвердить нельзя.
 */
export type LifetimeGroup = "optimal" | "middle" | "major2" | "unknown";
export function lifetimeGroup(p: Person): LifetimeGroup {
  const major =
    (p.tcMgdl !== null && p.tcMgdl >= 240 ? 1 : 0) +
    (p.sbp >= 160 || p.dbp >= 100 || p.bpMeds ? 1 : 0) +
    (p.smoker ? 1 : 0) +
    (p.diabetes ? 1 : 0);
  if (major >= 2) return "major2";
  const bpOpt = p.sbp < 120 && p.dbp < 80 && !p.bpMeds;
  if (major === 0 && bpOpt) return p.tcMgdl === null ? "unknown" : p.tcMgdl < 180 ? "optimal" : "middle";
  return "middle";
}
/** Пожизненный риск ССЗ к 95 годам для человека 50 лет (реферат статьи), % */
export const LIFETIME = {
  male: { optimal: 5.2, all: 51.7, major2: 68.9 },
  female: { optimal: 8.2, all: 39.2, major2: 50.2 },
} as const;

/** Когда проверяться (USPSTF / AHA / ADA) — возвращает ключи советов для возраста. */
export function screeningKeys(p: Person): string[] {
  const out = ["scr_bp"];
  if (p.age >= 20) out.push("scr_lipids");
  if (p.age >= 35 || bmiOf(p) >= 25) out.push("scr_glucose");
  return out;
}
