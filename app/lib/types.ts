// Shared types used by the server and the browser.

export type Credential = "MD" | "DO" | "NP" | "PA";

export type Role = "admin" | "provider";

export type ProviderProfile = {
  credentials: Credential;
  specialty: string;
  npi?: string;
};

/** A logged-in account as the app sees it (never includes the password hash). */
export type User = {
  id: string;
  role: Role;
  email: string;
  name: string;
  createdAt: string;
} & Partial<ProviderProfile>;

/** A provider account: a user with a clinical profile. */
export type Provider = User & ProviderProfile & { role: "provider" };

/** What is saved in data/accounts.json. */
export type StoredAccount = User & { passwordHash: string };

/** A friendly error that is safe to show in the UI. */
export type AppError = {
  title: string;
  message: string;
  status?: number | null;
  code?: string;
  requestId?: string;
};

/** One request made to Sully, recorded for the developer panel. */
export type ApiCall = {
  id: string;
  label: string;
  method: string;
  path: string;
  requestHeaders: Record<string, string>;
  requestBody?: string; // truncated for display
  status: number | null;
  ok: boolean;
  latencyMs: number;
  requestId?: string;
  responsePreview?: string;
  error?: string;
  curl: string;
  demo: boolean;
  note?: string;
  usage?: { promptTokens: number; completionTokens: number };
  at: string;
};

// ---------- What Text to JSON pulls out of the visit note ----------

/** Fact kinds and the id prefix the summary cites them by ("R2" = second medicine). */
export type FactKind = "reason" | "finding" | "medicine" | "test" | "referral" | "follow_up" | "home_care" | "warning";
export const FACT_PREFIX: Record<FactKind, string> = {
  reason: "V",
  finding: "D",
  medicine: "R",
  test: "T",
  referral: "C",
  follow_up: "F",
  home_care: "H",
  warning: "W",
};

export type MedAction = "start" | "stop" | "change" | "continue";
export type WarningAction = "emergency" | "urgent" | "call_clinic";

/** One fact from the note. `quote` is copied from the note and checked by the server. */
export type Fact = {
  id: string; // V1, D2, R1, ...
  kind: FactKind;
  /** Short label shown in chips and checks, e.g. "metformin 1000 mg twice a day". */
  label: string;
  quote: string | null;
  /** True when the quote was found word for word in the note. */
  found: boolean;
  // medicine
  name?: string;
  dose?: string | null;
  frequency?: string | null;
  duration?: string | null;
  /** The most to take in a day, when the note gives one ("no more than 3,000 mg a day"). */
  maxPerDay?: string | null;
  action?: MedAction;
  previousDose?: string | null;
  // test, referral, follow-up
  when?: string | null;
  date?: string | null; // YYYY-MM-DD when the note gives a full date
  // warning sign
  warnAction?: WarningAction;
};

export type VisitFacts = { facts: Fact[]; requestId?: string; textHash: string; at: string };

// ---------- The patient summary M1 writes ----------

export type Language = "en" | "es";
export type Grade = 5 | 6 | 8;
export type Audience = "patient" | "caregiver";

export type SectionKey = "why" | "found" | "medicines" | "tests" | "home" | "next" | "warning";

export type Sentence = {
  id: string; // s1, s2, ...
  text: string;
  facts: string[]; // fact ids it states
  edited?: boolean; // changed by the clinician
};
export type Section = { key: SectionKey; sentences: Sentence[] };

export type CheckId = "cited" | "coverage" | "numbers" | "medicines" | "reading" | "language" | "plain" | "promises";
export type Issue = {
  check: CheckId;
  text: string; // what is wrong, in plain words
  sentenceId?: string;
  factId?: string;
};
export type CheckResult = {
  id: CheckId;
  label: string;
  pass: boolean;
  detail: string;
};
export type Readability = { grade: number; words: number; sentences: number; formula: string };

export type Draft = {
  language: Language;
  grade: Grade;
  audience: Audience;
  sections: Section[];
  /** Sentences M1 wrote that cite no fact from the note. Not shown in the summary. */
  dropped: Array<{ text: string; why: string }>;
  checks: CheckResult[];
  issues: Issue[];
  readability: Readability;
  /** 1 = first try passed, 2 = passed after the one rewrite, or still has issues after it. */
  attempts: number;
  /** Fixed app text (never model output), in the summary's language. */
  safety: string[];
};

export type Step<T> = {
  status: "idle" | "running" | "done" | "error";
  startedAt?: string;
  finishedAt?: string;
  progress?: string;
  result?: T;
  error?: AppError;
};

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

// ---------- Visits ----------

export type Visit = {
  id: string;
  createdAt: string;
  updatedAt: string;
  demo: boolean;
  provider: Pick<Provider, "id" | "name" | "credentials" | "specialty">;
  patient: { name: string; dob?: string; sex?: string };
  visitDate: string; // YYYY-MM-DD
  setting: string; // "Clinic visit", "Emergency department", ...
  /** Who the summary is written for, and how. */
  language: Language;
  grade: Grade;
  audience: Audience;
  note: string;
  sample?: string;
  facts?: VisitFacts;
  draft: Step<Draft>;
  approved?: { by: string; at: string; acknowledgedIssues: number };
  calls: ApiCall[];
};
