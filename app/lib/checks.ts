/**
 * Step 4: plain-code checks on the summary. No model is involved here.
 *
 *   cited      every sentence states at least one fact from the note (others were removed)
 *   coverage   every medicine, test, referral, follow-up, home-care step and warning sign is in the summary
 *   numbers    every number in the summary is in the note (911 and 988 aside)
 *   medicines  each medicine is named, with its dose, and "stop", "start" or "change" is said plainly;
 *              no medicine appears that the note does not name
 *   reading    the reading level, measured by formula, is at or under the target
 *   language   the summary is in the language chosen
 *   plain      no medical shorthand (BID, PRN, f/u) and no sentence over 20 words (24 in Spanish)
 *   promises   no reassurance, guarantees or claims that someone will act ("we will call you")
 */
import { normalizeForMatch } from "./quote";
import { DRUGS } from "./drugs";
import { measure, splitSentences, words } from "./readability";
import type { CheckId, CheckResult, Draft, Fact, Grade, Issue, Language, Section } from "./types";

const REQUIRED_KINDS = new Set<Fact["kind"]>(["medicine", "test", "referral", "follow_up", "home_care", "warning"]);
/** Spanish runs about 15% longer than English for the same sentence. */
const MAX_WORDS: Record<Language, number> = { en: 20, es: 24 };

export const CHECK_LABELS: Record<CheckId, string> = {
  cited: "Every sentence comes from the note",
  coverage: "Nothing the patient needs is left out",
  numbers: "Every number matches the note",
  medicines: "Medicines, doses and changes are right",
  reading: "Reading level",
  language: "Language",
  plain: "Plain words, short sentences",
  promises: "No promises or reassurance",
};

/** Checks that must pass before the app calls the summary ready. `cited` is informational. */
export const BLOCKING: CheckId[] = ["coverage", "numbers", "medicines", "reading", "language", "plain", "promises"];

export function allSentences(sections: Section[]) {
  return sections.flatMap((s) => s.sentences.map((x) => ({ ...x, section: s.key })));
}

