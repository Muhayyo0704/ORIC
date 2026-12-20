import os, json, uuid, asyncio, hmac, hashlib
from datetime import datetime, date, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, Request, HTTPException, Depends, UploadFile, File, Form
from fastapi.responses import HTMLResponse, RedirectResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import create_engine, String, Integer, DateTime, Date, ForeignKey, Text, Boolean, select, desc
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker, Session
from starlette.middleware.sessions import SessionMiddleware
from authlib.integrations.starlette_client import OAuth

APP_NAME = "ORIC.AI"
TZ = ZoneInfo("Asia/Tashkent")
ROOT = Path(__file__).resolve().parent
UPLOAD_DIR = ROOT / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./oric.db")
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)
connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

class Base(DeclarativeBase): pass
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
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class ChatMessage(Base):
    __tablename__ = "chat_messages"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    role: Mapped[str] = mapped_column(String(20))
    content: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class CommunityPost(Base):
    __tablename__ = "community_posts"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    author: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    hidden: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Report(Base):
    __tablename__ = "reports"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_id: Mapped[int] = mapped_column(ForeignKey("community_posts.id"), index=True)
    reporter_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    reason: Mapped[str] = mapped_column(String(1000))
    status: Mapped[str] = mapped_column(String(30), default="open")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Payment(Base):
    __tablename__ = "payments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    provider_session: Mapped[str] = mapped_column(String(255), unique=True)
    plan: Mapped[str] = mapped_column(String(30))
    status: Mapped[str] = mapped_column(String(30), default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

Base.metadata.create_all(engine)

def db_session():
    db = SessionLocal()
    try: yield db
    finally: db.close()

app = FastAPI(title=APP_NAME, version="0.6.0")
secret = os.getenv("SESSION_SECRET", "")
if len(secret) < 32 and os.getenv("APP_ENV") == "production":
    raise RuntimeError("SESSION_SECRET kamida 32 belgidan iborat bo'lishi kerak.")
app.add_middleware(SessionMiddleware, secret_key=secret or "local-development-only-change-me-please-32chars", same_site="lax", https_only=os.getenv("COOKIE_SECURE", "false").lower() == "true")
app.mount("/static", StaticFiles(directory=str(ROOT / "static")), name="static")
oauth = OAuth()
if os.getenv("GOOGLE_CLIENT_ID") and os.getenv("GOOGLE_CLIENT_SECRET"):
    oauth.register(name="google", client_id=os.getenv("GOOGLE_CLIENT_ID"), client_secret=os.getenv("GOOGLE_CLIENT_SECRET"), server_metadata_url="https://accounts.google.com/.well-known/openid-configuration", client_kwargs={"scope": "openid email profile"})

def allowance(plan: str) -> int:
    return {"free": 50, "pro_monthly": 500, "pro_yearly": 1000}.get(plan, 50)

def refresh_credits(user: User, db: Session):
    today = datetime.now(TZ).date()
    if user.credit_date != today:
        user.credits = allowance(user.plan)
        user.credit_date = today
        db.commit()

def current_user(request: Request, db: Session = Depends(db_session)) -> User:
    uid = request.session.get("user_id")
    if not uid: raise HTTPException(401, "Avval Google akkauntingiz orqali kiring.")
    user = db.get(User, uid)
    if not user: request.session.clear(); raise HTTPException(401, "Sessiya tugagan. Qayta kiring.")
    refresh_credits(user, db)
    return user

def admin_user(user: User = Depends(current_user)) -> User:
    if not user.is_admin: raise HTTPException(403, "Bu bo'lim faqat moderatorlar uchun.")
    return user

def spend(user: User, db: Session, cost: int):
    refresh_credits(user, db)
    if user.credits < cost: raise HTTPException(402, f"Kredit yetarli emas. Kerak: {cost}, mavjud: {user.credits}.")
    user.credits -= cost
    db.commit()

async def ollama(messages: list[dict]) -> str:
    base = os.getenv("OLLAMA_URL", "").rstrip("/")
    if not base: raise HTTPException(503, "OLLAMA_URL sozlanmagan.")
    model = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
    try:
        async with httpx.AsyncClient(timeout=float(os.getenv("OLLAMA_TIMEOUT", "180"))) as client:
            r = await client.post(base + "/api/chat", json={"model": model, "stream": False, "messages": messages})
            r.raise_for_status()
            answer = r.json().get("message", {}).get("content", "").strip()
            if not answer: raise ValueError("Bo'sh javob")
            return answer
    except HTTPException: raise
    except Exception as e:
        raise HTTPException(503, f"AI model serveriga ulanib bo'lmadi: {type(e).__name__}. OLLAMA_URL va model serverini tekshiring.")

async def comfy_generate(prompt: str, workflow_path: str, kind: str):
    base = os.getenv("COMFYUI_URL", "").rstrip("/")
    if not base: raise HTTPException(503, "COMFYUI_URL sozlanmagan. GPU serverdagi ComfyUI manzilini kiriting.")
    path = ROOT / workflow_path
    if not path.exists(): raise HTTPException(503, f"{kind} workflow topilmadi: {workflow_path}. workflows/README_UZ.txt ni o'qing.")
    try:
        workflow = json.loads(path.read_text(encoding="utf-8"))
        raw = json.dumps(workflow, ensure_ascii=False).replace("__PROMPT__", prompt)
        workflow = json.loads(raw)
        async with httpx.AsyncClient(timeout=45) as client:
            r = await client.post(base + "/prompt", json={"prompt": workflow, "client_id": str(uuid.uuid4())})
            r.raise_for_status()
            return r.json()
    except HTTPException: raise
    except Exception as e:
        raise HTTPException(502, f"ComfyUI so'rovi bajarilmadi: {type(e).__name__}.")

@app.get("/", response_class=HTMLResponse)
def home():
    return (ROOT / "static" / "index.html").read_text(encoding="utf-8")

@app.get("/health")
def health(): return {"status": "ok", "app": APP_NAME, "version": "0.6.0"}

@app.get("/auth/google")
async def google_login(request: Request):
    if not (os.getenv("GOOGLE_CLIENT_ID") and os.getenv("GOOGLE_CLIENT_SECRET")): raise HTTPException(503, "Google OAuth kalitlari sozlanmagan.")
    return await oauth.google.authorize_redirect(request, os.getenv("GOOGLE_REDIRECT_URI", str(request.url_for("google_callback"))))

@app.get("/auth/callback", name="google_callback")
async def google_callback(request: Request, db: Session = Depends(db_session)):
    token = await oauth.google.authorize_access_token(request)
    info = token.get("userinfo") or await oauth.google.parse_id_token(request, token)
    if not info or not info.get("email") or not info.get("email_verified"):
        raise HTTPException(403, "Tasdiqlangan Google email talab qilinadi.")
    user = db.scalar(select(User).where(User.google_sub == info["sub"]))
    admins = {x.strip().lower() for x in os.getenv("ADMIN_EMAILS", "").split(",") if x.strip()}
    if not user:
        user = User(google_sub=info["sub"], email=info["email"].lower(), name=info.get("name") or "ORIC user", avatar=info.get("picture"), is_admin=info["email"].lower() in admins)
        db.add(user)
    else:
        user.email = info["email"].lower(); user.name = info.get("name") or user.name; user.avatar = info.get("picture")
        user.is_admin = user.email in admins
    db.commit(); db.refresh(user); refresh_credits(user, db)
    request.session.clear(); request.session["user_id"] = user.id
    return RedirectResponse("/", status_code=303)

@app.post("/auth/logout")
def logout(request: Request): request.session.clear(); return {"ok": True}

@app.get("/api/me")
def me(user: User = Depends(current_user)):
    return {"id": user.id, "name": user.name, "email": user.email, "avatar": user.avatar, "plan": user.plan, "credits": user.credits, "daily_credits": allowance(user.plan), "is_admin": user.is_admin}

@app.get("/api/history")
def history(user: User = Depends(current_user), db: Session = Depends(db_session)):
    rows = db.scalars(select(ChatMessage).where(ChatMessage.user_id == user.id).order_by(ChatMessage.id.desc()).limit(100)).all()
    return [{"role": x.role, "content": x.content, "created_at": x.created_at.isoformat()} for x in reversed(rows)]

class ChatIn(BaseModel): message: str = Field(min_length=1, max_length=12000)
@app.post("/api/chat")
async def chat(payload: ChatIn, user: User = Depends(current_user), db: Session = Depends(db_session)):
    rows = db.scalars(select(ChatMessage).where(ChatMessage.user_id == user.id).order_by(ChatMessage.id.desc()).limit(12)).all()
    messages = [{"role": "system", "content": "Siz ORIC.AI yordamchisisiz. Foydalanuvchiga uning tilida aniq, foydali va xavfsiz javob bering."}]
    for row in reversed(rows): messages.append({"role": row.role, "content": row.content})
    messages.append({"role": "user", "content": payload.message})
    answer = await ollama(messages)
    db.add(ChatMessage(user_id=user.id, role="user", content=payload.message))
    db.add(ChatMessage(user_id=user.id, role="assistant", content=answer)); db.commit()
    return {"answer": answer, "credits": user.credits}

@app.delete("/api/history")
def clear_history(user: User = Depends(current_user), db: Session = Depends(db_session)):
    db.query(ChatMessage).filter(ChatMessage.user_id == user.id).delete(); db.commit(); return {"ok": True}

class TranslateIn(BaseModel):
    text: str = Field(min_length=1, max_length=10000)
    target_language: str = Field(min_length=2, max_length=60)
@app.post("/api/translate")
async def translate(payload: TranslateIn, user: User = Depends(current_user)):
    answer = await ollama([{"role":"system","content":"Siz professional tarjimonsiz. Matnni ma'nosini saqlagan holda so'ralgan tilga tarjima qiling. Faqat tarjimani qaytaring."},{"role":"user","content":f"Target language: {payload.target_language}\nText:\n{payload.text}"}])
    return {"translation": answer}

@app.get("/api/search")
async def search(q: str, user: User = Depends(current_user)):
    if os.getenv("SEARCH_ENABLED", "true").lower() != "true": raise HTTPException(503, "Qidiruv o'chirilgan.")
    try:
        from ddgs import DDGS
        results = await asyncio.to_thread(lambda: list(DDGS().text(q, max_results=8)))
        return [{"title":x.get("title"),"url":x.get("href"),"snippet":x.get("body")} for x in results]
    except Exception as e: raise HTTPException(502, f"Qidiruv vaqtincha ishlamadi: {type(e).__name__}.")

@app.post("/api/media/image")
async def generate_image(prompt: str = Form(...), user: User = Depends(current_user), db: Session = Depends(db_session)):
    cost = 10
    spend(user, db, cost)
    try:
        result = await comfy_generate(prompt, os.getenv("IMAGE_WORKFLOW","workflows/image_workflow.json"), "Rasm")
        return {"status":"queued","cost":cost,"credits":user.credits,"comfyui":result}
    except Exception:
        user.credits += cost; db.commit()
        raise

@app.post("/api/media/video")
async def generate_video(prompt: str = Form(...), user: User = Depends(current_user), db: Session = Depends(db_session)):
    cost = 150
    spend(user, db, cost)
    try:
        result = await comfy_generate(prompt, os.getenv("VIDEO_WORKFLOW","workflows/video_workflow.json"), "Video")
        return {"status":"queued","cost":cost,"credits":user.credits,"comfyui":result}
    except Exception:
        user.credits += cost; db.commit()
        raise

@app.get("/api/community")
def community(db: Session = Depends(db_session)):
    rows = db.scalars(select(CommunityPost).where(CommunityPost.hidden == False).order_by(desc(CommunityPost.id)).limit(100)).all()
    return [{"id":p.id,"author":p.author,"body":p.body,"created_at":p.created_at.isoformat()} for p in rows]
class PostIn(BaseModel): body: str = Field(min_length=2, max_length=3000)
@app.post("/api/community")
def add_post(payload: PostIn, user: User = Depends(current_user), db: Session = Depends(db_session)):
    p=CommunityPost(user_id=user.id,author=user.name,body=payload.body); db.add(p); db.commit(); db.refresh(p)
    return {"id":p.id,"author":p.author,"body":p.body}
class ReportIn(BaseModel): reason: str = Field(min_length=3,max_length=1000)
@app.post("/api/community/{post_id}/report")
def report_post(post_id:int,payload:ReportIn,user:User=Depends(current_user),db:Session=Depends(db_session)):
    if not db.get(CommunityPost,post_id): raise HTTPException(404,"Post topilmadi")
    db.add(Report(post_id=post_id,reporter_id=user.id,reason=payload.reason)); db.commit()
    return {"ok":True,"message":"Shikoyat moderatorga yuborildi."}

@app.get("/api/admin/reports")
def admin_reports(admin:User=Depends(admin_user),db:Session=Depends(db_session)):
    rows=db.scalars(select(Report).order_by(desc(Report.id)).limit(200)).all()
    return [{"id":r.id,"post_id":r.post_id,"reason":r.reason,"status":r.status} for r in rows]
class ModerateIn(BaseModel): action: str = Field(pattern="^(hide|show|resolve)$")
@app.post("/api/admin/reports/{report_id}")
def moderate(report_id:int,payload:ModerateIn,admin:User=Depends(admin_user),db:Session=Depends(db_session)):
    report=db.get(Report,report_id)
    if not report: raise HTTPException(404,"Shikoyat topilmadi")
    if payload.action in ("hide","show"):
        post=db.get(CommunityPost,report.post_id)
        if post: post.hidden = payload.action=="hide"
    report.status="resolved" if payload.action=="resolve" else "reviewed"
    db.commit(); return {"ok":True}

@app.get("/api/plans")
def plans():
    return [{"id":"free","price":"$0","daily_credits":50},{"id":"pro_monthly","price":"$3.99/oy","daily_credits":500},{"id":"pro_yearly","price":"$39.99/yil","daily_credits":1000}]

@app.post("/api/billing/checkout")
def checkout(plan:str=Form(...),user:User=Depends(current_user),db:Session=Depends(db_session)):
    try: import stripe
    except ImportError: raise HTTPException(503,"Stripe SDK o'rnatilmagan.")
    key=os.getenv("STRIPE_SECRET_KEY")
    price_id={"pro_monthly":os.getenv("STRIPE_MONTHLY_PRICE_ID"),"pro_yearly":os.getenv("STRIPE_YEARLY_PRICE_ID")}.get(plan)
    if not key or not price_id: raise HTTPException(503,"To'lov provayderi hali sozlanmagan.")
    stripe.api_key=key
    try:
        session=stripe.checkout.Session.create(mode="subscription",line_items=[{"price":price_id,"quantity":1}],success_url=os.getenv("STRIPE_SUCCESS_URL"),cancel_url=os.getenv("STRIPE_CANCEL_URL"),client_reference_id=str(user.id),customer_email=user.email,metadata={"user_id":str(user.id),"plan":plan})
        db.add(Payment(user_id=user.id,provider_session=session.id,plan=plan)); db.commit()
        return {"checkout_url":session.url}
    except Exception as e: raise HTTPException(502,f"To'lov oynasini yaratib bo'lmadi: {type(e).__name__}.")

@app.post("/api/billing/webhook")
async def stripe_webhook(request:Request,db:Session=Depends(db_session)):
    try: import stripe
    except ImportError: raise HTTPException(503,"Stripe SDK yo'q.")
    payload=await request.body(); sig=request.headers.get("stripe-signature",""); secret=os.getenv("STRIPE_WEBHOOK_SECRET")
    if not secret: raise HTTPException(503,"Webhook secret sozlanmagan.")
    try: event=stripe.Webhook.construct_event(payload,sig,secret)
    except Exception: raise HTTPException(400,"Webhook imzosi noto'g'ri.")
    if event["type"]=="checkout.session.completed":
        obj=event["data"]["object"]; payment=db.scalar(select(Payment).where(Payment.provider_session==obj["id"]))
        if payment and payment.status!="paid":
            user=db.get(User,payment.user_id); user.plan=payment.plan; user.credits=allowance(user.plan); user.credit_date=datetime.now(TZ).date()
            payment.status="paid"; db.commit()
    return {"received":True}
