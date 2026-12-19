import os, re, json, uuid, random, asyncio, time
from collections import defaultdict, deque
from datetime import datetime, date, timezone, timedelta
from zoneinfo import ZoneInfo
from pathlib import Path
from typing import Optional

import httpx
from fastapi import FastAPI, Request, HTTPException, Depends, Form
from fastapi.responses import HTMLResponse, RedirectResponse, StreamingResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import create_engine, String, Integer, DateTime, Date, ForeignKey, Text, Boolean, select, desc, delete, inspect, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker, Session
from starlette.middleware.sessions import SessionMiddleware
from authlib.integrations.starlette_client import OAuth

try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent / ".env")
except ImportError:
    pass

APP_NAME = "ORIC.AI"
APP_VERSION = "0.9.0"

try:
    TZ = ZoneInfo("Asia/Tashkent")
except Exception:  # tzdata yo'q bo'lsa: Toshkent UTC+5
    TZ = timezone(timedelta(hours=5))

ROOT = Path(__file__).resolve().parent
(ROOT / "uploads").mkdir(exist_ok=True)

def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./oric.db")
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+psycopg://", 1)
elif DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)

if DATABASE_URL.startswith("sqlite"):
    engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False}, pool_pre_ping=True)
else:
    engine = create_engine(
        DATABASE_URL,
        pool_pre_ping=True,
        pool_size=int(os.getenv("DB_POOL_SIZE", "5")),
        max_overflow=int(os.getenv("DB_MAX_OVERFLOW", "10")),
        pool_timeout=30,
        pool_recycle=1800,
    )

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

class Base(DeclarativeBase):
    pass

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    google_sub: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200), default="ORIC user")
    avatar: Mapped[Optional[str]] = mapped_column(String(1000), nullable=True)
    plan: Mapped[str] = mapped_column(String(30), default="free")
    credits: Mapped[int] = mapped_column(Integer, default=50)
    credit_date: Mapped[date] = mapped_column(Date, default=lambda: datetime.now(TZ).date())
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    stripe_customer_id: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)

class CommunityPost(Base):
    __tablename__ = "community_posts"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    author: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    hidden: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)

class Report(Base):
    __tablename__ = "reports"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_id: Mapped[int] = mapped_column(ForeignKey("community_posts.id"), index=True)
    reporter_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    reason: Mapped[str] = mapped_column(String(1000))
    status: Mapped[str] = mapped_column(String(30), default="open")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)

class Payment(Base):
    __tablename__ = "payments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    provider_session: Mapped[str] = mapped_column(String(255), unique=True)
    plan: Mapped[str] = mapped_column(String(30))
    status: Mapped[str] = mapped_column(String(30), default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)

class Conversation(Base):
    __tablename__ = "conversations"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(200), default="Yangi suhbat")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now, index=True)

class Msg(Base):
    __tablename__ = "msgs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    conv_id: Mapped[int] = mapped_column(ForeignKey("conversations.id"), index=True)
    role: Mapped[str] = mapped_column(String(20))
    content: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)

Base.metadata.create_all(engine)

def _migrate():
    """Eski bazaga yangi ustunni qo'shadi (Alembic o'rniga yengil yechim)."""
    try:
        cols = {c["name"] for c in inspect(engine).get_columns("users")}
        if "stripe_customer_id" not in cols:
            with engine.begin() as c:
                c.execute(text("ALTER TABLE users ADD COLUMN stripe_customer_id VARCHAR(255)"))
    except Exception:
        pass

_migrate()

def db_session():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

APP_ENV = os.getenv("APP_ENV", "development").lower()
DEV_AUTO_LOGIN = os.getenv("DEV_AUTO_LOGIN", "false" if APP_ENV == "production" else "true").lower() == "true" and APP_ENV != "production"
CREDITS_ON = os.getenv("CREDITS_ENABLED", "false").lower() == "true"

app = FastAPI(title=APP_NAME, version=APP_VERSION)

