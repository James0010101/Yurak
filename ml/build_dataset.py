"""
ml/build_dataset.py — собирает из сырых файлов NHANES одну таблицу для обучения.

Две задачи (две «головы» нейросети):

1. cvd10 — смерть от болезней сердца или инсульта в течение 10 лет после обследования.
   Берём циклы 1999–2008: у них ≥ 10 лет наблюдения (до 31.12.2019).
   Люди с уже перенесёнными ИБС/инфарктом/инсультом/сердечной недостаточностью
   исключаются — модель для первичной профилактики. Смерть от других причин = 0
   (как в шкале SCORE: исход — именно сердечно-сосудистая смерть).

2. undx_diab — недиагностированный диабет «прямо сейчас»: HbA1c ≥ 6.5 %
   или глюкоза натощак ≥ 7.0 ммоль/л (126 мг/дл) у человека, которому
   врач НЕ говорил, что у него диабет. Все циклы 1999–2018.

Признаки — только то, что человек может знать или измерить дома:
возраст, пол, давление (верхнее/нижнее), таблетки от давления, рост/вес → ИМТ,
талия (необязательно), курение, диагностированный диабет, холестерин и HDL
(необязательно), диабет у родственников.

Запуск:  python ml/build_dataset.py   →  data/nhanes_model_table.csv
"""
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "nhanes"
OUT = ROOT / "data" / "nhanes_model_table.csv"

CYCLES = {1999: "", 2001: "_B", 2003: "_C", 2005: "_D", 2007: "_E",
          2009: "_F", 2011: "_G", 2013: "_H", 2015: "_I", 2017: "_J"}
CVD_CYCLES = (1999, 2001, 2003, 2005, 2007)   # ≥ 10 лет наблюдения до конца 2019


def read(year: int, name: str) -> pd.DataFrame:
    df = pd.read_sas(RAW / str(year) / f"{name}.xpt", format="xport")
    df["SEQN"] = df["SEQN"].astype(int)
    return df


def yes(series: pd.Series) -> pd.Series:
    """Коды анкет NHANES: 1 = да, 2 = нет, 7/9 = отказ/не знаю → NaN."""
    return series.map({1.0: 1.0, 2.0: 0.0})


def read_mortality(year: int) -> pd.DataFrame:
    """Фиксированная ширина колонок по официальной SAS-программе NCHS."""
    path = RAW / "mort" / f"NHANES_{year}_{year+1}_MORT_2019_PUBLIC.dat"
    df = pd.read_fwf(
        path,
        colspecs=[(0, 6), (14, 15), (15, 16), (16, 19), (42, 45), (45, 48)],
        names=["SEQN", "ELIGSTAT", "MORTSTAT", "UCOD_LEADING", "PERMTH_INT", "PERMTH_EXM"],
        dtype=str,
    )
    for c in df.columns:
        df[c] = pd.to_numeric(df[c].str.strip(), errors="coerce")
    df["SEQN"] = df["SEQN"].astype(int)
    return df


