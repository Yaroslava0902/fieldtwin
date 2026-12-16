# Дослідницький код HydroBrain (етапи 2–4, ML-ядро)

Ці скрипти **не потрібні застосунку**: вони показують, як отримано ML-ядро прогнозу вологи
(`hydrobrain/models/ml_core_v2.joblib`) і набір даних `twin/data/hydro_daily.csv.gz`.
Для повторення потрібні сирі ряди ERA5-Land (`research/data/raw`), їх завантажує `python -m research.fetch_data`.
Ознаки й підготовка даних спільні з застосунком: `twin/engine/ml_data.py`.
