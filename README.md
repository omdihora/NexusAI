# Nexus AI — Multi-Model AI Agent Platform

Nexus AI is a full-stack React + Django REST Framework AI platform combining multi-model chat, autonomous step-based agents, Model Arena side-by-side comparison, Research synthesis, Knowledge Base RAG, a Prompt Library, and passwordless WebAuthn passkeys.

## Development URLs
- **Frontend:** http://localhost:5173
- **Backend API:** http://localhost:8000
- **Django Admin:** http://localhost:8000/admin/
- **OpenAPI / Swagger UI:** http://localhost:8000/api/docs/

## Quick Start (Windows PowerShell)

### Automated Setup
```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1
powershell -ExecutionPolicy Bypass -File start.ps1
```

### Manual PowerShell Commands
```powershell
# 1. Backend setup
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe manage.py runserver 8000

# 2. Frontend setup (in a second PowerShell window)
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` (use `localhost`, not `127.0.0.1`, so session cookies, CORS, and WebAuthn match).

## Configuration (`backend/.env`)

### 1. Local SQLite vs Supabase PostgreSQL
- **Local Development (Default):** Leave `DATABASE_URL` empty/commented. Django automatically uses `backend/db.sqlite3`.
- **Supabase PostgreSQL (Optional Cloud DB):**
  1. Create a free project at https://supabase.com/dashboard.
  2. Open **Connect** -> **Session pooler** and copy the PostgreSQL URI.
  3. Replace `[YOUR-PASSWORD]` with your database password (URL-encode special characters).
  4. Append `?sslmode=require` and set `DATABASE_URL=...` in `backend/.env`.
  5. Run `.\.venv\Scripts\python.exe manage.py migrate`.
  6. **Security:** Django handles all authentication (do not use Supabase Auth). In Supabase Dashboard -> **API Settings**, disable unnecessary Data API exposure on private Django tables or restrict `anon`/`authenticated` grants.

### 2. Email OTP Verification & Password Reset (Gmail SMTP)
- By default, `EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend` prints 6-digit OTPs and reset codes in the Django terminal.
- For real email delivery:
  1. Enable 2-Step Verification at https://myaccount.google.com/security.
  2. Generate an App Password at https://myaccount.google.com/apppasswords.
  3. Uncomment `EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend` in `backend/.env` and set `EMAIL_HOST_USER` and `EMAIL_HOST_PASSWORD`.

### 3. Google OAuth Sign-In
1. Create a Web Application OAuth 2.0 Client ID at https://console.cloud.google.com/apis/credentials.
2. Add `http://localhost:5173` to **Authorized JavaScript origins**.
3. Set `GOOGLE_CLIENT_ID=...` in `backend/.env` and restart Django.

### 4. Strict Zero-Cost AI Providers
- **OpenRouter:** Get a free API key at https://openrouter.ai/keys and set `OPENROUTER_API_KEY`. Only `openrouter/free` and zero-cost models (`prompt="0"`, `completion="0"`) are queried.
- **Groq:** Get a key at https://console.groq.com/keys, set `GROQ_API_KEY`, and set `CONFIRM_GROQ_FREE=true` only after verifying your free-tier eligibility.
- **Google Gemini:** Get a key at https://aistudio.google.com/api-keys, set `GEMINI_API_KEY`, and set `CONFIRM_GEMINI_FREE=true` only after verifying free-tier usage (never enable billing).
- **SambaNova Cloud:** Set `SAMBANOVA_API_KEY` and `CONFIRM_SAMBANOVA_FREE=true` after confirming free developer tier eligibility.
- **NVIDIA NIM:** Set `NVIDIA_API_KEY` and `CONFIRM_NVIDIA_FREE=true` after confirming free developer credit/tier eligibility.
- **Ollama (Local):** Install Ollama and run `ollama serve`; Nexus AI auto-detects local models at `OLLAMA_BASE_URL` (`http://localhost:11434`).
- Paid fallback is permanently disabled.

### 5. Biometric Passkeys (WebAuthn / FIDO2)
- Sign in with email & password, open **Settings -> Security**, confirm your password, and register a device passkey (Windows Hello, Face ID, Touch ID, fingerprint, or PIN).
- Experimental webcam DeepFace recognition is intentionally not enabled.

## Production Deployment Guide (Vercel + Render + Supabase)
- **Database:** Supabase PostgreSQL via `DATABASE_URL=...sslmode=require`.
- **Backend (Render Web Service):**
  - Build command: `pip install -r requirements.txt && python manage.py collectstatic --noinput && python manage.py migrate`
  - Start command: `gunicorn nexus.wsgi:application` (add `gunicorn` when deploying) or `python manage.py runserver 0.0.0.0:$PORT` for quick staging.
  - Environment variables: `DEBUG=false`, `SECRET_KEY=<random-64-char>`, `ALLOWED_HOSTS=<your-backend-domain>`, `FRONTEND_URL=https://<your-vercel-domain>`, `CORS_ALLOWED_ORIGINS=https://<your-vercel-domain>`, `CSRF_TRUSTED_ORIGINS=https://<your-vercel-domain>`, `WEBAUTHN_RP_ID=<your-vercel-domain>`, `WEBAUTHN_ORIGIN=https://<your-vercel-domain>`, `DATABASE_URL=...`.
- **Frontend (Vercel):**
  - Root directory: `frontend`, Build command: `npm run build`, Output directory: `dist`.
  - Configure rewrite `/api/(.*)` -> `https://<your-backend-domain>/api/$1` (or set API proxy) and update Google OAuth authorized origins to your HTTPS Vercel domain.