def build_cycle(year: int) -> pd.DataFrame:
    s = CYCLES[year]
    demo = read(year, f"DEMO{s}")[["SEQN", "RIAGENDR", "RIDAGEYR"]]
    df = demo.copy()
    df["cycle"] = year
    df["age"] = df["RIDAGEYR"]
    df["male"] = (df["RIAGENDR"] == 1).astype(float)

    # Давление: среднее всех доступных измерений (0 у диастолического = не измерено)
    bpx = read(year, f"BPX{s}")
    sy = bpx[[c for c in bpx.columns if c.startswith("BPXSY")]]
    di = bpx[[c for c in bpx.columns if c.startswith("BPXDI")]].replace(0, np.nan)
    bp = pd.DataFrame({"SEQN": bpx["SEQN"], "sbp": sy.mean(axis=1), "dbp": di.mean(axis=1)})
    df = df.merge(bp, on="SEQN", how="left")

    bmx = read(year, f"BMX{s}")[["SEQN", "BMXBMI", "BMXWAIST", "BMXHT", "BMXWT"]]
    bmx = bmx.rename(columns={"BMXBMI": "bmi", "BMXWAIST": "waist", "BMXHT": "height", "BMXWT": "weight"})
    df = df.merge(bmx, on="SEQN", how="left")

    # Курение: SMQ040 1 = каждый день, 2 = иногда, 3 = не курит; SMQ020 = выкурил ≥ 100 сигарет
    smq = read(year, f"SMQ{s}")
    smoker = np.where(smq["SMQ020"] == 2, 0.0,
                      np.where(smq["SMQ040"].isin([1, 2]), 1.0,
                               np.where(smq["SMQ040"] == 3, 0.0, np.nan)))
    df = df.merge(pd.DataFrame({"SEQN": smq["SEQN"], "smoker": smoker}), on="SEQN", how="left")

    # Таблетки от давления: BPQ050A — «сейчас принимаете назначенные препараты»
    bpq = read(year, f"BPQ{s}")
    bp_meds = yes(bpq["BPQ050A"]).fillna(0.0)          # вопрос задают только тем, кому назначали
    bp_meds[bpq["BPQ050A"].isin([7, 9])] = np.nan
    df = df.merge(pd.DataFrame({"SEQN": bpq["SEQN"], "bp_meds": bp_meds}), on="SEQN", how="left")

    # Диабет, диагностированный врачом (DIQ010: 1 да, 2 нет, 3 «пограничный» → считаем «нет»)
    diq = read(year, f"DIQ{s}")
    diab_dx = diq["DIQ010"].map({1.0: 1.0, 2.0: 0.0, 3.0: 0.0})
    df = df.merge(pd.DataFrame({"SEQN": diq["SEQN"], "diab_dx": diab_dx}), on="SEQN", how="left")

    # Перенесённые ССЗ (исключаем из задачи cvd10) и семейный анамнез
    mcq = read(year, f"MCQ{s}")
    prior = pd.concat([yes(mcq[c]) for c in ("MCQ160B", "MCQ160C", "MCQ160E", "MCQ160F") if c in mcq],
                      axis=1).max(axis=1)
    fam_diab = yes(mcq["MCQ250A"] if "MCQ250A" in mcq else mcq["MCQ300C"])
    fam_chd = yes(mcq["MCQ250F"] if "MCQ250F" in mcq else mcq["MCQ300A"])
    df = df.merge(pd.DataFrame({"SEQN": mcq["SEQN"], "prior_cvd": prior,
                                "fam_diab": fam_diab, "fam_chd": fam_chd}), on="SEQN", how="left")

    # Анализы (мг/дл, % HbA1c)
    if year == 1999:
        tc = read(year, "LAB13").rename(columns={"LBXTC": "tc", "LBDHDL": "hdl"})[["SEQN", "tc", "hdl"]]
        ghb = read(year, "LAB10").rename(columns={"LBXGH": "hba1c"})[["SEQN", "hba1c"]]
        glu = read(year, "LAB10AM").rename(columns={"LBXGLU": "glu"})[["SEQN", "glu"]]
    elif year == 2001:
        tc = read(year, "L13_B").rename(columns={"LBXTC": "tc", "LBDHDL": "hdl"})[["SEQN", "tc", "hdl"]]
        ghb = read(year, "L10_B").rename(columns={"LBXGH": "hba1c"})[["SEQN", "hba1c"]]
        glu = read(year, "L10AM_B").rename(columns={"LBXGLU": "glu"})[["SEQN", "glu"]]
    elif year == 2003:
        tc = read(year, "L13_C").rename(columns={"LBXTC": "tc", "LBXHDD": "hdl"})[["SEQN", "tc", "hdl"]]
        ghb = read(year, "L10_C").rename(columns={"LBXGH": "hba1c"})[["SEQN", "hba1c"]]
        glu = read(year, "L10AM_C").rename(columns={"LBXGLU": "glu"})[["SEQN", "glu"]]
    else:
        t = read(year, f"TCHOL{s}").rename(columns={"LBXTC": "tc"})[["SEQN", "tc"]]
        h = read(year, f"HDL{s}").rename(columns={"LBDHDD": "hdl"})[["SEQN", "hdl"]]
        tc = t.merge(h, on="SEQN", how="outer")
        ghb = read(year, f"GHB{s}").rename(columns={"LBXGH": "hba1c"})[["SEQN", "hba1c"]]
        glu = read(year, f"GLU{s}").rename(columns={"LBXGLU": "glu"})[["SEQN", "glu"]]
    for part in (tc, ghb, glu):
        df = df.merge(part, on="SEQN", how="left")

    # Смертность
    mort = read_mortality(year)
    df = df.merge(mort, on="SEQN", how="left")
    df["SEQN"] = df["SEQN"].astype(str) + f"_{year}"
    return df


