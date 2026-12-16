"""
ml/cv_eval.py — 5-кратная перекрёстная проверка (cross-validation).

Зачем: в тестовой выборке всего ~45 смертей от ССЗ, интервалы AUC широкие.
Здесь каждый человек ровно один раз попадает в «тест», и сравнение
нейросеть / логистическая регрессия / только возраст / D'Agostino
считается по всем ~345 событиям.

Запуск:  python ml/cv_eval.py   →  models/v2/cv_metrics.json
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "ml"))
from nn import fit  # noqa: E402
from train import (CONT, HEADS, encode, ensemble_predict, hide_all_labs, hide_optional,  # noqa: E402
                   bootstrap_auc, paired_auc_diff)
from core.clinical import calculate_dagostino_risk_bmi  # noqa: E402


def main():
    df = pd.read_csv(ROOT / "data" / "nhanes_model_table.csv")
    rng = np.random.default_rng(7)
    fold = rng.integers(0, 5, len(df))
    oof = {k: np.full(len(df), np.nan) for k in
           [f"{a}_{h}" for h in HEADS for a in ("nn", "lr")] + ["nn_nolab_cvd10", "lr_nolab_cvd10"]}
    for k in range(5):
        tr_all, te = df[fold != k], df[fold == k]
        va_mask = np.random.default_rng(k).random(len(tr_all)) < 0.15
        tr, va = tr_all[~va_mask], tr_all[va_mask]
        stats = {f: {"mean": float(tr[f].mean()), "std": float(tr[f].std())} for f in CONT}
        Xtr, Xva, Xte = encode(tr, stats), encode(va, stats), encode(te, stats)
        T = lambda d: ({h: np.nan_to_num(d[h].to_numpy(float)) for h in HEADS},
                       {h: (~d[h].isna()).to_numpy(float) for h in HEADS})
        (Ytr, Mtr), (Yva, Mva) = T(tr), T(va)
        nets = [fit(Xtr, Ytr, Mtr, Xva, Yva, Mva, seed=s, augment=hide_optional,
                    head_w={"cvd10": 2.0, "undx_diab": 1.0, "dysgly": 0.5})[0] for s in (1, 2, 3)]
        P, Pn = ensemble_predict(nets, Xte), ensemble_predict(nets, hide_all_labs(Xte))
        idx = np.where(fold == k)[0]
        for h in HEADS:
            m = Mtr[h] > 0
            lr = LogisticRegression(max_iter=2000).fit(hide_optional(Xtr[m], np.random.default_rng(1)), Ytr[h][m])
            oof[f"nn_{h}"][idx] = P[h]
            oof[f"lr_{h}"][idx] = lr.predict_proba(Xte)[:, 1]
            if h == "cvd10":
                oof["nn_nolab_cvd10"][idx] = Pn[h]
                oof["lr_nolab_cvd10"][idx] = lr.predict_proba(hide_all_labs(Xte))[:, 1]
        print(f"fold {k} готов")

    out = {}
    for h in HEADS:
        m = ~df[h].isna().to_numpy()
        y = df[h].to_numpy()[m]
        res = {"n": int(m.sum()), "events": int(y.sum())}
        cands = {"neural_net": oof[f"nn_{h}"][m], "logistic_regression": oof[f"lr_{h}"][m],
                 "age_only": df["age"].to_numpy()[m]}
        if h == "cvd10":
            cands["neural_net_without_labs"] = oof["nn_nolab_cvd10"][m]
            cands["logistic_regression_without_labs"] = oof["lr_nolab_cvd10"][m]
            d = df[m]
            cands["dagostino_2008_bmi"] = np.array([calculate_dagostino_risk_bmi(
                r.age, int(r.male), r.sbp, r.bp_meds, r.bmi, r.smoker, r.diab_dx) for r in d.itertuples()])
        for name, p in cands.items():
            res[name] = {"auc": round(float(roc_auc_score(y, p)), 4), "auc_ci95": bootstrap_auc(y, p, n=500)}
        res["nn_minus_lr_auc_ci95"] = paired_auc_diff(y, cands["neural_net"], cands["logistic_regression"], n=500)
        if h == "cvd10":
            res["nn_nolab_minus_dagostino_bmi_ci95"] = paired_auc_diff(
                y, cands["neural_net_without_labs"], cands["dagostino_2008_bmi"], n=500)
        if h != "cvd10":
            young = (df["age"].to_numpy()[m] < 40)
            res["age_20_39"] = {"n": int(young.sum()), "events": int(y[young].sum()),
                                "neural_net_auc": round(float(roc_auc_score(y[young], cands["neural_net"][young])), 4),
                                "logistic_regression_auc": round(float(roc_auc_score(y[young], cands["logistic_regression"][young])), 4)}
        out[h] = res
        print(h, json.dumps(res, indent=1, ensure_ascii=False))
    (ROOT / "models" / "v2" / "cv_metrics.json").write_text(json.dumps(out, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
