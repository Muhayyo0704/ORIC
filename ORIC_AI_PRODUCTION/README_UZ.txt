ORIC.AI 0.6.0 — ISHLAYDIGAN BACKEND + WEB MVP
================================================

Bu versiyada haqiqiy server endpointlari mavjud: Google OAuth, Ollama chat,
kunlik kreditlar, tarjima, internet qidiruvi, ComfyUI media navbatlari,
hamjamiyat, shikoyatlar/moderator API va Stripe Checkout/webhook adapteri.

MUHIM CHEKLOV
Kodning o'zi tashqi xizmatlarning hisobini ochmaydi. Haqiqiy ishlashi uchun
Google OAuth, Ollama model serveri, ComfyUI GPU serveri va to'lov provayderi
hisoblari/kalitlari kerak. Ular sozlanmaguncha tegishli funksiya xatolik bilan
sozlama talab qiladi; soxta natija ko'rsatmaydi.

WINDOWS'DA ISHGA TUSHIRISH
1. ZIP'ni papkaga chiqaring.
2. Python 3.11 o'rnating.
3. start_windows.bat faylini ishga tushiring.
4. .env faylini ochib SESSION_SECRET uchun uzun tasodifiy kalit yozing.
5. uvicorn app:app --reload --port 8000 buyrug'i bilan serverni ishga tushiring.
6. http://127.0.0.1:8000 manzilini oching.
7. API hujjatlari: http://127.0.0.1:8000/docs

GOOGLE LOGIN
Google Cloud Console'da OAuth Client ID (Web application) yarating.
Authorized redirect URI:
http://localhost:8000/auth/callback
Render'da esa:
https://SIZNING-DOMENINGIZ/auth/callback
GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET va GOOGLE_REDIRECT_URI ni .env/Render
Environment'ga kiriting. Kalitlarni hech qachon frontendga yozmang.

AI CHAT VA TARJIMA
Ollama'ni GPU yoki yetarli RAM'li serverga o'rnating, masalan:
ollama pull qwen2.5:7b
ollama serve
OLLAMA_URL va OLLAMA_MODEL ni sozlang. Render web xizmati Ollama serverining
o'rnini bosmaydi; alohida GPU server yoki hosting kerak.

RASMLAR VA VIDEO
ComfyUI'ni GPU serverga o'rnating. API formatida workflow eksport qiling va
workflows/README_UZ.txt ko'rsatmasiga muvofiq JSON fayllarni joylang.
Workflow ichida prompt joyini __PROMPT__ bilan almashtiring.
Rasm 10 kredit, video 150 kredit. Workflow yuborilmasa kredit qaytariladi.
ComfyUI job ID qaytaradi; natijani olish uchun workflow/output node'lari va
natija fayllarini yetkazish endpointini keyingi integratsiyada moslash kerak.
Bu ZIP ichida tayyor model og'irliklari yo'q.

GOOGLE PAY / TO'LOV
Checkout Stripe adapteri orqali. Google Pay Stripe Checkout'da faqat Stripe
hisobingiz, mamlakatingiz, domeningiz va wallet sozlamalari mos bo'lsa ko'rinadi.
Stripe merchant hisobingizni O'zbekistonda ochish mumkinligini va Google Pay
qo'llab-quvvatlanishini Stripe/mahalliy acquirer bilan tekshiring. Agar mavjud
bo'lmasa, mos litsenziyali mahalliy acquirer kerak bo'ladi. Kodda karta raqami
saqlanmaydi. STRIPE_* sozlamalarini to'ldiring va webhook manzilini:
https://SIZNING-DOMENINGIZ/api/billing/webhook
qilib sozlang. Stripe'da checkout.session.completed eventini yoqing.
Mahsulot narxlari Stripe Dashboard'dagi price ID'larga bog'lanadi.

MODERATOR
ADMIN_EMAILS ga moderator Google email'larini vergul bilan yozing.
Moderator Google orqali kirgach /docs ichida /api/admin/reports endpointlari
orqali shikoyatlarni ko'rishi va postni yashirishi/ochishi mumkin.

KREDITLAR
FREE: 50/kun; PRO Monthly: 500/kun; PRO Yearly: 1000/kun.
Asia/Tashkent bo'yicha kun almashganda limit yangilanadi. Chat va tarjima
kredit olmaydi; rasm 10, video 150 kredit. Narxlar GPU sarfi bilan sinovdan
o'tkazilishi kerak. Obuna bekor qilinishi, refund va subscription.updated/
deleted webhooklari productiondan oldin qo'shilishi shart.

DEPLOY
Render'da Blueprint orqali render.yaml ni deploy qiling. Environment qiymatlarini
to'ldiring. Doimiy uploads va media natijalari uchun object storage (S3-compatible)
qo'shing. Database backup, rate limiting, CAPTCHA/abuse controls, privacy policy,
terms, account deletion, logging, monitoring va security audit talab qilinadi.

Bu kod ishlab turadigan MVP backendidir, lekin "barcha tashqi xizmatlar tayyor"
degan ma'noni bermaydi. API kalitlari, GPU serverlari, merchant onboarding,
workflow JSON va real domen sozlamalarisiz ular ishga tushmaydi.
