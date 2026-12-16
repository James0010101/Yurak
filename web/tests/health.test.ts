// Шкала Life's Essential 8 — сверка с таблицей AHA (Circulation 2022; doi:10.1161/CIR.0000000000001078).
import { describe, expect, it } from "vitest";
import {
  activityPoints, bmiPoints, bpCategory, bpPoints, glucosePoints, le8, lifetimeGroup, lipidPoints,
  nicotinePoints, sleepPoints,
} from "../lib/health";
import { dysglyProb, diabetesProb, type Person } from "../lib/model";

const young: Person = {
  age: 25, male: false, sbp: 112, dbp: 72, bpMeds: false, heightCm: 165, weightKg: 58, waistCm: null,
  smoker: false, diabetes: false, tcMgdl: null, hdlMgdl: null, glucoseMgdl: null, famDiabetes: null,
  famHeart: false, priorCvd: false, nicotine: "never", secondhand: false, activityMin: 150, sleepH: 8,
  hba1c: null, lipidMeds: false,
};

describe("баллы по таблице AHA", () => {
  it("движение", () => {
    expect([0, 15, 45, 75, 105, 135, 150, 400].map(activityPoints)).toEqual([0, 20, 40, 60, 80, 90, 100, 100]);
    expect(activityPoints(null)).toBeNull();
  });
  it("никотин и пассивное курение", () => {
    expect(nicotinePoints("never", false)).toBe(100);
    expect(nicotinePoints("quit5", false)).toBe(75);
    expect(nicotinePoints("quit1", false)).toBe(50);
    expect(nicotinePoints("vape", false)).toBe(25);
    expect(nicotinePoints("current", false)).toBe(0);
    expect(nicotinePoints("never", true)).toBe(80);
    expect(nicotinePoints("current", true)).toBe(0); // 0 не уходит в минус
  });
  it("сон", () => {
    expect([3.5, 4.5, 5.5, 6.5, 8, 9.5, 10.5].map(sleepPoints)).toEqual([0, 20, 40, 70, 100, 90, 40]);
  });
  it("ИМТ, липиды, глюкоза, давление", () => {
    expect([22, 27, 32, 37, 42].map(bmiPoints)).toEqual([100, 70, 30, 15, 0]);
    expect(lipidPoints(180, 60, false)).toBe(100); // не-ЛПВП 120
    expect(lipidPoints(230, 50, false)).toBe(40); // 180
    expect(lipidPoints(230, 50, true)).toBe(20);
    expect(glucosePoints(false, 95, null)).toBe(100);
    expect(glucosePoints(false, null, 6.0)).toBe(60);
    expect(glucosePoints(true, null, 7.5)).toBe(30);
    expect(glucosePoints(true, 120, null)).toBeNull();
    expect(bpPoints(118, 78, false)).toBe(100);
    expect(bpPoints(125, 78, false)).toBe(75);
    expect(bpPoints(125, 82, false)).toBe(50);
    expect(bpPoints(150, 85, false)).toBe(25);
    expect(bpPoints(165, 85, false)).toBe(0);
    expect(bpPoints(125, 78, true)).toBe(55);
  });
});

describe("итог и категории", () => {
  it("здоровый молодой человек — высокая оценка", () => {
    const r = le8(young);
    expect(r.known).toBe(5);
    expect(r.score).toBe(100);
    expect(r.band).toBe("high");
  });
  it("без ответов о привычках оценку не считаем", () => {
    expect(le8({ ...young, activityMin: null, sleepH: null, nicotine: null }).score).toBeNull();
  });
  it("давление ESC 2024", () => {
    expect(bpCategory(118, 68)).toBe("normal");
    expect(bpCategory(118, 75)).toBe("elevated");
    expect(bpCategory(142, 80)).toBe("hypertension");
  });
  it("группы Lloyd-Jones", () => {
    expect(lifetimeGroup(young)).toBe("unknown"); // без холестерина «оптимально» не подтвердить
    expect(lifetimeGroup({ ...young, tcMgdl: 170 })).toBe("optimal");
    expect(lifetimeGroup({ ...young, tcMgdl: 170, smoker: true, diabetes: true })).toBe("major2");
    expect(lifetimeGroup({ ...young, sbp: 130 })).toBe("middle");
  });
});

describe("диабетные головы для молодых", () => {
  it("вероятности растут с весом и разумны по величине", () => {
    const heavy = { ...young, weightKg: 95 };
    expect(diabetesProb(heavy)).toBeGreaterThan(diabetesProb(young));
    expect(dysglyProb(heavy)).toBeGreaterThan(dysglyProb(young));
    // преддиабет-или-диабет всегда не реже, чем только диабет
    expect(dysglyProb(heavy)).toBeGreaterThan(diabetesProb(heavy));
    expect(diabetesProb(young)).toBeLessThan(0.05);
  });
});
