"""Email/password accounts, revocable cookie sessions, and saved vacancies."""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import text

from src.db.session import get_engine

router = APIRouter(prefix="/api/v1", tags=["accounts"])
COOKIE_NAME = "hh_session"
SESSION_DAYS = 14
_AUTH_ATTEMPTS: dict[str, deque[float]] = defaultdict(deque)


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=10, max_length=200)
    display_name: str | None = Field(default=None, max_length=80)


class LoginCredentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=200)


class FavoriteUpdate(BaseModel):
    status: str = Field(pattern=r"^(saved|planned|applied|interview|offer|rejected)$")
    note: str | None = Field(default=None, max_length=1000)


class SavedSearchInput(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    search_text: str = Field(default="", max_length=200)
    region: str = Field(default="", max_length=120)
    date_from: str = Field(default="", max_length=10)
    date_to: str = Field(default="", max_length=10)
    experience: str = Field(default="", max_length=80)
    employment: str = Field(default="", max_length=80)
    schedule: str = Field(default="", max_length=80)
    skill: str = Field(default="", max_length=120)
    salary_min_rub: int | None = Field(default=None, ge=0, le=100000000)
    salary_max_rub: int | None = Field(default=None, ge=0, le=100000000)
    salary_only: bool = False
    sort: str = Field(default="published_desc", pattern=r"^(published_desc|published_asc|salary_desc|salary_asc|title_asc)$")

    @field_validator("date_from", "date_to")
    @classmethod
    def validate_date(cls, value: str) -> str:
        if value:
            try:
                datetime.strptime(value, "%Y-%m-%d")
            except ValueError as exc:
                raise ValueError("Дата должна быть указана в формате ГГГГ-ММ-ДД") from exc
        return value

    @model_validator(mode="after")
    def validate_period(self):
        if self.date_from and self.date_to and self.date_from > self.date_to:
            raise ValueError("Дата начала периода не может быть позже даты окончания")
        if self.salary_min_rub is not None and self.salary_max_rub is not None and self.salary_min_rub > self.salary_max_rub:
            raise ValueError("Минимальная зарплата не может быть выше максимальной")
        return self


def _hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=64)
    return f"scrypt${salt.hex()}${digest.hex()}"


def _verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, salt_hex, expected_hex = encoded.split("$", 2)
        if algorithm != "scrypt":
            return False
        actual = _hash_password(password, bytes.fromhex(salt_hex)).split("$", 2)[2]
        return hmac.compare_digest(actual, expected_hex)
    except (ValueError, TypeError):
        return False


def _session_expiry() -> datetime:
    return datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)


def _set_session(response: Response, user_id: int) -> None:
    token = secrets.token_urlsafe(32)
    expiry = _session_expiry()
    with get_engine().begin() as conn:
        conn.execute(text("DELETE FROM auth_sessions WHERE expires_at <= :now"), {"now": datetime.now(timezone.utc)})
        conn.execute(text("INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (:hash, :uid, :exp)"), {
            "hash": hashlib.sha256(token.encode()).hexdigest(), "uid": user_id, "exp": expiry,
        })
    response.set_cookie(COOKIE_NAME, token, max_age=SESSION_DAYS * 86400, httponly=True,
                        secure=True, samesite="none", path="/api/v1")


def current_user(token: str | None = Cookie(default=None, alias=COOKIE_NAME)) -> dict:
    if not token:
        raise HTTPException(status_code=401, detail="Войдите в аккаунт")
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    try:
        with get_engine().connect() as conn:
            row = conn.execute(text(
                "SELECT u.id, u.email, u.display_name FROM auth_sessions s "
                "JOIN users u ON u.id = s.user_id WHERE s.token_hash = :hash AND s.expires_at > :now"
            ), {"hash": token_hash, "now": datetime.now(timezone.utc)}).mappings().first()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Сервис аккаунтов временно недоступен") from exc
    if not row:
        raise HTTPException(status_code=401, detail="Сессия завершилась. Войдите снова")
    return dict(row)


def _user_payload(user: dict) -> dict:
    return {"id": int(user["id"]), "email": user["email"], "display_name": user.get("display_name")}


def check_frontend_origin(request: Request) -> None:
    allowed = {item.strip() for item in os.getenv("FRONTEND_ORIGINS", "").split(",") if item.strip()}
    origin = request.headers.get("origin")
    if not origin or origin not in allowed:
        raise HTTPException(status_code=403, detail="Запрос отклонён: origin не разрешён")


def check_auth_attempt(request: Request) -> None:
    key = request.client.host if request.client else "unknown"
    now = time.monotonic()
    attempts = _AUTH_ATTEMPTS[key]
    while attempts and attempts[0] < now - 60:
        attempts.popleft()
    if len(attempts) >= 10:
        raise HTTPException(status_code=429, detail="Слишком много попыток. Повторите через минуту")
    attempts.append(now)


