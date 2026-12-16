"""
ml/train.py — обучение модели Yurak v2 и честное сравнение с эталонами.

Что делает:
1. Делит людей NHANES на train/val/test (70/15/15, фиксированный seed).
2. Обучает ансамбль из 5 нейросетей (ml/nn.py) с тремя головами (ССЗ, диабет, преддиабет).
   Чтобы сеть умела работать без анализов, при обучении случайно «скрывает»
   холестерин, HDL, талию и семейный анамнез (как будто человек их не знает).
3. Обучает логистическую регрессию на тех же признаках (базовая линия).
4. Для риска ССЗ считает эталон — формулу D'Agostino 2008 (лабораторную и офисную по ИМТ).
5. На тестовой выборке: ROC-AUC с 95% bootstrap-интервалом, Brier, калибровка.
   Отдельно — качество без анализов (холестерин/HDL скрыты у всех).
6. Перекалибровка под Узбекистан по данным ВОЗ (см. recalibrate()).
7. Сохраняет models/v2/model.json (всё для браузера) и models/v2/metrics.json.

Запуск:  python ml/train.py
"""
from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "ml"))

from nn import fit, sigmoid  # noqa: E402
from core.clinical import calculate_dagostino_risk, calculate_dagostino_risk_bmi  # noqa: E402

OUT_DIR = ROOT / "models" / "v2"
SEEDS = [11, 22, 33, 44, 55]
HEADS = ["cvd10", "undx_diab", "dysgly"]

# Непрерывные признаки, которые стандартизуются; у необязательных есть флаг «известно»
CONT = ["age", "sbp", "dbp", "bmi", "tc", "hdl", "waist"]
OPTIONAL = ["tc", "hdl", "waist", "fam_diab"]
FEATURES = ["age", "male", "sbp", "dbp", "bp_meds", "bmi", "smoker", "diab_dx",
            "tc", "tc_known", "hdl", "hdl_known", "waist", "waist_known", "fam_diab", "fam_diab_known"]
IDX = {f: i for i, f in enumerate(FEATURES)}
MASK_P = 0.35   # доля строк, у которых при обучении скрываем каждый необязательный признак


def encode(df: pd.DataFrame, stats: dict) -> np.ndarray:
    """Таблица → матрица признаков. Неизвестное значение = 0 после стандартизации + флаг 0."""
    X = np.zeros((len(df), len(FEATURES)))
    for f in FEATURES:
        if f.endswith("_known"):
            continue
        v = df[f].to_numpy(dtype=float)
        if f in CONT:
            v = (v - stats[f]["mean"]) / stats[f]["std"]
        if f in OPTIONAL:
            known = ~np.isnan(v)
            X[:, IDX[f + "_known"]] = known
            v = np.where(known, v, 0.0)
        X[:, IDX[f]] = v
    return X


def hide_optional(X: np.ndarray, rng, p=MASK_P) -> np.ndarray:
    """Аугментация: случайно «забываем» необязательные признаки."""
    X = X.copy()
    for f in OPTIONAL:
        hide = rng.random(len(X)) < p
        X[hide, IDX[f]] = 0.0
        X[hide, IDX[f + "_known"]] = 0.0
    # холестерин и HDL обычно сдают вместе: если скрыт один — чаще скрыт и другой
    both = rng.random(len(X)) < p * 0.5
    for f in ("tc", "hdl"):
        X[both, IDX[f]] = 0.0
        X[both, IDX[f + "_known"]] = 0.0
    return X


def hide_all_labs(X: np.ndarray) -> np.ndarray:
    X = X.copy()
    for f in ("tc", "hdl"):
        X[:, IDX[f]] = 0.0
        X[:, IDX[f + "_known"]] = 0.0
    return X


def bootstrap_auc(y, p, n=1000, seed=0):
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(n):
        i = rng.integers(0, len(y), len(y))
        if y[i].min() != y[i].max():
            out.append(roc_auc_score(y[i], p[i]))
    return [round(float(np.percentile(out, 2.5)), 4), round(float(np.percentile(out, 97.5)), 4)]


def paired_auc_diff(y, p1, p2, n=1000, seed=0):
    """95% интервал разницы AUC (p1 − p2) на одних и тех же bootstrap-выборках."""
    rng = np.random.default_rng(seed)
    d = []
    for _ in range(n):
        i = rng.integers(0, len(y), len(y))
        if y[i].min() != y[i].max():
            d.append(roc_auc_score(y[i], p1[i]) - roc_auc_score(y[i], p2[i]))
    return [round(float(np.percentile(d, 2.5)), 4), round(float(np.percentile(d, 97.5)), 4)]