secret = os.getenv("SESSION_SECRET", "")
if len(secret) < 32 and APP_ENV == "production":
    raise RuntimeError("SESSION_SECRET kamida 32 belgidan iborat bo'lishi kerak.")

app.add_middleware(
    SessionMiddleware,
    secret_key=secret or "local-development-only-change-me-please-32chars",
    same_site="lax",
    https_only=os.getenv("COOKIE_SECURE", "false").lower() == "true",
)

static_dir = ROOT / "static"
static_dir.mkdir(exist_ok=True)
app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")

oauth = OAuth()
if os.getenv("GOOGLE_CLIENT_ID") and os.getenv("GOOGLE_CLIENT_SECRET"):
    oauth.register(
        name="google",
        client_id=os.getenv("GOOGLE_CLIENT_ID"),
        client_secret=os.getenv("GOOGLE_CLIENT_SECRET"),
        server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
        client_kwargs={"scope": "openid email profile"},
    )

def allowance(plan: str) -> int:
    return {"free": 50, "pro_monthly": 500, "pro_yearly": 1000}.get(plan, 50)

def refresh_credits(user: User, db: Session):
    today = datetime.now(TZ).date()
    if user.credit_date != today:
        user.credits = allowance(user.plan)
        user.credit_date = today
        db.commit()

def get_or_create_dev_user(db: Session) -> User:
    user = db.scalar(select(User).where(User.google_sub == "dev-local-user"))
    if not user:
        user = User(google_sub="dev-local-user", email="dev@oric.local", name="Dev User", plan="free", credits=50, is_admin=True)
        db.add(user)
        db.commit()
        db.refresh(user)
    refresh_credits(user, db)
    return user

def current_user(request: Request, db: Session = Depends(db_session)) -> User:
    uid = request.session.get("user_id")
    if uid:
        user = db.get(User, uid)
        if user:
            refresh_credits(user, db)
            return user
        request.session.clear()
    if DEV_AUTO_LOGIN:
        user = get_or_create_dev_user(db)
        request.session["user_id"] = user.id
        return user
    raise HTTPException(401, "Avval Google akkauntingiz orqali kiring.")

def admin_user(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Bu bo'lim faqat moderatorlar uchun.")
    return user

def spend(user: User, db: Session, cost: int):
    if not CREDITS_ON:
        return
    refresh_credits(user, db)
    if user.credits < cost:
        raise HTTPException(402, f"Kredit yetarli emas. Kerak: {cost}, mavjud: {user.credits}.")
    user.credits -= cost
    db.commit()

_hits: dict = defaultdict(deque)

def throttle(user: User, bucket: str, limit: int, window: int = 60):
    """Foydalanuvchi bo'yicha oddiy tezlik chegarasi (bitta jarayon uchun)."""
    now = time.monotonic()
    q = _hits[(user.id, bucket)]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "Juda tez-tez so'rov yuborildi. Biroz kuting.")
    q.append(now)

class LLMError(Exception):
    pass

def llm_cfg():
    base = os.getenv("LLM_BASE_URL") or (os.getenv("OLLAMA_URL", "http://localhost:11434").rstrip("/") + "/v1")
    model = os.getenv("LLM_MODEL") or os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
    return base.rstrip("/"), model, os.getenv("LLM_API_KEY", "")

def llm_headers(key: str) -> dict:
    h = {"Content-Type": "application/json"}
    if key:
        h["Authorization"] = f"Bearer {key}"
    return h

