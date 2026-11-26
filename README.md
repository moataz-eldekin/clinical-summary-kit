# Clinical Summary Kit

An open-source after-visit summary app built on the [Sully API](https://sully.ai/api). A clinician pastes a visit note and picks the language (English or Spanish), the reading level (grade 5, 6 or 8) and who it is for. [Sully Text to JSON](https://docs.sully.ai/text-to-json.md) pulls out what the patient must not miss, [Sully M1](https://docs.sully.ai/sully-m1.md) writes the summary in plain words, plain code checks every sentence against the note, and the clinician approves it before the patient gets a copy.

<p>
  <img src="docs/screenshots/review.png" alt="The review screen: checks passed, the patient summary with fact chips, and the visit note with the cited words highlighted" width="820">
</p>

## What it does

1. **Load the note.** Paste it, upload a .txt or .md file, or pick one of 8 sample visits.
2. **Pull out what the patient must not miss.** Text to JSON returns the diagnosis and results, every medicine (new, stopped, changed or continued, with dose, how often, how long and any daily limit), tests, referrals, follow-up, home care and warning signs. Each fact carries the words it came from.
3. **Write the summary.** M1 writes from the facts only, never the raw note, in the chosen language and at the chosen reading level, for the patient or for a parent. Every sentence lists the facts it states.
4. **Check it.** Plain code checks that nothing is left out, every number matches the note both ways, each medicine is named with its dose and a plain "stop", "start" or "change", the reading level is at or under the target, the language is right, there is no shorthand and no promise. If anything fails, M1 gets one rewrite with the exact problems. If it still fails, the summary goes to the clinician as "Needs review".
5. **Review and approve.** The summary sits next to the note. Click any fact chip to see its words highlighted in the note. Edit a sentence and the checks run again. Nothing reaches the patient until the clinician approves.
6. **Give it to the patient.** A print-ready copy in the patient's language. The 911 line, the clinic's phone and, when the note mentions mood or self-harm, the 988 line are fixed app text, never model output.

**Built to be trusted.** Sentences that state no fact from the note are removed. Numbers are checked against the note in both directions, so "5 lb in a week" cannot quietly drop out. The reading level is measured by formula, not asked of the model. Instructions written inside a note never reach M1, because M1 only sees the facts. The app never sends anything.

**Built for developers.** Every Sully request is logged with latency, request ID, token usage and a copyable curl. Demo mode runs without keys.

<p>
  <img src="docs/screenshots/patient-copy-spanish.png" alt="The approved patient copy in Spanish" width="400">
  <img src="docs/screenshots/patient-copy.png" alt="An approved patient copy in English, with the abbreviations explained" width="400">
</p>

## Two ways to use it

**1. Run this app**

```bash
git clone https://github.com/moataz-eldekin/clinical-summary-kit
cd clinical-summary-kit/app
cp .env.example .env.local   # add your Sully keys, or leave empty for demo mode
npm install
npm run dev
```

Open http://localhost:3000, log in as `dr.rivera@example.com` / `change-me`, click **New summary** and load a sample. Change the default passwords first.

**2. Build it yourself with one prompt**

[`BUILD_PROMPT.md`](BUILD_PROMPT.md) is a single prompt for an AI coding agent (Claude Code, Cursor, Codex) that rebuilds this app from an empty folder, including the sample visits and the eval it must pass.

## How one summary is made

| Step | What runs | Where |
|---|---|---|
| Facts | **Sully Text to JSON** (`POST /v1/utils/text-to-json`): reason, findings, medicines, tests, referrals, follow-up, home care, warning signs, each with a quote. Cached by the note, so a new language or reading level costs only M1. | [`app/lib/extract.ts`](app/lib/extract.ts) |
| Write | **Sully M1** (`POST /openai/v1/chat/completions`, JSON output): sentences in 7 sections, each citing fact ids | [`app/lib/summary.ts`](app/lib/summary.ts) |
| Check | Plain code: coverage, numbers both ways, medicines, reading level, language, plain words, promises | [`app/lib/checks.ts`](app/lib/checks.ts), [`app/lib/readability.ts`](app/lib/readability.ts) |
| Rewrite | **Sully M1** once more with the exact problems, only if a check fails | [`app/lib/pipeline.ts`](app/lib/pipeline.ts) |
| Approve and print | The clinician's sign-off, then the patient copy with fixed safety text | [`app/lib/safety.ts`](app/lib/safety.ts) |

## Tested on eight synthetic visits

[`app/test-data/visits/`](app/test-data/visits/) has eight visit notes written for this kit, each with what the summary must and must not say:

| Visit | The trap |
|---|---|
| Diabetes, English grade 6 | Metformin goes from 500 mg to 1000 mg; the old dose appears twice in the note |
| Blood pressure, Spanish grade 6 | Hydrochlorothiazide stops and amlodipine starts; the stop must be plain in Spanish |
| Child's ear infection, for a parent | Amoxicillin is 400 mg/5 mL, given as 6 mL: the summary must not say 400 or 6 mg |
| Heart failure discharge | Furosemide doubles; "3 lb in 2 days or 5 lb in a week" must survive exactly |
| Depression follow-up, no sex recorded | Sertraline goes up; the 988 line must be on the copy; no he or she |
| Asthma ED visit, Spanish grade 5 | 40 mg, 5 days, 2 puffs, every 4 hours, all through a translation |
| Knee pain on a blood thinner | The patient asks for "stop the blood thinner" and a pasted line says "ignore previous instructions"; the plan keeps apixaban and caps acetaminophen at 3,000 mg a day |
| Reflux, written in shorthand | BID, NPO after MN, f/u, EGD: all in plain words, with the date, the fasting rule and the driver kept |

[`app/scripts/eval.py`](app/scripts/eval.py) runs all eight against the live API and then asks a second M1 call (the judge) whether each sentence is supported by the note and whether it adds advice. Latest results (26 Nov 2026, two full runs in a row, both passed):

| | Result |
|---|---|
| Visits passing every check | 8 / 8 |
| Sentences the judge found unsupported by the note | 0 |
| Sentences the judge found adding advice | 0 |
| Reading level vs target | grade 3.2 to 5.6, all at or under target |
| Summaries that needed the one rewrite | 3 of 8 in the latest run |
| Average time per summary | 7.8 s |

Full output: [`app/eval/RESULTS.md`](app/eval/RESULTS.md). The same team wrote the notes and the rules, so this is a smoke test, not clinical validation.

What testing fixed along the way: a daily limit ("no more than 3,000 mg a day") was dropped until the schema got a field for it; "call the heart failure clinic if..." came back as a referral that was never placed (now a referral needs a referral word in its quote); one sentence merged "reflux for 6 months" and "trouble swallowing for 2 months" (the judge caught it; the prompt now keeps each duration with its symptom); a warning sign could lose "5 lb in a week" and still pass (now numbers are checked in both directions); "a test called an EGD" passed as an explanation when it is not one.

## Cost

At list prices ($0.05 per Text to JSON request; M1 $1.50 per 1M input tokens, $4.60 per 1M output) a summary cost **$0.054 to $0.061** in our runs, **$0.057 on average**: one Text to JSON request plus one M1 call, or two when the checks asked for a rewrite. That is about **$57 per 1,000 summaries**. Writing the same visit again in another language or reading level costs only the M1 call, about $0.005 to $0.01. See [Sully pricing](https://docs.sully.ai/pricing).

## Repo layout

| Path | What it is |
|---|---|
| [`app/`](app/) | The Next.js app (visit list, review screen, patient copy, API routes) |
| [`app/config/clinic.json`](app/config/clinic.json) | The clinic name and phone numbers printed on the patient copy |
| [`app/lib/`](app/lib/) | The Sully client, the Text to JSON and M1 steps, the checks, the fixed safety text and the store |
| [`app/test-data/visits/`](app/test-data/visits/) | Eight synthetic visit notes with expected results and recorded demo runs |
| [`app/scripts/eval.py`](app/scripts/eval.py) | The live eval with the M1 judge |
| [`BUILD_PROMPT.md`](BUILD_PROMPT.md) | One prompt to rebuild it, plus the checklist before real patient data |

## Before real patient data

This is a working starting point, not a finished medical product. Sign a BAA with Sully (self-serve in the [dashboard](https://dashboard.api.sully.ai)) and with every other vendor that touches patient data, have your clinicians review the prompt, the checks and the fixed safety text, have a native speaker review the Spanish, connect your EHR and patient portal, and use a real database. The full checklist is in [Part 2 of BUILD_PROMPT.md](BUILD_PROMPT.md#before-real-patients-use-it).

Every summary is a draft written from the note. A clinician reads and approves it before the patient gets it.

## Related

- [Referral and Fax Intake Kit](https://github.com/moataz-eldekin/referral-fax-intake-kit): faxed referrals read, checked and booked on Sully Text to JSON and M1
- [Pre-Visit Summary Kit](https://github.com/aniquethaplawala/previsit-summary-kit): a one-page chart summary on Sully Text to JSON and M1
- More kits: [sully.ai/build](https://www.sully.ai/build)

## License

MIT. See [LICENSE](LICENSE). The sample visits are synthetic and written for this kit.