def summarize(y, p, ref=None):
    r = {"n": int(len(y)), "events": int(y.sum()), "auc": round(float(roc_auc_score(y, p)), 4),
         "auc_ci95": bootstrap_auc(y, p), "brier": round(float(brier_score_loss(y, p)), 5),
         "mean_pred": round(float(p.mean()), 4), "observed": round(float(y.mean()), 4)}
    # калибровка по децилям
    q = np.quantile(p, np.linspace(0, 1, 11))
    bins = np.clip(np.searchsorted(q, p, side="right") - 1, 0, 9)
    r["calibration_deciles"] = [
        {"pred": round(float(p[bins == k].mean()), 4), "obs": round(float(y[bins == k].mean()), 4)}
        for k in range(10) if (bins == k).any()
    ]
    if ref is not None:
        r["auc_diff_vs_ref_ci95"] = paired_auc_diff(y, p, ref)
    return r


def ensemble_predict(nets, X):
    """Усреднение в пространстве логитов (лучше сохраняет калибровку, чем среднее вероятностей)."""
    out = {}
    for h in HEADS:
        z = np.mean([n.forward(X)[0][h] for n in nets], axis=0)
        out[h] = sigmoid(z)
    return out


# ---------------------------------------------------------------- перекалибровка
UZ_YEARS = [2019, 2022, 2023]      # без 2020–2021: COVID-19 исказил причины смерти
US_YEARS = list(range(2000, 2019))  # годы, в которые шло наблюдение за когортой NHANES
AGE_GROUPS = [(40, "Y40T44"), (45, "Y45T49"), (50, "Y50T54"), (55, "Y55T59"), (60, "Y60T64"),
              (65, "Y65T69"), (70, "Y70T74"), (75, "Y75T79"), (80, "Y80T84"), (85, "Y_GE85")]