async def llm_stream(messages: list[dict], system: str = "", temperature: float = 0.7):
    base, model, key = llm_cfg()
    msgs = ([{"role": "system", "content": system}] if system else []) + messages
    body = {"model": model, "messages": msgs, "stream": True, "temperature": temperature}
    try:
        timeout = httpx.Timeout(float(os.getenv("AI_TIMEOUT", "300")), connect=10)
        async with httpx.AsyncClient(timeout=timeout) as c:
            async with c.stream("POST", base + "/chat/completions", headers=llm_headers(key), json=body) as r:
                if r.status_code >= 400:
                    txt = (await r.aread()).decode("utf-8", "ignore")
                    if r.status_code == 404 and "not found" in txt.lower():
                        raise LLMError(f"Model topilmadi: {model}")
                    if r.status_code in (401, 403):
                        raise LLMError("LLM_API_KEY noto'g'ri yoki ruxsat yo'q.")
                    raise LLMError(f"AI xatosi {r.status_code}: {txt[:200]}")
                async for line in r.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        delta = json.loads(data)["choices"][0]["delta"].get("content")
                    except Exception:
                        continue
                    if delta:
                        yield delta
    except LLMError:
        raise
    except httpx.HTTPError as e:
        raise LLMError(f"AI model serveriga ulanib bo'lmadi ({base}) [{type(e).__name__}]")

async def llm(messages: list[dict], system: str = "", temperature: float = 0.3) -> str:
    try:
        text_ = "".join([d async for d in llm_stream(messages, system, temperature)]).strip()
    except LLMError as e:
        raise HTTPException(503, str(e))
    if not text_:
        raise HTTPException(502, "Model bo'sh javob qaytardi.")
    return text_

def sse(o: dict) -> str:
    return "data: " + json.dumps(o, ensure_ascii=False) + "\n\n"

async def sse_stream(messages, system, on_done=None, meta=None, temperature: float = 0.7):
    if meta:
        yield sse(meta)
    parts: list[str] = []
    try:
        async for d in llm_stream(messages, system, temperature=temperature):
            parts.append(d)
            yield sse({"delta": d})
        yield sse({"done": True})
    except LLMError as e:
        yield sse({"error": str(e)})
    except Exception as e:
        yield sse({"error": f"Xato: {type(e).__name__}"})
    finally:
        answer = "".join(parts).strip()
        if answer and on_done:
            try:
                on_done(answer)
            except Exception:
                pass