def main() -> None:
    frames = [build_cycle(y) for y in CYCLES]
    df = pd.concat(frames, ignore_index=True)
    df = df[(df["age"] >= 20) & (df["age"] <= 79)]
    # С 20 лет: вопросы о курении в NHANES задают взрослым; ССЗ-метка всё равно только с 40
    # Возраст 80+ в NHANES обрезан до 80 — такие люди уже отброшены выше

    # Обязательные признаки (без них человека не учитываем)
    df = df.dropna(subset=["sbp", "bmi", "smoker", "diab_dx", "male", "age"])
    df["dbp"] = df["dbp"].fillna(df["dbp"].median())
    df["bp_meds"] = df["bp_meds"].fillna(0.0)
    df["fam_diab"] = df["fam_diab"]          # NaN = «не знаю»: так и подаём в модель
    # Метка 1: смерть от ССЗ (001 болезни сердца, 005 цереброваскулярные) ≤ 120 мес. после обследования
    cvd_death = (df["MORTSTAT"] == 1) & df["UCOD_LEADING"].isin([1, 5]) & (df["PERMTH_EXM"] <= 120)
    # Смерти от любой причины в первые 24 месяца исключаем: часто это люди, уже тяжело
    # больные на момент обследования (похудели из-за болезни) — иначе модель «учит»,
    # что лишний вес защищает (обратная причинность, стандартный приём в эпидемиологии).
    early_death = (df["MORTSTAT"] == 1) & (df["PERMTH_EXM"] < 24)
    cvd_ok = (df["cycle"].isin(CVD_CYCLES) & (df["ELIGSTAT"] == 1) & (df["prior_cvd"] != 1)
              & df["PERMTH_EXM"].notna() & (df["age"] >= 40) & ~early_death)
    # Выбывшие из наблюдения раньше 10 лет без смерти невозможны: мониторинг по National Death Index
    df["cvd10"] = np.where(cvd_ok, cvd_death.astype(float), np.nan)

    # Метка 2: недиагностированный диабет
    undx = (df["hba1c"] >= 6.5) | (df["glu"] >= 126)
    has_test = df["hba1c"].notna() | df["glu"].notna()
    diab_ok = (df["diab_dx"] == 0) & has_test
    df["undx_diab"] = np.where(diab_ok, undx.astype(float), np.nan)

    # Метка 3: нарушение углеводного обмена без диагноза — преддиабет ИЛИ диабет
    # (ADA: HbA1c ≥ 5.7 % или глюкоза натощак ≥ 100 мг/дл). Для молодых это главный ранний сигнал.
    dys = (df["hba1c"] >= 5.7) | (df["glu"] >= 100)
    df["dysgly"] = np.where(diab_ok, dys.astype(float), np.nan)

    keep = ["SEQN", "cycle", "age", "male", "sbp", "dbp", "bp_meds", "bmi", "height", "weight", "waist",
            "smoker", "diab_dx", "tc", "hdl", "fam_diab", "fam_chd", "hba1c", "glu",
            "cvd10", "undx_diab", "dysgly"]
    df = df[keep].reset_index(drop=True)
    df.to_csv(OUT, index=False)

    print(f"Всего строк: {len(df)}")
    c = df["cvd10"].dropna()
    print(f"cvd10: n={len(c)}, событий={int(c.sum())} ({c.mean():.2%})")
    d = df["undx_diab"].dropna()
    print(f"undx_diab: n={len(d)}, случаев={int(d.sum())} ({d.mean():.2%})")
    g = df["dysgly"].dropna()
    print(f"dysgly: n={len(g)}, случаев={int(g.sum())} ({g.mean():.2%})")
    print("dysgly по возрасту:", df.groupby(pd.cut(df["age"], [19, 29, 39, 49, 59, 69, 79]))["dysgly"].mean().round(3).to_dict())
    print("Доля пропусков:", df[["tc", "hdl", "waist", "fam_diab"]].isna().mean().round(3).to_dict())
    print("fam_diab=1 доля:", round(df["fam_diab"].mean(), 3), " fam_chd=1 доля:", round(df["fam_chd"].mean(), 3))


if __name__ == "__main__":
    main()
