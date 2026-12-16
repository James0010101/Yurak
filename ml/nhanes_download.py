"""
ml/nhanes_download.py — скачивает открытые данные NHANES (CDC, США) и
файлы связи со смертностью (NCHS Linked Mortality Files, наблюдение до 31.12.2019).

Зачем: в Framingham всего ~4 тыс. человек и нет HDL. В NHANES 1999–2018
десятки тысяч взрослых с измеренными давлением, холестерином, HDL, HbA1c,
а для циклов 1999–2008 — 10+ лет наблюдения за смертностью от болезней
сердца и инсульта. Это даёт честную метку «смерть от ССЗ за 10 лет»
(как в европейской шкале SCORE) и метку «недиагностированный диабет».

Запуск:  python ml/nhanes_download.py
Результат: data/raw/nhanes/<год>/<ФАЙЛ>.xpt и data/raw/nhanes/mort/*.dat
"""
from pathlib import Path
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "nhanes"

# Цикл -> суффикс файлов CDC
CYCLES = {
    1999: "", 2001: "_B", 2003: "_C", 2005: "_D", 2007: "_E",
    2009: "_F", 2011: "_G", 2013: "_H", 2015: "_I", 2017: "_J",
}

# Названия лабораторных файлов менялись со временем
LAB_NAMES = {
    # (холестерин общий, HDL, HbA1c, глюкоза натощак)
    1999: ("LAB13", "LAB13", "LAB10", "LAB10AM"),
    2001: ("L13_B", "L13_B", "L10_B", "L10AM_B"),
    2003: ("L13_C", "L13_C", "L10_C", "L10AM_C"),
}


def files_for(year: int) -> list[str]:
    s = CYCLES[year]
    base = [f"DEMO{s}", f"BPX{s}", f"BMX{s}", f"SMQ{s}", f"BPQ{s}", f"DIQ{s}", f"MCQ{s}"]
    if year in LAB_NAMES:
        tc, hdl, ghb, glu = LAB_NAMES[year]
        labs = [tc, ghb, glu]
    else:
        labs = [f"TCHOL{s}", f"HDL{s}", f"GHB{s}", f"GLU{s}"]
    return base + labs


def fetch(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 1000:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "research-client/1.0"})
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
            # CDC отдаёт HTML-страницу вместо 404 — такой файл не сохраняем
            if data[:6] == b"<!DOCT" or data[:5] == b"<html":
                raise RuntimeError("получена HTML-страница вместо данных")
            dest.write_bytes(data)
            print(f"  ok  {dest.relative_to(ROOT)}  {len(data)/1e6:.1f} MB")
            return
        except Exception as e:  # noqa: BLE001
            print(f"  retry {attempt+1}: {url} -> {e}")
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"не удалось скачать {url}")


def main() -> int:
    for year in CYCLES:
        print(f"Цикл {year}-{year+1}")
        for name in files_for(year):
            url = f"https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/{year}/DataFiles/{name}.xpt"
            fetch(url, RAW / str(year) / f"{name}.xpt")
        mort = f"NHANES_{year}_{year+1}_MORT_2019_PUBLIC.dat"
        fetch(
            "https://ftp.cdc.gov/pub/Health_Statistics/NCHS/datalinkage/linked_mortality/" + mort,
            RAW / "mort" / mort,
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
