// Все три языка должны иметь одинаковые ключи и непустые строки.
import { describe, expect, it } from "vitest";
import { DICT } from "../lib/i18n";

describe("i18n", () => {
  it("ключи совпадают и не пустые", () => {
    const ru = Object.keys(DICT.ru).sort();
    for (const l of ["uz", "en"] as const) {
      expect(Object.keys(DICT[l]).sort()).toEqual(ru);
      for (const v of Object.values(DICT[l])) expect(v.trim().length).toBeGreaterThan(0);
    }
  });
  it("плейсхолдеры одинаковые во всех языках", () => {
    for (const k of Object.keys(DICT.ru) as (keyof typeof DICT.ru)[]) {
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      expect(ph(DICT.uz[k])).toBe(ph(DICT.ru[k]));
      expect(ph(DICT.en[k])).toBe(ph(DICT.ru[k]));
    }
  });
});
