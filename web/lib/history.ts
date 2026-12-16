/**
 * lib/history.ts — история проверок. Только по кнопке «Сохранить» и только на этом устройстве
 * (localStorage браузера). На сервер ничего не уходит; «Удалить всё» стирает без следа.
 */
export type Saved = {
  date: string; // ISO
  age: number;
  sbp: number;
  dbp: number;
  bmi: number;
  cvd: number | null; // риск ССЗ за 10 лет (доля)
  le8: number | null; // здоровье сердца 0–100
  diab: number | null; // вероятность скрытого диабета
  heartAge: number | null;
};

const KEY = "yurak-history";
const MAX = 50;

export function loadHistory(): Saved[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? (v as Saved[]) : [];
  } catch {
    return [];
  }
}

export function saveResult(r: Saved): void {
  const all = [r, ...loadHistory()].slice(0, MAX);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function clearHistory(): void {
  localStorage.removeItem(KEY);
}
