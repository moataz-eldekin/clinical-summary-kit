# Visit Summary app

The Next.js app for the [Clinical Summary Kit](../README.md).

## Setup

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000. Without a Sully key the app runs in **demo mode**: the 8 sample visits replay a recorded live run, and nothing is sent.

| Variable | What it does |
|---|---|
| `SULLY_ACCOUNT_ID`, `SULLY_API_KEY` | Your Sully API credentials from [dashboard.api.sully.ai](https://dashboard.api.sully.ai). Leave the key empty for demo mode. |
| `SULLY_API_BASE_URL` | `https://api.sully.ai` |
| `SESSION_SECRET` | Signs the staff session cookie. Use `openssl rand -hex 32`. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The admin account created on first run. |

The clinic name and phone numbers printed on the patient copy are in [`config/clinic.json`](config/clinic.json).

## Logins

| Role | Default login | Can do |
|---|---|---|
| Admin | `admin@example.com` / `change-me` | Manage provider accounts, view every visit (read only) |
| Provider | `dr.rivera@example.com` / `change-me` | Add visits, write, edit and approve summaries, open the patient copy |

Change both passwords before anyone else can reach the app.

## Where things are

| Path | What it is |
|---|---|
| `lib/extract.ts` | Step 2: the Text to JSON schema and the numbered, checked facts |
| `lib/summary.ts` | Step 3: the M1 system prompt, the request and the sentence validation |
| `lib/checks.ts` | Step 4: the plain-code checks (coverage, numbers both ways, medicines, reading level, language, plain words, promises) |
| `lib/readability.ts` | Flesch-Kincaid (English) and Crawford (Spanish) grade levels |
| `lib/safety.ts` | Fixed app text: section titles, 911, clinic phone, the 988 line and its keyword check |
| `lib/pipeline.ts` | The run: facts, write, check, one rewrite, save |
| `lib/demo.ts`, `lib/samples.ts` | Demo mode and the sample visits |
| `app/(staff)/visits/[id]` | Review screen; `app/(copy)/copy/[id]` is the patient copy |
| `test-data/visits/` | 8 synthetic visit notes with what each summary must and must not say |
| `scripts/eval.py` | The live eval (needs keys and a running app) |

## Eval

```bash
npm run dev                      # in one terminal, with your keys in .env.local
python3 scripts/eval.py          # all 8 visits; --only 01,05 for some; --record-demo to save demo runs
```

It needs Python 3 with `certifi` (`pip install certifi`). Results go to `eval/RESULTS.md`.