def stream_response(gen):
    return StreamingResponse(gen, media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

def chat_system(lang: Optional[str]) -> str:
    names = {"uz": "Uzbek", "en": "English", "ru": "Russian"}
    return (
        "You are ORIC.AI, a professional, accurate and friendly AI assistant. "
        f"The interface language is {names.get(lang or 'uz', 'Uzbek')}; always reply in the language of the user's latest message unless asked otherwise. "
        "Be concise and well structured; use Markdown for code blocks and lists."
    )

def fill(o, v: dict):
    """Workflow ichidagi to'liq mos keluvchi __O'RINBOSAR__ qiymatlarini almashtiradi."""
    if isinstance(o, dict):
        return {k: fill(x, v) for k, x in o.items()}
    if isinstance(o, list):
        return [fill(x, v) for x in o]
    if isinstance(o, str) and o in v:
        return v[o]
    return o

async def comfy_generate(workflow_path: str, vals: dict, kind: str) -> str:
    base = os.getenv("COMFYUI_URL", "").rstrip("/")
    if not base:
        raise HTTPException(503, "COMFYUI_URL sozlanmagan.")
    path = ROOT / workflow_path
    if not path.exists():
        raise HTTPException(503, f"{kind} workflow topilmadi: {workflow_path}.")
    workflow = fill(json.loads(path.read_text(encoding="utf-8")), vals)
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.post(base + "/prompt", json={"prompt": workflow, "client_id": str(uuid.uuid4())})
    except httpx.HTTPError as e:
        raise HTTPException(503, f"ComfyUI ({base}) ga ulanib bo'lmadi [{type(e).__name__}].")
    if r.status_code >= 400:
        try:
            msg = r.json().get("error", {}).get("message", r.text[:200])
        except Exception:
            msg = r.text[:200]
        raise HTTPException(502, f"ComfyUI xatosi: {msg}")
    return r.json()["prompt_id"]

async def web_search(q: str) -> list[dict]:
    if os.getenv("SEARCH_ENABLED", "true").lower() != "true":
        raise HTTPException(503, "Qidiruv o'chirilgan.")
    try:
        from ddgs import DDGS
        res = await asyncio.to_thread(lambda: list(DDGS().text(q, max_results=8)))
        return [{"title": x.get("title"), "url": x.get("href"), "snippet": x.get("body")} for x in res]
    except Exception as e:
        raise HTTPException(502, f"Qidiruv vaqtincha ishlamadi: {type(e).__name__}.")

@app.get("/", response_class=HTMLResponse)
def home():
    index_path = ROOT / "static" / "index.html"
    if not index_path.exists():
        raise HTTPException(500, "static/index.html topilmadi.")
    return index_path.read_text(encoding="utf-8")

@app.get("/health")
def health():
    return {"status": "ok", "app": APP_NAME, "version": APP_VERSION}

@app.get("/auth/google")
async def google_login(request: Request):
    if not (os.getenv("GOOGLE_CLIENT_ID") and os.getenv("GOOGLE_CLIENT_SECRET")):
        if DEV_AUTO_LOGIN:
            return RedirectResponse("/", status_code=303)
        raise HTTPException(503, "Google OAuth kalitlari sozlanmagan.")
    return await oauth.google.authorize_redirect(request, os.getenv("GOOGLE_REDIRECT_URI", str(request.url_for("google_callback"))))

@app.get("/auth/callback", name="google_callback")
async def google_callback(request: Request, db: Session = Depends(db_session)):
    token = await oauth.google.authorize_access_token(request)
    info = token.get("userinfo") or await oauth.google.parse_id_token(request, token)
    if not info or not info.get("email") or not info.get("email_verified"):
        raise HTTPException(403, "Tasdiqlangan Google email talab qilinadi.")
    user = db.scalar(select(User).where(User.google_sub == info["sub"]))
    admins = {x.strip().lower() for x in os.getenv("ADMIN_EMAILS", "").split(",") if x.strip()}
    email = info["email"].lower()
    if not user:
        user = User(google_sub=info["sub"], email=email, name=info.get("name") or "ORIC user", avatar=info.get("picture"), is_admin=email in admins)
        db.add(user)
    else:
        user.email = email
        user.name = info.get("name") or user.name
        user.avatar = info.get("picture")
        user.is_admin = email in admins
    db.commit()
    db.refresh(user)
    refresh_credits(user, db)
    request.session.clear()
    request.session["user_id"] = user.id
    return RedirectResponse("/", status_code=303)

@app.post("/auth/logout")
def logout(request: Request):
    request.session.clear()
    return {"ok": True}

@app.get("/api/me")
def me(user: User = Depends(current_user)):
    return {"id": user.id, "name": user.name, "email": user.email, "avatar": user.avatar,
            "plan": user.plan, "credits": user.credits, "daily_credits": allowance(user.plan), "is_admin": user.is_admin}

@app.get("/api/status")
async def status(user: User = Depends(current_user)):
    base, model, key = llm_cfg()
    out = {
        "model": model, "llm": False, "model_ready": False, "comfy": False,
        "image_workflow": (ROOT / os.getenv("IMAGE_WORKFLOW", "workflows/image_workflow.json")).exists(),
        "video_workflow": (ROOT / os.getenv("VIDEO_WORKFLOW", "workflows/video_workflow.json")).exists(),
        "search": os.getenv("SEARCH_ENABLED", "true").lower() == "true",
    }
    async with httpx.AsyncClient(timeout=4) as c:
        try:
            r = await c.get(base + "/models", headers={"Authorization": f"Bearer {key}"} if key else {})
            out["llm"] = r.status_code < 500
            ids = [m.get("id") for m in r.json().get("data", [])] if r.status_code == 200 else []
            out["model_ready"] = out["llm"] and (not ids or model in ids or f"{model}:latest" in ids)
        except Exception:
            pass
        cu = os.getenv("COMFYUI_URL", "").rstrip("/")
        if cu:
            try:
                out["comfy"] = (await c.get(cu + "/system_stats")).status_code == 200
            except Exception:
                pass
    return out

@app.get("/api/conversations")
def conv_list(user: User = Depends(current_user), db: Session = Depends(db_session)):
    rows = db.scalars(select(Conversation).where(Conversation.user_id == user.id).order_by(desc(Conversation.updated_at)).limit(100)).all()
    return [{"id": c.id, "title": c.title, "updated_at": c.updated_at.isoformat()} for c in rows]

def own_conv(cid: int, user: User, db: Session) -> Conversation:
    c = db.get(Conversation, cid)
    if not c or c.user_id != user.id:
        raise HTTPException(404, "Suhbat topilmadi")
    return c

@app.get("/api/conversations/{cid}")
def conv_get(cid: int, user: User = Depends(current_user), db: Session = Depends(db_session)):
    own_conv(cid, user, db)
    rows = db.scalars(select(Msg).where(Msg.conv_id == cid).order_by(Msg.id)).all()
    return [{"role": m.role, "content": m.content} for m in rows]

@app.delete("/api/conversations/{cid}")
def conv_delete(cid: int, user: User = Depends(current_user), db: Session = Depends(db_session)):
    c = own_conv(cid, user, db)
    db.execute(delete(Msg).where(Msg.conv_id == cid))
    db.delete(c)
    db.commit()
    return {"ok": True}

class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=12000)
    conversation_id: Optional[int] = None
    conv_id: Optional[int] = None
    lang: Optional[str] = "uz"

