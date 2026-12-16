// Копирует обученную модель из ../models/v2 в web/lib/data (её читает браузер)
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync(new URL("../lib/data/", import.meta.url), { recursive: true });
for (const f of ["model.json", "golden.json", "cv_metrics.json"]) {
  copyFileSync(new URL(`../../models/v2/${f}`, import.meta.url), new URL(`../lib/data/${f}`, import.meta.url));
}
console.log("model synced");