@router.post("/auth/register", status_code=201)
def register(body: Credentials, response: Response, _origin: None = Depends(check_frontend_origin),
             _rate_limit: None = Depends(check_auth_attempt)):
    email = str(body.email).strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(status_code=422, detail="Укажите корректный email")
    display_name = body.display_name.strip() if body.display_name and body.display_name.strip() else None
    try:
        with get_engine().begin() as conn:
            result = conn.execute(text(
                "INSERT INTO users (email, display_name, password_hash) "
                "VALUES (:email, :name, :password) RETURNING id, email, display_name"
            ), {"email": email, "name": display_name, "password": _hash_password(body.password)})
            user = dict(result.mappings().one())
    except Exception as exc:  # noqa: BLE001
        # Unique conflict handling remains safe without returning database details.
        if "unique" in str(exc).lower() or "duplicate" in str(exc).lower():
            raise HTTPException(status_code=409, detail="Аккаунт с таким email уже существует") from exc
        raise HTTPException(status_code=503, detail="Не удалось создать аккаунт") from exc
    _set_session(response, int(user["id"]))
    return _user_payload(user)


@router.post("/auth/login")
def login(body: LoginCredentials, response: Response, _origin: None = Depends(check_frontend_origin),
          _rate_limit: None = Depends(check_auth_attempt)):
    email = str(body.email).strip().lower()
    try:
        with get_engine().connect() as conn:
            row = conn.execute(text("SELECT id, email, display_name, password_hash FROM users WHERE email = :email"),
                               {"email": email}).mappings().first()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Сервис аккаунтов временно недоступен") from exc
    # Use a fixed-cost hash on unknown accounts to reduce timing-based enumeration.
    valid = _verify_password(body.password, row["password_hash"]) if row else _verify_password(
        body.password, "scrypt$00000000000000000000000000000000$" + "0" * 128)
    if not row or not valid:
        raise HTTPException(status_code=401, detail="Неверный email или пароль")
    _set_session(response, int(row["id"]))
    return _user_payload(dict(row))


@router.get("/auth/me")
def me(user: dict = Depends(current_user)):
    return _user_payload(user)


@router.post("/auth/logout", status_code=204)
def logout(response: Response, token: str | None = Cookie(default=None, alias=COOKIE_NAME),
           _origin: None = Depends(check_frontend_origin)):
    if token:
        with get_engine().begin() as conn:
            conn.execute(text("DELETE FROM auth_sessions WHERE token_hash = :hash"),
                         {"hash": hashlib.sha256(token.encode()).hexdigest()})
    response.delete_cookie(COOKIE_NAME, path="/api/v1", secure=True, httponly=True, samesite="none")


@router.get("/me/favorites")
def favorites(user: dict = Depends(current_user)):
    engine = get_engine()
    aggregate = "GROUP_CONCAT(DISTINCT s.name)" if engine.dialect.name == "sqlite" else "STRING_AGG(DISTINCT s.name, ', ')"
    sql = f"""
        SELECT v.id, v.title, e.name AS employer_name, r.name AS region_name,
               v.experience, v.employment, v.salary_from, v.salary_to, v.salary_currency,
               v.salary_gross, v.salary_kind, v.published_at, v.url, v.data_origin, f.status, f.note,
               {aggregate} AS skills
        FROM favorite_vacancies f
        JOIN vacancies v ON v.id = f.vacancy_id
        LEFT JOIN employers e ON e.id = v.employer_id
        LEFT JOIN regions r ON r.id = v.region_id
        LEFT JOIN vacancy_skills vs ON vs.vacancy_id = v.id
        LEFT JOIN skills s ON s.id = vs.skill_id
        WHERE f.user_id = :uid
        GROUP BY v.id, e.name, r.name, f.status, f.note, f.created_at
        ORDER BY f.created_at DESC
    """
    try:
        with engine.connect() as conn:
            rows = conn.execute(text(sql), {"uid": user["id"]}).mappings().all()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Не удалось загрузить избранное") from exc
    items = []
    for row in rows:
        row = dict(row)
        items.append({
            "id": int(row["id"]), "title": row["title"], "employer_name": row["employer_name"],
            "region_name": row["region_name"], "experience": row["experience"], "employment": row["employment"],
            "salary": {"from": row["salary_from"], "to": row["salary_to"], "currency": row["salary_currency"],
                       "gross": row["salary_gross"], "kind": row["salary_kind"]},
            "published_at": row["published_at"].isoformat() if hasattr(row["published_at"], "isoformat") else row["published_at"],
            "url": row["url"], "data_origin": row["data_origin"], "skills": [s for s in (row["skills"] or "").split(",") if s],
            "status": row["status"], "note": row["note"],
        })
    return {"items": items}


