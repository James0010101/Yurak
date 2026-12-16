/**
 * lib/model.ts — нейросеть Yurak v2 прямо в браузере.
 *
 * Архитектура (обучена в ml/train.py на чистом NumPy):
 *   16 признаков → 32 (Swish) → 16 (Swish) → 3 головы (сигмоида), ансамбль из 5 сетей.
 *   Головы: cvd10 — риск смерти от ССЗ за 10 лет (40–79 лет); undx_diab — недиагностированный диабет;
 *   dysgly — недиагностированный преддиабет или диабет (обе — с 20 лет).
 * Данные человека никуда не отправляются: веса лежат в model.json, расчёт — локально.
 */
import modelData from "./data/model.json";
import type { Nicotine } from "./health";

export type Person = {
  age: number;
  male: boolean;
  sbp: number; // мм рт. ст.
  dbp: number;
  bpMeds: boolean;
  heightCm: number;
  weightKg: number;
  waistCm: number | null; // необязательно
  smoker: boolean;
  diabetes: boolean; // диагноз, поставленный врачом
  tcMgdl: number | null; // общий холестерин, мг/дл; null = не знаю
  hdlMgdl: number | null;
  glucoseMgdl: number | null; // глюкоза натощак — только для предупреждений
  famDiabetes: boolean | null; // диабет у родителей/братьев/сестёр; null = не знаю
  famHeart: boolean; // ранние болезни сердца у родственников (заметка для врача)
  priorCvd: boolean; // был инфаркт / инсульт
  // Образ жизни — нужен для шкалы Life's Essential 8 (lib/health.ts), нейросеть их не видит
  nicotine: Nicotine | null; // smoker = nicotine === "current"
  secondhand: boolean; // дома курят в помещении
  activityMin: number | null; // минут умеренной нагрузки в неделю
  sleepH: number | null; // часов сна за ночь
  hba1c: number | null; // %, необязательно
  lipidMeds: boolean; // таблетки от холестерина
};

type Net = { W: number[][][]; b: number[][]; Wh: Record<string, number[]>; bh: Record<string, number> };
type Model = {
  features: string[];
  continuous: string[];
  optional: string[];
  stats: Record<string, { mean: number; std: number }>;
  nets: Net[];
  age_range: Record<string, [number, number]>;
  recalibration: { table: Record<"male" | "female", { age_from: number; k: number }[]> };
};
const M = modelData as unknown as Model;

export const HEADS = ["cvd10", "undx_diab", "dysgly"] as const;
export type Head = (typeof HEADS)[number];
export const AGE_RANGE = M.age_range as Record<Head, [number, number]>;
export const FEATURES = M.features;

export const bmiOf = (p: Pick<Person, "heightCm" | "weightKg">) => p.weightKg / (p.heightCm / 100) ** 2;

/** Человек → «сырые» значения признаков (до стандартизации). null = неизвестно. */
export function rawFeatures(p: Person): Record<string, number | null> {
  return {
    age: p.age,
    male: p.male ? 1 : 0,
    sbp: p.sbp,
    dbp: p.dbp,
    bp_meds: p.bpMeds ? 1 : 0,
    bmi: bmiOf(p),
    smoker: p.smoker ? 1 : 0,
    diab_dx: p.diabetes ? 1 : 0,
    tc: p.tcMgdl,
    hdl: p.hdlMgdl,
    waist: p.waistCm,
    fam_diab: p.famDiabetes === null ? null : p.famDiabetes ? 1 : 0,
  };
}

/** Кодирование ровно как в ml/train.py: z-оценка, неизвестное = 0 и флаг «известно» = 0. */
export function encode(raw: Record<string, number | null>): number[] {
  return M.features.map((f) => {
    if (f.endsWith("_known")) {
      const base = f.slice(0, -6);
      return raw[base] === null || raw[base] === undefined ? 0 : 1;
    }
    const v = raw[f];
    if (v === null || v === undefined) return 0;
    if (M.continuous.includes(f)) return (v - M.stats[f].mean) / M.stats[f].std;
    return v;
  });
}

const sig = (z: number) => 1 / (1 + Math.exp(-Math.max(-50, Math.min(50, z))));
const swish = (z: number) => z * sig(z);
const swishGrad = (z: number) => {
  const s = sig(z);
  return s + z * s * (1 - s);
};

/** Логит одной сети и (по запросу) градиент логита по входу — для объяснения вклада факторов. */
function netLogit(net: Net, x: number[], head: Head, withGrad: boolean): { z: number; g?: number[] } {
  let a = x;
  const zs: number[][] = [];
  for (let l = 0; l < net.W.length; l++) {
    const W = net.W[l];
    const out = net.b[l].slice();
    for (let i = 0; i < a.length; i++) {
      const ai = a[i];
      if (ai === 0) continue;
      const row = W[i];
      for (let j = 0; j < out.length; j++) out[j] += ai * row[j];
    }
    zs.push(out);
    a = out.map(swish);
  }
  const wh = net.Wh[head];
  let z = net.bh[head];
  for (let j = 0; j < a.length; j++) z += a[j] * wh[j];
  if (!withGrad) return { z };
  // обратный проход: dz/dx
  let d = wh.slice();
  for (let l = net.W.length - 1; l >= 0; l--) {
    const dz = d.map((v, j) => v * swishGrad(zs[l][j]));
    const W = net.W[l];
    d = W.map((row) => row.reduce((s, w, j) => s + w * dz[j], 0));
  }
  return { z, g: d };
}

