"""Кластеризация регионов по характеристикам рынка вакансий.

Метод: стандартизация признаков → k-means → выбор k по коэффициенту силуэта.
Не использует географические координаты и не трактует кластеры как административные группы.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
import numpy as np
import pandas as pd

router = APIRouter()


def _kmeans(x: np.ndarray, k: int, seed: int = 17, max_iter: int = 100):
    rng = np.random.default_rng(seed)
    centers = [x[int(rng.integers(len(x)))]]
    for _ in range(1, k):
        distances = np.min(np.stack([np.sum((x - c) ** 2, axis=1) for c in centers]), axis=0)
        centers.append(x[int(np.argmax(distances))])
    centers = np.asarray(centers, dtype=float)
    labels = np.zeros(len(x), dtype=int)
    for _ in range(max_iter):
        next_labels = np.argmin(((x[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2), axis=1)
        if np.array_equal(next_labels, labels) and _ > 0:
            break
        labels = next_labels
        for cluster in range(k):
            members = x[labels == cluster]
            if len(members):
                centers[cluster] = members.mean(axis=0)
    return labels


def _silhouette(x: np.ndarray, labels: np.ndarray) -> float:
    unique = np.unique(labels)
    if len(unique) < 2 or len(unique) >= len(x):
        return -1.0
    distances = np.sqrt(((x[:, None, :] - x[None, :, :]) ** 2).sum(axis=2))
    scores = []
    for i, label in enumerate(labels):
        own = np.where(labels == label)[0]
        own = own[own != i]
        if not len(own):
            scores.append(0.0)
            continue
        a = float(distances[i, own].mean())
        b = min(float(distances[i, labels == other].mean()) for other in unique if other != label)
        scores.append((b - a) / max(a, b, 1e-12))
    return float(np.mean(scores))


@router.get("/api/v1/analytics/region-clusters", tags=["analytics"])
def region_clusters(
    date_from: str | None = None,
    date_to: str | None = None,
    region: list[str] = Query(default=[]),
    role: list[str] = Query(default=[]),
    origin: list[str] = Query(default=[]),
):
    """Группирует регионы по масштабу спроса, медиане сопоставимой зарплаты и раскрытию зарплат."""
    from datetime import date as date_type
    from src.analytics.filters import Filters
    from src.analytics import queries, metrics
    from src.db.session import get_engine

    start = date_type.fromisoformat(date_from) if date_from else None
    end = date_type.fromisoformat(date_to) if date_to else None
    if start and end and start > end:
        raise HTTPException(status_code=400, detail="date_from не может быть позже date_to")
    flt = Filters(date_from=start, date_to=end, regions=tuple(region), roles=tuple(role), origins=tuple(origin))
    try:
        with get_engine().connect() as conn:
            vacancies = queries.load_vacancies(conn, flt)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Не удалось получить данные для кластеризации") from exc

    if vacancies.empty:
        return {"available": False, "reason": "В выбранной выборке нет вакансий", "features": [], "items": [], "clusters": []}

    basis = metrics.default_basis(vacancies)
    pool = metrics.salary_pool(vacancies, basis)
    grouped = metrics.group_summary(vacancies, pool, "region_name")
    grouped = grouped[grouped["region_name"] != metrics.NOT_SPECIFIED].copy()
    if len(grouped) < 3:
        return {"available": False, "reason": "Нужно не менее трёх регионов с вакансиями", "features": [], "items": [], "clusters": []}

    # Медиану малой группы не показываем как достоверную; для геометрии используем общую медиану
    # как нейтральное заполнение и явно возвращаем признак надёжности.
    global_median = float(pool["salary_mid"].median()) if not pool.empty else 0.0
    grouped["salary_feature"] = grouped["median"].fillna(global_median)
    features = np.column_stack([
        np.log1p(grouped["vacancies"].to_numpy(dtype=float)),
        grouped["salary_feature"].to_numpy(dtype=float),
        grouped["salary_share"].fillna(0).to_numpy(dtype=float),
    ])
    mean = features.mean(axis=0)
    scale = features.std(axis=0)
    scale[scale < 1e-9] = 1.0
    scaled = (features - mean) / scale

    candidates = []
    for k in range(2, min(5, len(grouped))):
        labels = _kmeans(scaled, k)
        if len(np.unique(labels)) < 2:
            continue
        score = _silhouette(scaled, labels)
        candidates.append((score, k, labels))
    if not candidates:
        return {"available": False, "reason": "Не удалось сформировать устойчивые группы", "features": [], "items": [], "clusters": []}
    score, k, labels = max(candidates, key=lambda row: row[0])
    grouped["cluster"] = labels + 1

    items = []
    for row in grouped.to_dict(orient="records"):
        items.append({
            "region": str(row["region_name"]),
            "cluster": int(row["cluster"]),
            "vacancies": int(row["vacancies"]),
            "salary_median": float(row["median"]) if pd.notna(row["median"]) else None,
            "salary_sample": int(row["n"]),
            "salary_reliable": bool(row["reliable"]),
            "salary_disclosure_share": float(row["salary_share"]) if pd.notna(row["salary_share"]) else None,
        })
    summaries = []
    for cluster in sorted(grouped["cluster"].unique()):
        part = grouped[grouped["cluster"] == cluster]
        summaries.append({
            "cluster": int(cluster),
            "regions": int(len(part)),
            "vacancies": int(part["vacancies"].sum()),
            "median_vacancies": float(part["vacancies"].median()),
            "median_salary": float(part["median"].median()) if part["median"].notna().any() else None,
            "salary_reliable_regions": int(part["reliable"].sum()),
        })
    return {
        "available": True,
        "algorithm": "k-means",
        "k": int(k),
        "silhouette": round(float(score), 4),
        "features": ["log(1 + число вакансий)", "медианная сопоставимая зарплата", "доля вакансий с указанной зарплатой"],
        "standardization": "z-score",
        "salary_basis": basis.label if basis else None,
        "items": items,
        "clusters": summaries,
        "note": "Кластер описывает сходство признаков в текущей выборке, а не качество региона. Зарплатная медиана малой группы не публикуется; для расстояния используется общая медиана выборки.",
    }