@app.post("/api/chat/stream")
def chat_stream(payload: ChatIn, user: User = Depends(current_user), db: Session = Depends(db_session)):
    throttle(user, "chat", 30)
    spend(user, db, 1)
    cid_in = payload.conversation_id or payload.conv_id
    if cid_in:
        conv = own_conv(cid_in, user, db)
    else:
        conv = Conversation(user_id=user.id, title=" ".join(payload.message.split())[:60])
        db.add(conv)
        db.commit()
        db.refresh(conv)
    rows = db.scalars(select(Msg).where(Msg.conv_id == conv.id).order_by(Msg.id.desc()).limit(20)).all()
    messages = [{"role": m.role, "content": m.content} for m in reversed(rows)] + [{"role": "user", "content": payload.message}]
    cid, user_text = conv.id, payload.message

    def save(answer: str):
        with SessionLocal() as s:
            s.add(Msg(conv_id=cid, role="user", content=user_text))
            s.add(Msg(conv_id=cid, role="assistant", content=answer))
            c = s.get(Conversation, cid)
            if c:
                c.updated_at = utc_now()
            s.commit()

    return stream_response(sse_stream(messages, chat_system(payload.lang), save, {"conversation_id": cid}))

class TranslateIn(BaseModel):
    text: str = Field(min_length=1, max_length=10000)
    target: Optional[str] = None
    target_language: Optional[str] = None
    source: Optional[str] = None
    source_language: Optional[str] = None

@app.post("/api/translate")
async def translate(payload: TranslateIn, user: User = Depends(current_user)):
    throttle(user, "ai", 20)
    target = (payload.target or payload.target_language or "English").strip()
    source = (payload.source or payload.source_language or "").strip()
    src = f" from {source}" if source else ""
    answer = await llm(
        [{"role": "user", "content": f"Translate the text between <text> tags{src} into {target}.\n<text>\n{payload.text}\n</text>"}],
        system="You are a professional translator. Output only the translation: no quotes, notes or explanations. Preserve meaning, tone and formatting.",
        temperature=0.2,
    )
    return {"translated": answer, "translation": answer}