export function runChecks(
  draft: Pick<Draft, "sections" | "dropped" | "language" | "grade">,
  facts: Fact[],
  note: string,
): { checks: CheckResult[]; issues: Issue[]; readability: Draft["readability"] } {
  const issues: Issue[] = [];
  const sentences = allSentences(draft.sections);
  const lang = draft.language;
  const noteNorm = normalizeForMatch(note);

  // coverage
  const cited = new Set(sentences.flatMap((s) => s.facts));
  for (const f of facts) {
    if (REQUIRED_KINDS.has(f.kind) && !cited.has(f.id)) issues.push({ check: "coverage", factId: f.id, text: `Left out: ${f.label} (${f.id}).` });
  }

  // numbers
  const allowed = allowedNumbers(note);
  for (const s of sentences) {
    for (const n of numbersIn(s.text)) {
      if (!allowed.has(n)) issues.push({ check: "numbers", sentenceId: s.id, text: `"${n}" is not in the note: "${s.text}"` });
    }
  }

  // numbers the patient needs: every number in a fact appears in the sentences that state it
  for (const f of facts) {
    if (f.kind === "medicine" || f.kind === "finding" || f.kind === "reason") continue; // medicines are checked below
    const about = sentences.filter((x) => x.facts.includes(f.id));
    if (!about.length) continue;
    const said = about.map((x) => x.text).join(" ");
    for (const n of keyNumbers(f.label)) {
      if (!hasNumber(said, n, lang)) issues.push({ check: "numbers", factId: f.id, text: `"${n}" from ${f.id} (${f.label}) is missing from the summary.` });
    }
  }

  // medicines
  const meds = facts.filter((f) => f.kind === "medicine");
  for (const m of meds) {
    const about = sentences.filter((s) => s.facts.includes(m.id));
    if (!about.length) continue; // reported by coverage
    const text = normalizeForMatch(about.map((s) => s.text).join(" "));
    const name = (m.name ?? "").toLowerCase().split(/[\s/(]+/)[0];
    if (name && !text.includes(normalizeForMatch(name))) issues.push({ check: "medicines", factId: m.id, text: `The sentence about ${m.name} does not name it. Use the name as written in the note.` });
    const doseNumbers = numbersIn(m.dose ?? "");
    if (m.action !== "stop" && doseNumbers.length && !doseNumbers.every((n) => numbersIn(text).includes(n))) {
      issues.push({ check: "medicines", factId: m.id, text: `The dose of ${m.name} (${m.dose}) is missing or different.` });
    }
    const maxNumbers = numbersIn(m.maxPerDay ?? "");
    if (maxNumbers.length && !maxNumbers.every((n) => numbersIn(text).includes(n))) {
      issues.push({ check: "medicines", factId: m.id, text: `The daily limit for ${m.name} (no more than ${m.maxPerDay}) is missing.` });
    }
    if (m.action && !ACTION_WORDS[lang][m.action].test(text)) {
      const want = { start: "that it is new", stop: "to stop taking it", change: "that the dose changed", continue: "to keep taking it" }[m.action];
      issues.push({ check: "medicines", factId: m.id, text: `Say plainly ${want}: ${m.name}.` });
    }
  }
  const noteMeds = new Set(meds.map((m) => (m.name ?? "").toLowerCase()));
  const summaryText = sentences.map((s) => s.text).join(" ").toLowerCase();
  for (const drug of DRUGS) {
    if (new RegExp(`\\b${drug}\\b`).test(summaryText) && !noteNorm.includes(drug) && ![...noteMeds].some((n) => n.includes(drug))) {
      issues.push({ check: "medicines", text: `"${drug}" is not in the note.` });
    }
  }

  // reading level (medicine names left out of the count)
  const skip = meds.flatMap((m) => words(m.name ?? ""));
  const readability = measure(sentences.map((s) => s.text), lang, skip);
  if (readability.words && readability.grade > draft.grade) {
    issues.push({ check: "reading", text: `Reading level is grade ${readability.grade}; the target is grade ${draft.grade} or lower. Use shorter sentences and shorter, everyday words.` });
  }

  // language
  const share = languageShare(sentences.map((s) => s.text).join(" "));
  const wrong = lang === "es" ? share.en > share.es : share.es > share.en;
  if (sentences.length && wrong) issues.push({ check: "language", text: lang === "es" ? "The summary is not in Spanish." : "The summary is not in English." });

  // plain words
  const allText = sentences.map((s) => s.text).join(" ");
  for (const abbr of new Set(allText.match(CLINICAL_ABBR) ?? [])) {
    const esc = abbr.replace(/[/]/g, "\\/");
    const explained = new RegExp(`\\b${esc}\\b\\s*\\(|\\([^)]*\\b${esc}\\b[^)]*\\)|\\b${esc}\\b,? (is|means|es|significa|quiere decir)\\b`).test(allText);
    if (!explained) issues.push({ check: "plain", text: `"${abbr}" is a medical abbreviation. Say what it means in plain words the first time, for example "${abbr} (...)".` });
  }
  for (const s of sentences) {
    const hit = s.text.match(SHORTHAND);
    if (hit) issues.push({ check: "plain", sentenceId: s.id, text: `Medical shorthand "${hit[0].trim()}": "${s.text}"` });
    for (const part of splitSentences(s.text)) {
      // Numbers are read at a glance, so "3 lb in 2 days" counts as its words, not its digits.
      // A short explanation in parentheses, "EGD (a camera test)", is a gloss and is not counted.
      const count = words(part.replace(/\([^)]{0,80}\)/g, " ")).filter((w) => !/^\d/.test(w)).length;
      if (count > MAX_WORDS[lang]) issues.push({ check: "plain", sentenceId: s.id, text: `Too long (${count} words): "${part}"` });
    }
    if (lang === "en" && draft.grade <= 6) {
      const j = s.text.match(JARGON_EN);
      if (j && !/\(|means|is when|is a /.test(s.text)) issues.push({ check: "plain", sentenceId: s.id, text: `"${j[0]}" is a medical word; explain it or use an everyday word: "${s.text}"` });
    }
  }

  // promises
  for (const s of sentences) {
    const hit = s.text.match(PROMISES[lang]);
    if (hit && !noteNorm.includes(normalizeForMatch(hit[0]))) issues.push({ check: "promises", sentenceId: s.id, text: `"${hit[0]}" promises something the note does not: "${s.text}"` });
  }

  const checks: CheckResult[] = (Object.keys(CHECK_LABELS) as CheckId[]).map((id) => {
    const mine = issues.filter((i) => i.check === id);
    let detail: string;
    if (id === "cited") detail = draft.dropped.length ? `${draft.dropped.length} sentence${draft.dropped.length === 1 ? "" : "s"} removed: no fact from the note` : `${sentences.length} sentences, each tied to a fact`;
    else if (id === "reading") detail = `Grade ${readability.grade} (${readability.formula}), target ${draft.grade} or lower`;
    else if (id === "language") detail = lang === "es" ? "Spanish" : "English";
    else if (id === "coverage") detail = mine.length ? `${mine.length} left out` : `${facts.filter((f) => REQUIRED_KINDS.has(f.kind)).length} items, all included`;
    else detail = mine.length ? `${mine.length} to fix` : "Passed";
    return { id, label: CHECK_LABELS[id], pass: id === "cited" ? true : mine.length === 0, detail };
  });
  return { checks, issues, readability };
}

export function blockingIssues(issues: Issue[]): Issue[] {
  return issues.filter((i) => BLOCKING.includes(i.check));
}

// ---------- Numbers ----------

/** "8.9", "1,000", "1/2" and "8,9" come out as "8.9", "1000", "1/2", "8.9". */
export function numbersIn(text: string): string[] {
  return (text.match(/\d+(?:[.,]\d+)*(?:\/\d+)?/g) ?? []).map((n) => (/^\d{1,3}(,\d{3})+$/.test(n) ? n.replace(/,/g, "") : n.replace(",", ".")));
}

const WORD_NUMBERS: Record<string, string> = {
  once: "1", one: "1", daily: "1", qd: "1", nightly: "1", bedtime: "1", qhs: "1",
  twice: "2", two: "2", bid: "2", "b.i.d": "2",
  three: "3", tid: "3", "t.i.d": "3", four: "4", qid: "4", five: "5", six: "6", seven: "7", week: "7", weekly: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", fourteen: "14", thirty: "30", month: "30", year: "12",
};
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Every number in the note, plus numbers implied by words like BID or "twice" and by dates. */
export function allowedNumbers(note: string): Set<string> {
  const set = new Set<string>(numbersIn(note));
  for (const n of [...set]) {
    set.add(String(Number(n.split("/")[0])));
    // dates like 12/15/2026 or 2026-12-15 allow 12, 15, 2026 on their own
    for (const part of n.split("/")) set.add(String(Number(part)));
  }
  for (const m of note.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)) [m[1], String(+m[2]), String(+m[3])].forEach((x) => set.add(x));
  for (const m of note.matchAll(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/g)) {
    set.add(String(+m[1]));
    set.add(String(+m[2]));
    if (m[3]) set.add(m[3].length === 2 ? `20${m[3]}` : m[3]);
  }
  const lower = note.toLowerCase();
  for (const [w, n] of Object.entries(WORD_NUMBERS)) if (new RegExp(`\\b${w.replace(".", "\\.")}\\b`).test(lower)) set.add(n);
  if (MONTHS.some((m) => lower.includes(m))) for (let d = 1; d <= 31; d++) set.add(String(d));
  set.add("911");
  set.add("988");
  return set;
}