/** Ансамбль: среднее логитов пяти сетей (так же, как в обучении). */
export function logit(x: number[], head: Head): number {
  return M.nets.reduce((s, n) => s + netLogit(n, x, head, false).z, 0) / M.nets.length;
}
export function prob(x: number[], head: Head): number {
  return sig(logit(x, head));
}

function logitGrad(x: number[], head: Head): number[] {
  const acc = new Array(x.length).fill(0);
  for (const n of M.nets) {
    const { g } = netLogit(n, x, head, true);
    g!.forEach((v, i) => (acc[i] += v / M.nets.length));
  }
  return acc;
}

/**
 * Перекалибровка под Узбекистан (ml/train.py → recalibrate):
 *   риск_UZ = 1 − (1 − p)^k,  k — по полу и 5-летней возрастной группе (данные ВОЗ).
 * Между группами k интерполируется линейно, чтобы не было скачков в день рождения.
 */
export function recalFactor(age: number, male: boolean): number {
  const t = M.recalibration.table[male ? "male" : "female"];
  const mids = t.map((r) => r.age_from + 2.5);
  if (age <= mids[0]) return t[0].k;
  if (age >= mids[mids.length - 1]) return t[t.length - 1].k;
  for (let i = 0; i < mids.length - 1; i++) {
    if (age <= mids[i + 1]) {
      const w = (age - mids[i]) / (mids[i + 1] - mids[i]);
      return t[i].k * (1 - w) + t[i + 1].k * w;
    }
  }
  return t[t.length - 1].k;
}
export const recalibrate = (p: number, age: number, male: boolean) => 1 - Math.pow(1 - p, recalFactor(age, male));

/** Риск смерти от ССЗ за 10 лет для Узбекистана. */
export function cvdRisk(p: Person): number {
  return recalibrate(prob(encode(rawFeatures(p)), "cvd10"), p.age, p.male);
}
/** Вероятность недиагностированного диабета (не перекалибровывается — данных по UZ нет). */
export function diabetesProb(p: Person): number {
  return prob(encode(rawFeatures(p)), "undx_diab");
}

/** Вероятность преддиабета или диабета, о котором человек не знает (HbA1c ≥ 5.7 % или глюкоза натощак ≥ 5.6). */
export function dysglyProb(p: Person): number {
  return prob(encode(rawFeatures(p)), "dysgly");
}

/** «Здоровый ровесник»: тот же возраст и пол, оптимальные показатели. База для сравнения и объяснений. */
export function healthyTwin(p: Person): Person {
  const h = 172 * (p.male ? 1 : 0.94);
  return {
    ...p,
    sbp: 115,
    dbp: 75,
    bpMeds: false,
    heightCm: h,
    weightKg: 22.5 * (h / 100) ** 2,
    waistCm: p.waistCm === null ? null : p.male ? 85 : 75,
    smoker: false,
    diabetes: false,
    tcMgdl: p.tcMgdl === null ? null : 170,
    hdlMgdl: p.hdlMgdl === null ? null : p.male ? 50 : 60,
    famDiabetes: p.famDiabetes === null ? null : false,
  };
}

export type FactorGroup = "pressure" | "weight" | "smoking" | "diabetes" | "cholesterol" | "family";
const GROUP: Record<string, FactorGroup | null> = {
  age: null, male: null, sbp: "pressure", dbp: "pressure", bp_meds: "pressure", bmi: "weight",
  waist: "weight", waist_known: "weight", smoker: "smoking", diab_dx: "diabetes", tc: "cholesterol",
  tc_known: "cholesterol", hdl: "cholesterol", hdl_known: "cholesterol", fam_diab: "family", fam_diab_known: "family",
};

/**
 * Integrated Gradients: сколько каждый фактор добавил к риску по сравнению со «здоровым ровесником».
 * Считается в логитах сети, затем разница рисков (после перекалибровки) делится пропорционально.
 * Сумма вкладов = риск человека − риск здорового ровесника (свойство полноты метода).
 */
export function explain(p: Person, head: Head, steps = 32): { group: FactorGroup; pp: number }[] {
  const x = encode(rawFeatures(p));
  const base = encode(rawFeatures(healthyTwin(p)));
  const avg = new Array(x.length).fill(0);
  for (let s = 1; s <= steps; s++) {
    const a = s / steps;
    const g = logitGrad(x.map((v, i) => base[i] + a * (v - base[i])), head);
    g.forEach((v, i) => (avg[i] += v / steps));
  }
  const contrib = x.map((v, i) => (v - base[i]) * avg[i]);
  const totalLogit = contrib.reduce((s, v) => s + v, 0);
  const risk = (pp: Person) => (head === "cvd10" ? cvdRisk(pp) : prob(encode(rawFeatures(pp)), head));
  const totalRisk = (risk(p) - risk(healthyTwin(p))) * 100;
  const byGroup = new Map<FactorGroup, number>();
  contrib.forEach((c, i) => {
    const g = GROUP[M.features[i]];
    if (!g) return;
    byGroup.set(g, (byGroup.get(g) ?? 0) + c);
  });
  return [...byGroup.entries()]
    .map(([group, c]) => ({ group, pp: Math.abs(totalLogit) < 1e-9 ? 0 : (c / totalLogit) * totalRisk }))
    .filter((r) => Math.abs(r.pp) >= 0.05)
    .sort((a, b) => b.pp - a.pp);
}