class WriteIn(BaseModel):
    type: Optional[str] = None
    kind: Optional[str] = None
    tone: str = Field(default="professional", max_length=40)
    length: str = Field(default="medium", max_length=20)
    brief: str = Field(min_length=2, max_length=6000)
    lang: Optional[str] = "uz"

def _write_prompt(p: WriteIn):
    system = "You are an expert professional writer. Output only the finished text, no preface. Write in the language of the brief."
    msg = f"Write a {p.type or p.kind or 'article'} in a {p.tone} tone, length: {p.length}.\nBrief: {p.brief}"
    return [{"role": "user", "content": msg}], system

@app.post("/api/write")
async def write_sync(payload: WriteIn, user: User = Depends(current_user)):
    throttle(user, "ai", 20)
    msgs, system = _write_prompt(payload)
    return {"text": await llm(msgs, system, temperature=0.7)}

@app.post("/api/write/stream")
async def write_stream(payload: WriteIn, user: User = Depends(current_user)):
    throttle(user, "ai", 20)
    msgs, system = _write_prompt(payload)
    return stream_response(sse_stream(msgs, system))

class SearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=300)
    lang: Optional[str] = "uz"

@app.post("/api/search")
async def search_post(payload: SearchIn, user: User = Depends(current_user)):
    throttle(user, "ai", 20)
    results = await web_search(payload.query)
    summary = ""
    if results:
        ctx = "\n\n".join(f"[{i+1}] {x['title']}\n{x['snippet']}\n{x['url']}" for i, x in enumerate(results))
        msg = f"Question: {payload.query}\n\nSearch results:\n{ctx}\n\nSummarize concisely in the language of the question using only these results. Cite like [1]."
        try:
            summary = await llm([{"role": "user", "content": msg}], "You are a careful research assistant.", temperature=0.3)
        except HTTPException:
            summary = ""
    return {"summary": summary, "results": results}

@app.get("/api/search")
async def search_get(q: str, user: User = Depends(current_user)):
    throttle(user, "ai", 20)
    return await web_search(q)

IMG_SIZES = {"1:1": (1024, 1024), "16:9": (1344, 768), "9:16": (768, 1344), "square": (1024, 1024), "wide": (1344, 768), "tall": (768, 1344)}

class MediaIn(BaseModel):
    prompt: str = Field(min_length=2, max_length=2000)
    negative_prompt: str = Field(default="", max_length=2000)
    aspect_ratio: str = "1:1"

@app.post("/api/image")
async def api_image(payload: MediaIn, user: User = Depends(current_user), db: Session = Depends(db_session)):
    throttle(user, "media", 6)
    spend(user, db, 5)
    w, h = IMG_SIZES.get(payload.aspect_ratio, (1024, 1024))
    vals = {
        "__PROMPT__": payload.prompt,
        "__NEGATIVE__": payload.negative_prompt or "blurry, low quality, deformed, watermark, text",
        "__SEED__": random.randint(1, 2**31),
        "__WIDTH__": w, "__HEIGHT__": h,
        "__CKPT__": os.getenv("COMFY_CHECKPOINT", "sd_xl_base_1.0.safetensors"),
    }
    pid = await comfy_generate(os.getenv("IMAGE_WORKFLOW", "workflows/image_workflow.json"), vals, "Rasm")
    return {"id": pid}

@app.post("/api/video")
async def api_video(payload: MediaIn, user: User = Depends(current_user), db: Session = Depends(db_session)):
    throttle(user, "media", 6)
    spend(user, db, 20)
    vals = {
        "__PROMPT__": payload.prompt,
        "__NEGATIVE__": payload.negative_prompt or "blurry, low quality, distorted",
        "__SEED__": random.randint(1, 2**31),
        "__CKPT__": os.getenv("COMFY_VIDEO_CHECKPOINT", "v1-5-pruned-emaonly.safetensors"),
    }
    pid = await comfy_generate(os.getenv("VIDEO_WORKFLOW", "workflows/video_workflow.json"), vals, "Video")
    return {"id": pid}