/** Numbers in a fact label that must reach the patient. Dates and clock times are reduced to the day and the hour. */
export function keyNumbers(label: string): string[] {
  const out: string[] = [];
  let rest = label;
  rest = rest.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_m, _y, _mo, d) => (out.push(String(+d)), " "));
  rest = rest.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g, (_m, _mo, d) => (out.push(String(+d)), " "));
  rest = rest.replace(/\b(\d{1,2}):\d{2}\b/g, (_m, h) => (out.push(String(+h)), " "));
  out.push(...numbersIn(rest));
  return [...new Set(out)];
}

const NUMBER_WORDS: Record<Language, string[]> = {
  en: ["zero", "one|a|an|once", "two|twice", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"],
  es: ["cero", "uno|una|un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce"],
};

/** "1 week", "a week" and "one week" all say 1. */
export function hasNumber(text: string, n: string, lang: Language): boolean {
  if (numbersIn(text).includes(n)) return true;
  // the parts of dates and times: "12/15/2026" says 15, "8:00" says 8
  const parts = (text.match(/\d+(?:\.\d+)?/g) ?? []).map((x) => String(Number(x)));
  if (parts.includes(String(Number(n)))) return true;
  const i = Number(n);
  if (!Number.isInteger(i) || i > 12) return false;
  return new RegExp(`\\b(${NUMBER_WORDS[lang][i]})\\b`, "i").test(text);
}

// ---------- Word lists ----------

const ACTION_WORDS: Record<Language, Record<NonNullable<Fact["action"]>, RegExp>> = {
  en: {
    start: /\b(new|start|starting|begin|began)\b/,
    stop: /\b(stop|stopped|stopping|no longer|do not take|don ?t take|quit)\b/,
    change: /\b(now|change|changed|increase|increased|decrease|decreased|raise|raised|lower|lowered|higher|more|less|instead|new dose|each day after|then)\b/,
    continue: /\b(keep|continue|still|same)\b/,
  },
  es: {
    start: /\b(nuev[oa]s?|empiece|empezar|empieza|comience|comenzar|comienza|inicie)\b/,
    stop: /\b(deje|dejar|deja|ya no|no tome|no siga|suspend\w*|pare)\b/,
    change: /\b(ahora|cambi\w*|aument\w*|baj\w*|sub\w*|más|menos|nueva dosis|en lugar)\b/,
    continue: /\b(siga|seguir|sigue|contin\w*|igual|todavía)\b/,
  },
};

const SHORTHAND = /(^|[\s(])(BID|TID|QID|PRN|PO|QD|QHS|HS|NPO|SOB|HTN|DM2?|T2DM|CHF|COPD|CKD|URI|UTI|f\/u|F\/U|hx|dx|rx|sx|tx|w\/o?|q\d+h|x\s?\d+\s?d)(?=[\s,.;:)]|$)/;

/** Abbreviations a patient may meet again (on a bill, a portal, a referral). Allowed once explained. */
const CLINICAL_ABBR = /\b(GERD|EGD|EoE|CBT|COPD|CHF|HFrEF|CKD|BMP|CMP|CBC|INR|TSH|UTI|URI|AFib|A-fib|PT|OT|ED|PCP|GI|ENT|DVT|PE)\b/g;

const JARGON_EN = /\b(hypertension|hyperlipidemia|hyperglycemia|hypoglycemia|dyspnea|edema|myocardial|renal|hepatic|otitis media|exacerbation|prophylaxis|titrate|NSAIDs?|diuretic|gastroesophageal|esophagogastroduodenoscopy|anticoagula\w*|antihypertensive|pulmonary|cardiac|bilateral|acute|chronic|benign|lesion|hematemesis|melena|syncope)\b/i;

const PROMISES: Record<Language, RegExp> = {
  en: /\b(nothing to worry about|don ?t worry|do not worry|you will be fine|you ?ll be fine|will go away|cured?|guarantee\w*|definitely|we will call|we ?ll call|someone will call|we have sent|we sent|we will send|has been scheduled|is scheduled for you)\b/i,
  es: /\b(no se preocupe|no te preocupes|no hay de qué preocuparse|estará bien|va a estar bien|se cura\w*|curad[oa]|garantiz\w*|seguramente|le llamaremos|te llamaremos|alguien le llamará|ya enviamos|le enviamos|ya está programad[oa])\b/i,
};



const EN_WORDS = new Set(["the", "and", "you", "your", "to", "of", "is", "for", "take", "with", "if", "in", "this", "it", "we", "be", "or", "on", "call", "at", "day", "each", "every", "will", "are"]);
const ES_WORDS = new Set(["el", "la", "los", "las", "de", "que", "y", "su", "sus", "para", "con", "si", "tome", "es", "en", "por", "un", "una", "del", "al", "le", "cada", "día", "llame", "se", "usted"]);

function languageShare(text: string): { en: number; es: number } {
  const ws = words(text.toLowerCase());
  let en = 0;
  let es = 0;
  for (const w of ws) {
    if (EN_WORDS.has(w)) en++;
    if (ES_WORDS.has(w)) es++;
  }
  return { en, es };
}

export function gradeFits(grade: number, target: Grade): boolean {
  return grade <= target;
}
