"""
ml/fetch_who.py — открытые данные ВОЗ для перекалибровки модели под Узбекистан.

1. WHO Global Health Estimates (GHE): смертность от болезней системы кровообращения
   (код причины GHE 1100 «Cardiovascular diseases») на 100 000 по полу и 5-летним
   возрастным группам — для Узбекистана и США.
2. Global Health Observatory (оценки NCD-RisC / ВОЗ): средние по стране
   систолическое давление, ИМТ, общий холестерин, HDL и доля курящих — по полу.

Источник: https://xmart-api-public.who.int (официальный OData API ВОЗ).
Лицензия данных ВОЗ: CC BY-NC-SA 3.0 IGO (некоммерческое использование, ссылка на ВОЗ).

Запуск:  python ml/fetch_who.py  →  data/who_cvd_rates.csv, data/who_risk_factors.csv
"""
import json
from pathlib import Path
import urllib.parse
import urllib.request

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
GHE = "https://xmart-api-public.who.int/DEX_CMS/GHE_FULL"
GHO = "https://xmart-api-public.who.int/GHO/FACT"

AGES = ["Y30T34", "Y35T39", "Y40T44", "Y45T49", "Y50T54", "Y55T59", "Y60T64",
        "Y65T69", "Y70T74", "Y75T79", "Y80T84", "Y_GE85"]

RISK_INDICATORS = {
    "BP_06": "sbp_mean",                         # среднее САД, мм рт. ст., стандартизовано по возрасту
    "NCD_BMI_MEAN": "bmi_mean",                  # средний ИМТ
    "NCD_CHOL_MEANTOTALCHOL_A": "tc_mean_mmol",  # общий холестерин, ммоль/л
    "NCD_CHOL_MEANHDL_A": "hdl_mean_mmol",       # HDL, ммоль/л
    "M_Est_smk_curr_std": "smoking_pct",         # курят сейчас, %
}


def get(url: str, params: dict) -> list[dict]:
    q = urllib.parse.urlencode(params, safe="$',()")
    req = urllib.request.Request(f"{url}?{q}", headers={"User-Agent": "research-client/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)["value"]


def fetch_cvd_rates() -> pd.DataFrame:
    rows = []
    for country in ("UZB", "USA"):
        for sex in ("MALE", "FEMALE"):
            vals = get(GHE, {
                "$filter": f"DIM_COUNTRY_CODE eq '{country}' and DIM_SEX_CODE eq '{sex}' "
                           f"and DIM_GHECAUSE_CODE eq 1100",
                "$select": "DIM_YEAR_CODE,DIM_AGEGROUP_CODE,VAL_DTHS_RATE100K_NUMERIC",
                "$top": "5000",
            })
            for v in vals:
                if v["DIM_AGEGROUP_CODE"] in AGES:
                    rows.append({"country": country, "sex": sex.lower(), "year": v["DIM_YEAR_CODE"],
                                 "age_group": v["DIM_AGEGROUP_CODE"],
                                 "cvd_deaths_per_100k": v["VAL_DTHS_RATE100K_NUMERIC"]})
    return pd.DataFrame(rows).sort_values(["country", "sex", "year", "age_group"])


def fetch_risk_factors() -> pd.DataFrame:
    rows = []
    for code, name in RISK_INDICATORS.items():
        vals = get(GHO, {"$filter": f"INDICATOR_CODE eq '{code}' and LOCATION_CODE in ('UZB','USA')",
                         "$top": "5000"})
        for v in vals:
            dims = {v.get(f"DIMENSION_{i}"): v.get(f"DIMENSION_MEMBER_{i}") for i in range(1, 6)}
            sex = {"MLE": "male", "FMLE": "female"}.get(dims.get("SEX"))
            age = dims.get("AGEGROUP") or ""
            if sex is None or (age and age not in ("YEARS18-PLUS", "YEARS15-PLUS")):
                continue    # нужна оценка для взрослых по полу
            rows.append({"indicator": name, "country": v["LOCATION_CODE"], "sex": sex,
                         "year": int(v["PERIOD_CODE"]), "age": age, "value": v["VALUE_NUMERIC"]})
    return pd.DataFrame(rows)


def main() -> None:
    rates = fetch_cvd_rates()
    rates.to_csv(ROOT / "data" / "who_cvd_rates.csv", index=False)
    print("CVD rates:", len(rates), "rows; years", rates["year"].min(), "-", rates["year"].max())
    rf = fetch_risk_factors()
    rf.to_csv(ROOT / "data" / "who_risk_factors.csv", index=False)
    print(rf.sort_values("year").groupby(["indicator", "country", "sex"]).tail(1).to_string())


if __name__ == "__main__":
    main()