@app.get("/api/media/status/{pid}")
async def media_status(pid: str, user: User = Depends(current_user)):
    if not re.fullmatch(r"[0-9a-fA-F-]{8,64}", pid):
        raise HTTPException(400, "Noto'g'ri ID")
    base = os.getenv("COMFYUI_URL", "").rstrip("/")
    if not base:
        raise HTTPException(503, "COMFYUI_URL sozlanmagan.")
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.get(f"{base}/history/{pid}")
            r.raise_for_status()
    except Exception as e:
        raise HTTPException(503, f"ComfyUI javob bermadi [{type(e).__name__}]")
    h = r.json().get(pid)
    if not h:
        return {"status": "running"}
    st = h.get("status", {})
    if st.get("status_str") == "error":
        return {"status": "error", "detail": "Generatsiya xatosi."}
    files = []
    for node in h.get("outputs", {}).values():
        for key in ("images", "gifs", "videos"):
            for f in node.get(key, []):
                ext = f.get("filename", "").rsplit(".", 1)[-1].lower()
                kind = "video" if ext in ("mp4", "webm", "mov", "mkv") else "image"
                q = httpx.QueryParams({"filename": f["filename"], "subfolder": f.get("subfolder", ""), "type": f.get("type", "output")})
                files.append({"kind": kind, "url": f"/api/media/file?{q}"})
    if files:
        return {"status": "done", "files": files}
    return {"status": "error", "detail": "Natija topilmadi."} if st.get("completed") else {"status": "running"}

@app.get("/api/media/file")
async def media_file(filename: str, subfolder: str = "", type: str = "output", user: User = Depends(current_user)):
    if type not in ("output", "temp") or any(b in filename for b in ("/", "\\", "..")) or ".." in subfolder or subfolder.startswith(("/", "\\")):
        raise HTTPException(400, "Noto'g'ri fayl")
    base = os.getenv("COMFYUI_URL", "").rstrip("/")
    if not base:
        raise HTTPException(503, "COMFYUI_URL sozlanmagan.")
    try:
        async with httpx.AsyncClient(timeout=60) as c:
            r = await c.get(base + "/view", params={"filename": filename, "subfolder": subfolder, "type": type})
            r.raise_for_status()
    except Exception:
        raise HTTPException(404, "Fayl topilmadi")
    return Response(r.content, media_type=r.headers.get("content-type", "application/octet-stream"), headers={"Cache-Control": "private, max-age=3600"})

@app.get("/api/posts")
def list_posts(db: Session = Depends(db_session)):
    rows = db.scalars(select(CommunityPost).where(CommunityPost.hidden == False).order_by(desc(CommunityPost.id)).limit(100)).all()  # noqa: E712
    return [{"id": p.id, "author": p.author, "body": p.body, "created_at": p.created_at.isoformat()} for p in rows]

class PostIn(BaseModel):
    body: str = Field(min_length=2, max_length=3000)

@app.post("/api/posts")
def create_post(payload: PostIn, user: User = Depends(current_user), db: Session = Depends(db_session)):
    throttle(user, "post", 10)
    p = CommunityPost(user_id=user.id, author=user.name, body=payload.body)
    db.add(p)
    db.commit()
    db.refresh(p)
    return {"id": p.id, "author": p.author, "body": p.body}

class ReportCreateIn(BaseModel):
    post_id: int
    reason: str = Field(min_length=3, max_length=1000)

@app.post("/api/reports")
def create_report(payload: ReportCreateIn, user: User = Depends(current_user), db: Session = Depends(db_session)):
    throttle(user, "report", 10)
    if not db.get(CommunityPost, payload.post_id):
        raise HTTPException(404, "Post topilmadi")
    db.add(Report(post_id=payload.post_id, reporter_id=user.id, reason=payload.reason))
    db.commit()
    return {"ok": True}