def recalibrate(nets, df_cvd: pd.DataFrame, X_cvd: np.ndarray, stats: dict) -> dict:
    """
    Перекалибровка по методу ВОЗ/Globorisk (упрощённо):

      k(возраст, пол) = [h_UZ / h_US]  /  HR(факторы риска UZ против US)

    h_UZ, h_US — смертность от ССЗ (WHO GHE) в 10-летнем окне после данного возраста.
    HR — во сколько раз модель предсказывает больший риск, если сдвинуть факторы
    риска американцев к средним по Узбекистану (давление, ИМТ, холестерин, HDL,
    доля курящих по данным ВОЗ/NCD-RisC). Так мы не учитываем дважды то, что
    модель и так видит через факторы риска человека.

    Итог для человека: h = −ln(1 − p_модели)/10 · k;  риск_UZ = 1 − exp(−10·h).
    """
    rates = pd.read_csv(ROOT / "data" / "who_cvd_rates.csv")
    rf = pd.read_csv(ROOT / "data" / "who_risk_factors.csv")
    rf = rf[rf["year"] <= 2023]
    latest = rf.sort_values("year").groupby(["indicator", "country", "sex"]).tail(1)

    def rf_val(ind, country, sex):
        return float(latest[(latest.indicator == ind) & (latest.country == country) & (latest.sex == sex)]["value"].iloc[0])

    table = {"male": [], "female": []}
    details = []
    for sex, male in (("male", 1.0), ("female", 0.0)):
        r_uz = rates[(rates.country == "UZB") & (rates.sex == sex) & rates.year.isin(UZ_YEARS)]
        r_us = rates[(rates.country == "USA") & (rates.sex == sex) & rates.year.isin(US_YEARS)]
        uz = r_uz.groupby("age_group")["cvd_deaths_per_100k"].mean()
        us = r_us.groupby("age_group")["cvd_deaths_per_100k"].mean()

        d_sbp = rf_val("sbp_mean", "UZB", sex) - rf_val("sbp_mean", "USA", sex)
        d_bmi = rf_val("bmi_mean", "UZB", sex) - rf_val("bmi_mean", "USA", sex)
        d_tc = (rf_val("tc_mean_mmol", "UZB", sex) - rf_val("tc_mean_mmol", "USA", sex)) * 38.67
        d_hdl = (rf_val("hdl_mean_mmol", "UZB", sex) - rf_val("hdl_mean_mmol", "USA", sex)) * 38.67
        smk_uz = rf_val("smoking_pct", "UZB", sex) / 100
        smk_us = rf_val("smoking_pct", "USA", sex) / 100

        for k, (age, code) in enumerate(AGE_GROUPS[:8]):          # возраст 40–79
            nxt = AGE_GROUPS[k + 1][1]
            ratio = (uz[code] + uz[nxt]) / (us[code] + us[nxt])  # 10-летнее окно = две 5-летние группы
            sel = (df_cvd["male"].to_numpy() == male) & (df_cvd["age"].between(age, age + 4).to_numpy())
            Xg = X_cvd[sel]
            if len(Xg) < 30:
                continue

            def mean_hazard(X, smk_prev):
                X1, X0 = X.copy(), X.copy()
                X1[:, IDX["smoker"]], X0[:, IDX["smoker"]] = 1.0, 0.0
                p = smk_prev * ensemble_predict(nets, X1)["cvd10"] + (1 - smk_prev) * ensemble_predict(nets, X0)["cvd10"]
                return float(np.mean(-np.log(1 - np.clip(p, 0, 0.999)) / 10))

            Xs = Xg.copy()
            Xs[:, IDX["sbp"]] += d_sbp / stats["sbp"]["std"]
            Xs[:, IDX["bmi"]] += d_bmi / stats["bmi"]["std"]
            Xs[:, IDX["tc"]] += np.where(Xs[:, IDX["tc_known"]] > 0, d_tc / stats["tc"]["std"], 0)
            Xs[:, IDX["hdl"]] += np.where(Xs[:, IDX["hdl_known"]] > 0, d_hdl / stats["hdl"]["std"], 0)
            hr = mean_hazard(Xs, smk_uz) / mean_hazard(Xg, smk_us)
            kfac = ratio / hr
            table[sex].append({"age_from": age, "k": round(float(kfac), 3)})
            details.append({"sex": sex, "age_from": age, "mortality_ratio_uz_us": round(float(ratio), 3),
                            "risk_factor_hr": round(float(hr), 3), "k": round(float(kfac), 3)})
    return {
        "method": "k = (WHO GHE CVD mortality UZ/US) / HR(risk factors UZ vs US); risk_uz = 1-exp(k*ln(1-p))",
        "uz_years": UZ_YEARS, "us_years": [US_YEARS[0], US_YEARS[-1]],
        "risk_factor_deltas_note": "WHO GHO/NCD-RisC adult means, latest year <= 2023",
        "table": table, "details": details,
    }


