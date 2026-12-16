// Проверки: браузерная модель обязана совпадать с Python до 6 знаков, формулы — с core/clinical.py.
import { describe, expect, it } from "vitest";
import golden from "../lib/data/golden.json";
import { cvdRisk, diabetesProb, explain, healthyTwin, prob, recalFactor, type Person } from "../lib/model";
import { heartAge, findAlerts, cvdBand } from "../lib/clinical";
import { steps } from "../lib/advice";

const base: Person = {
  age: 52, male: true, sbp: 142, dbp: 88, bpMeds: false, heightCm: 176, weightKg: 84, waistCm: null,
  smoker: true, diabetes: false, tcMgdl: 225, hdlMgdl: 45, glucoseMgdl: null, famDiabetes: null,
  nicotine: "current", secondhand: false, activityMin: null, sleepH: null, hba1c: null, lipidMeds: false,
  famHeart: false, priorCvd: false,
};

describe("нейросеть = Python", () => {
  it("совпадает на эталонных векторах", () => {
    for (const g of golden as { x: number[]; cvd10: number; undx_diab: number; dysgly: number }[]) {
      expect(prob(g.x, "cvd10")).toBeCloseTo(g.cvd10, 6);
      expect(prob(g.x, "undx_diab")).toBeCloseTo(g.undx_diab, 6);
      expect(prob(g.x, "dysgly")).toBeCloseTo(g.dysgly, 6);
    }
  });
});

describe("клинические формулы = core/clinical.py", () => {
  it("лабораторная модель", () => {
    expect(heartAge(base).years).toBeCloseTo(75.7536, 3);
  });
  it("офисная модель по ИМТ", () => {
    const p = { ...base, tcMgdl: null, hdlMgdl: null, heightCm: 100, weightKg: 27.1 };
    expect(heartAge(p).years).toBeCloseTo(73.8867, 3);
    const w = { ...base, male: false, age: 45, sbp: 118, smoker: false, tcMgdl: null, hdlMgdl: null, heightCm: 100, weightKg: 22 };
    expect(heartAge(w).years).toBeCloseTo(42.2188, 3);
  });
});

describe("здравый смысл модели", () => {
  it("риск растёт с давлением, курением и возрастом", () => {
    expect(cvdRisk({ ...base, sbp: 170 })).toBeGreaterThan(cvdRisk({ ...base, sbp: 120 }));
    expect(cvdRisk(base)).toBeGreaterThan(cvdRisk({ ...base, smoker: false }));
    expect(cvdRisk({ ...base, age: 65 })).toBeGreaterThan(cvdRisk({ ...base, age: 45 }));
  });
  it("диабет-скрининг растёт с весом", () => {
    expect(diabetesProb({ ...base, weightKg: 110 })).toBeGreaterThan(diabetesProb({ ...base, weightKg: 65 }));
  });
  it("перекалибровка под Узбекистан повышает риск (k > 1)", () => {
    expect(recalFactor(55, true)).toBeGreaterThan(1);
  });
  it("вклады факторов в сумме = разница с здоровым ровесником", () => {
    const sum = explain(base, "cvd10").reduce((s, r) => s + r.pp, 0);
    const diff = (cvdRisk(base) - cvdRisk(healthyTwin(base))) * 100;
    expect(sum).toBeCloseTo(diff, 1);
  });
  it("работает без анализов", () => {
    const r = cvdRisk({ ...base, tcMgdl: null, hdlMgdl: null });
    expect(r).toBeGreaterThan(0);
    expect(r).toBeLessThan(1);
  });
  it("шаги дают снижение риска", () => {
    const s = steps(base);
    expect(s.map((x) => x.id)).toContain("smoking");
    expect(s.every((x) => x.cvdDelta > 0)).toBe(true);
  });
  it("красные флаги и категории", () => {
    expect(findAlerts({ ...base, sbp: 185 })[0].key).toBe("alert_bp_severe");
    expect(cvdBand(0.004)).toBe("low");
    expect(cvdBand(0.12)).toBe("very_high");
  });
});
