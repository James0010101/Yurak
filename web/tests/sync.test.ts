// Модель в браузере должна быть ровно той, что обучена (models/v2).
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
it("web/lib/data/model.json = models/v2/model.json", () => {
  const a = readFileSync(new URL("../lib/data/model.json", import.meta.url), "utf8");
  const b = readFileSync(new URL("../../models/v2/model.json", import.meta.url), "utf8");
  expect(a).toBe(b);
});