@app.get("/api/admin/reports")
def admin_reports(admin: User = Depends(admin_user), db: Session = Depends(db_session)):
    rows = db.scalars(select(Report).order_by(desc(Report.id)).limit(200)).all()
    return [{"id": r.id, "post_id": r.post_id, "reason": r.reason, "status": r.status} for r in rows]

class ReportActionIn(BaseModel):
    id: int
    action: str = Field(pattern="^(hide|show|resolve)$")

@app.post("/api/admin/reports/action")
def report_action(payload: ReportActionIn, admin: User = Depends(admin_user), db: Session = Depends(db_session)):
    report = db.get(Report, payload.id)
    if not report:
        raise HTTPException(404, "Shikoyat topilmadi")
    if payload.action in ("hide", "show"):
        post = db.get(CommunityPost, report.post_id)
        if post:
            post.hidden = payload.action == "hide"
    report.status = "resolved" if payload.action == "resolve" else "reviewed"
    db.commit()
    return {"ok": True}

@app.post("/api/billing/checkout")
def checkout(plan: str = Form(...), user: User = Depends(current_user), db: Session = Depends(db_session)):
    try:
        import stripe
    except ImportError:
        raise HTTPException(503, "Stripe SDK o'rnatilmagan.")
    key = os.getenv("STRIPE_SECRET_KEY")
    price_id = {"pro_monthly": os.getenv("STRIPE_MONTHLY_PRICE_ID"), "pro_yearly": os.getenv("STRIPE_YEARLY_PRICE_ID")}.get(plan)
    success_url = os.getenv("STRIPE_SUCCESS_URL", "http://localhost:8000/?payment=success")
    cancel_url = os.getenv("STRIPE_CANCEL_URL", "http://localhost:8000/?payment=cancel")
    if not key or not price_id:
        raise HTTPException(503, "To'lov provayderi hali sozlanmagan.")
    stripe.api_key = key
    try:
        session = stripe.checkout.Session.create(
            mode="subscription", line_items=[{"price": price_id, "quantity": 1}],
            success_url=success_url, cancel_url=cancel_url,
            client_reference_id=str(user.id), customer_email=user.email,
            metadata={"user_id": str(user.id), "plan": plan},
        )
        db.add(Payment(user_id=user.id, provider_session=session.id, plan=plan))
        db.commit()
        return {"checkout_url": session.url}
    except Exception as e:
        raise HTTPException(502, f"To'lov oynasini yaratib bo'lmadi: {type(e).__name__}.")

@app.post("/api/billing/webhook")
async def stripe_webhook(request: Request, db: Session = Depends(db_session)):
    try:
        import stripe
    except ImportError:
        raise HTTPException(503, "Stripe SDK o'rnatilmagan.")
    wh_secret = os.getenv("STRIPE_WEBHOOK_SECRET")
    if not wh_secret:
        raise HTTPException(503, "STRIPE_WEBHOOK_SECRET sozlanmagan.")
    try:
        event = stripe.Webhook.construct_event(await request.body(), request.headers.get("stripe-signature", ""), wh_secret)
    except Exception:
        raise HTTPException(400, "Webhook imzosi noto'g'ri.")
    obj = event["data"]["object"]
    if event["type"] == "checkout.session.completed":
        pay = db.scalar(select(Payment).where(Payment.provider_session == obj["id"]))
        if pay and pay.status != "paid":
            pay.status = "paid"
            u = db.get(User, pay.user_id)
            if u:
                u.stripe_customer_id = obj.get("customer") or u.stripe_customer_id
                u.plan = pay.plan
                u.credits = allowance(pay.plan)
                u.credit_date = datetime.now(TZ).date()
        db.commit()
    elif event["type"] == "customer.subscription.deleted":
        cust = obj.get("customer")
        u = db.scalar(select(User).where(User.stripe_customer_id == cust)) if cust else None
        if u:
            u.plan = "free"
            u.credits = min(u.credits, allowance("free"))
            db.commit()
    return {"ok": True}