@router.post("/me/favorites/{vacancy_id}", status_code=204)
def add_favorite(vacancy_id: int, user: dict = Depends(current_user),
                 _origin: None = Depends(check_frontend_origin)):
    try:
        with get_engine().begin() as conn:
            exists = conn.execute(text("SELECT 1 FROM vacancies WHERE id = :id"), {"id": vacancy_id}).first()
            if not exists:
                raise HTTPException(status_code=404, detail="Вакансия не найдена")
            conn.execute(text("INSERT INTO favorite_vacancies (user_id, vacancy_id) VALUES (:uid, :vid) ON CONFLICT DO NOTHING"),
                         {"uid": user["id"], "vid": vacancy_id})
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Не удалось сохранить вакансию") from exc


@router.delete("/me/favorites/{vacancy_id}", status_code=204)
def remove_favorite(vacancy_id: int, user: dict = Depends(current_user),
                    _origin: None = Depends(check_frontend_origin)):
    try:
        with get_engine().begin() as conn:
            conn.execute(text("DELETE FROM favorite_vacancies WHERE user_id = :uid AND vacancy_id = :vid"),
                         {"uid": user["id"], "vid": vacancy_id})
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Не удалось удалить вакансию из избранного") from exc


@router.patch("/me/favorites/{vacancy_id}")
def update_favorite(vacancy_id: int, body: FavoriteUpdate, user: dict = Depends(current_user),
                    _origin: None = Depends(check_frontend_origin)):
    try:
        with get_engine().begin() as conn:
            result = conn.execute(text(
                "UPDATE favorite_vacancies SET status = :status, note = :note "
                "WHERE user_id = :uid AND vacancy_id = :vid"
            ), {"status": body.status, "note": body.note.strip() if body.note and body.note.strip() else None,
                "uid": user["id"], "vid": vacancy_id})
            if result.rowcount == 0:
                raise HTTPException(status_code=404, detail="Сохранённая вакансия не найдена")
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Не удалось обновить карточку вакансии") from exc


def _saved_search_payload(row: dict) -> dict:
    result = dict(row)
    result["id"] = int(result["id"])
    result["salary_only"] = bool(result["salary_only"])
    result["salary_min_rub"] = int(result["salary_min_rub"]) if result["salary_min_rub"] is not None else None
    result["salary_max_rub"] = int(result["salary_max_rub"]) if result["salary_max_rub"] is not None else None
    if hasattr(result.get("created_at"), "isoformat"):
        result["created_at"] = result["created_at"].isoformat()
    return result


@router.get("/me/saved-searches")
def saved_searches(user: dict = Depends(current_user)):
    try:
        with get_engine().connect() as conn:
            rows = conn.execute(text(
                "SELECT id, name, search_text, region, date_from, date_to, experience, employment, "
                "schedule, skill, salary_min_rub, salary_max_rub, salary_only, sort, created_at "
                "FROM saved_searches WHERE user_id = :uid ORDER BY created_at DESC, id DESC"
            ), {"uid": user["id"]}).mappings().all()
        return {"items": [_saved_search_payload(row) for row in rows]}
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Не удалось загрузить сохранённые поиски") from exc


@router.post("/me/saved-searches", status_code=201)
def create_saved_search(body: SavedSearchInput, user: dict = Depends(current_user),
                        _origin: None = Depends(check_frontend_origin)):
    if body.salary_min_rub is not None and body.salary_max_rub is not None and body.salary_min_rub > body.salary_max_rub:
        raise HTTPException(status_code=422, detail="Минимальная зарплата не может быть выше максимальной")
    engine = get_engine()
    try:
        with engine.begin() as conn:
            count = conn.execute(text("SELECT count(*) FROM saved_searches WHERE user_id = :uid"),
                                 {"uid": user["id"]}).scalar_one()
            if count >= 20:
                raise HTTPException(status_code=409, detail="Можно сохранить не более 20 поисков")
            row = conn.execute(text(
                "INSERT INTO saved_searches (user_id, name, search_text, region, date_from, date_to, experience, "
                "employment, schedule, skill, salary_min_rub, salary_max_rub, salary_only, sort) "
                "VALUES (:uid, :name, :search_text, :region, :date_from, :date_to, :experience, :employment, "
                ":schedule, :skill, :salary_min_rub, :salary_max_rub, :salary_only, :sort) "
                "RETURNING id, name, search_text, region, date_from, date_to, experience, employment, schedule, "
                "skill, salary_min_rub, salary_max_rub, salary_only, sort, created_at"
            ), {"uid": user["id"], **body.model_dump()}).mappings().one()
        return _saved_search_payload(row)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Не удалось сохранить поиск") from exc


@router.delete("/me/saved-searches/{search_id}", status_code=204)
def delete_saved_search(search_id: int, user: dict = Depends(current_user),
                        _origin: None = Depends(check_frontend_origin)):
    try:
        with get_engine().begin() as conn:
            result = conn.execute(text("DELETE FROM saved_searches WHERE id = :id AND user_id = :uid"),
                                  {"id": search_id, "uid": user["id"]})
            if result.rowcount == 0:
                raise HTTPException(status_code=404, detail="Сохранённый поиск не найден")
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Не удалось удалить сохранённый поиск") from exc