def main() -> None:
    df = pd.read_csv(ROOT / "data" / "nhanes_model_table.csv")
    rng = np.random.default_rng(2026)
    split = rng.choice(["train", "val", "test"], size=len(df), p=[0.70, 0.15, 0.15])
    tr, va, te = (df[split == s].reset_index(drop=True) for s in ("train", "val", "test"))

    stats = {f: {"mean": float(tr[f].mean()), "std": float(tr[f].std())} for f in CONT}
    Xtr, Xva, Xte = encode(tr, stats), encode(va, stats), encode(te, stats)

    def targets(d):
        Y = {h: np.nan_to_num(d[h].to_numpy(float)) for h in HEADS}
        M = {h: (~d[h].isna()).to_numpy(float) for h in HEADS}
        return Y, M

    (Ytr, Mtr), (Yva, Mva), (Yte, Mte) = targets(tr), targets(va), targets(te)

    nets = []
    for s in SEEDS:
        net, ep = fit(Xtr, Ytr, Mtr, Xva, Yva, Mva, seed=s, augment=hide_optional,
                      head_w={"cvd10": 2.0, "undx_diab": 1.0, "dysgly": 0.5})
        print(f"  сеть seed={s}: {ep} эпох")
        nets.append(net)

    metrics = {"created": str(date.today()), "data": "NHANES 1999–2018 + NCHS Linked Mortality 2019",
               "split": {"train": len(tr), "val": len(va), "test": len(te)}}
    P = ensemble_predict(nets, Xte)
    P_nolab = ensemble_predict(nets, hide_all_labs(Xte))

    for h in HEADS:
        m_tr, m_te = Mtr[h] > 0, Mte[h] > 0
        y = Yte[h][m_te]
        lr_full = LogisticRegression(max_iter=2000, C=1.0).fit(hide_optional(Xtr[m_tr], np.random.default_rng(1)), Ytr[h][m_tr])
        p_lr = lr_full.predict_proba(Xte[m_te])[:, 1]
        p_lr_nolab = lr_full.predict_proba(hide_all_labs(Xte[m_te]))[:, 1]
        res = {
            "neural_net": summarize(y, P[h][m_te], ref=p_lr),
            "logistic_regression": summarize(y, p_lr),
            "neural_net_without_labs": summarize(y, P_nolab[h][m_te], ref=p_lr_nolab),
            "logistic_regression_without_labs": summarize(y, p_lr_nolab),
        }
        if h == "cvd10":
            t = te[m_te]
            has_lab = t["tc"].notna() & t["hdl"].notna()
            p_dag = np.array([calculate_dagostino_risk(r.age, int(r.male), r.sbp, r.bp_meds, r.tc, r.hdl,
                                                       r.smoker, r.diab_dx) for r in t.itertuples()])
            p_bmi = np.array([calculate_dagostino_risk_bmi(r.age, int(r.male), r.sbp, r.bp_meds, r.bmi,
                                                           r.smoker, r.diab_dx) for r in t.itertuples()])
            hl = has_lab.to_numpy()
            res["dagostino_2008_lab"] = summarize(y[hl], np.nan_to_num(p_dag[hl]))
            res["dagostino_2008_lab"]["note"] = "Total CVD events (not CVD death); ranking only, compare AUC"
            res["neural_net_same_rows_as_dagostino"] = summarize(y[hl], P[h][m_te][hl], ref=p_dag[hl])
            res["dagostino_2008_bmi"] = summarize(y, p_bmi)
            res["neural_net_vs_dagostino_bmi"] = {"auc_diff_ci95": paired_auc_diff(y, P_nolab[h][m_te], p_bmi)}
        metrics[h] = res
        print(f"\n== {h} (тест n={len(y)}, событий={int(y.sum())})")
        for k, v in res.items():
            if "auc" in v:
                print(f"  {k:38s} AUC {v['auc']:.4f} {v['auc_ci95']}  Brier {v['brier']:.5f}"
                      + (f"  ΔAUC vs ref {v['auc_diff_vs_ref_ci95']}" if "auc_diff_vs_ref_ci95" in v else ""))

    # перекалибровка — по всей когорте cvd10 (это не обучение, а пересчёт уровня риска)
    mc = ~df["cvd10"].isna()
    recal = recalibrate(nets, df[mc].reset_index(drop=True), encode(df[mc], stats), stats)
    metrics["recalibration_uzbekistan"] = recal
    print("\nПерекалибровка UZ (k по возрасту):")
    for d in recal["details"]:
        print("  ", d)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    model = {
        "version": "2.1.0", "created": str(date.today()),
        "features": FEATURES, "continuous": CONT, "optional": OPTIONAL, "stats": stats,
        "units": {"sbp": "mmHg", "dbp": "mmHg", "bmi": "kg/m2", "tc": "mg/dL", "hdl": "mg/dL", "waist": "cm", "age": "years"},
        "heads": {"cvd10": "10-year risk of death from cardiovascular disease (heart disease or stroke)",
                  "undx_diab": "Probability of undiagnosed diabetes now (HbA1c >= 6.5% or fasting glucose >= 7.0 mmol/L)",
                  "dysgly": "Probability of undiagnosed prediabetes or diabetes now (HbA1c >= 5.7% or fasting glucose >= 5.6 mmol/L)"},
        "age_range": {"cvd10": [40, 79], "undx_diab": [20, 79], "dysgly": [20, 79]},
        "activation": "swish", "ensemble": "mean of logits",
        "nets": [n.to_dict() for n in nets],
        "recalibration": {"table": recal["table"]},
    }
    (OUT_DIR / "model.json").write_text(json.dumps(model, separators=(",", ":")))
    (OUT_DIR / "metrics.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False))

    # Эталонные векторы: браузерная реализация должна давать те же числа
    golden = []
    for i in range(0, len(te), max(1, len(te) // 25))[:25]:
        x = Xte[i:i + 1]
        p = ensemble_predict(nets, x)
        golden.append({"x": x[0].round(10).tolist(), **{h: float(p[h][0]) for h in HEADS}})
    (OUT_DIR / "golden.json").write_text(json.dumps(golden))
    print("\nСохранено:", OUT_DIR)


if __name__ == "__main__":
    main()
