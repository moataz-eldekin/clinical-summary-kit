/**
 * The whole pipeline for one visit:
 *   1. Text to JSON pulls the facts out of the note (cached by the note's hash)
 *   2. Sully M1 writes the summary from the facts, in the chosen language and reading level
 *   3. plain-code checks; if a blocking check fails, M1 gets one rewrite with the exact problems
 *   4. the result is saved for the clinician to review and approve. Nothing goes to the patient automatically.
 *
 * Never runs twice at once for the same visit, and never retries a billable request.
 */
import { blockingIssues, runChecks } from "./checks";
import { getClinic } from "./clinic";
import { isDemoMode } from "./config";
import { templateSummary } from "./demo";
import { toAppError } from "./errors";
import { extractFacts, factsInput, factsKey, FACTS_SCHEMA } from "./extract";
import { findQuote } from "./quote";
import { needsCrisisLine, safetyLines } from "./safety";
import { demoResults, summaryKey } from "./samples";
import { demoCall, SullyError, TEXT_TO_JSON_PATH, type ChatMessage } from "./sully";
import { getVisit, updateVisit } from "./store";
import { callWriter, factsMessage, rewriteMessage, summaryRequest, systemPrompt, validateSections } from "./summary";
import type { ApiCall, Draft, Fact, Visit } from "./types";

const STALE_MS = 5 * 60_000;

/** Marks the draft as running. Returns false if a run is already in progress. */
export async function claimRun(id: string): Promise<boolean> {
  let claimed = false;
  await updateVisit(id, (v) => {
    const running = v.draft.status === "running" && v.draft.startedAt && Date.now() - new Date(v.draft.startedAt).getTime() < STALE_MS;
    if (running) return;
    const cached = v.facts?.textHash === factsKey(v.note);
    v.draft = { ...v.draft, status: "running", startedAt: new Date().toISOString(), finishedAt: undefined, error: undefined, progress: cached ? "Writing the summary" : "Reading the note" };
    claimed = true;
  });
  return claimed;
}

export type RunHooks = {
  /** Called before each billable call. Return false to stop (for example a daily cap). */
  allowCall?: () => Promise<boolean>;
};

export async function runSummary(id: string, hooks: RunHooks = {}): Promise<Visit | undefined> {
  const start = await getVisit(id);
  if (!start) return undefined;
  const demo = isDemoMode();
  const recorded = await demoResults(start.sample);
  const calls: ApiCall[] = [];
  let limited = false;
  const allow = async () => {
    if (demo) return false;
    if (!hooks.allowCall) return true;
    const ok = await hooks.allowCall();
    if (!ok) limited = true;
    return ok;
  };

  try {
    // 1. Facts
    let facts: Fact[];
    const textHash = factsKey(start.note);
    if (start.facts?.textHash === textHash) {
      facts = start.facts.facts;
    } else {
      let requestId: string | undefined;
      if (await allow()) {
        try {
          const r = await extractFacts(start.note, start.visitDate, start.setting);
          facts = r.facts;
          requestId = r.call.requestId;
          calls.push(r.call);
        } catch (err) {
          if (err instanceof SullyError) calls.push(err.call);
          throw err;
        }
      } else if (recorded) {
        facts = recorded.facts.map((f) => ({ ...f, found: Boolean(findQuote(start.note, f.quote)) }));
        calls.push(recordedCall("Pull out the facts the patient needs", { text: factsInput(start.note, start.visitDate, start.setting), schema: FACTS_SCHEMA }, recorded.facts, TEXT_TO_JSON_PATH, demo));
      } else if (limited) {
        throw limitError();
      } else {
        facts = [];
        const call = demoCall("Pull out the facts the patient needs", { text: factsInput(start.note, start.visitDate, start.setting), schema: FACTS_SCHEMA }, { data: {} }, TEXT_TO_JSON_PATH);
        call.note = "Demo mode: no recorded run for this note, so no facts were pulled out. Add your Sully keys to read it.";
        calls.push(call);
      }
      await updateVisit(id, (v) => {
        v.facts = { facts, requestId, textHash, at: new Date().toISOString() };
        v.calls.push(...calls.splice(0));
        v.draft.progress = "Writing the summary";
      });
    }

    // 2 and 3. Write, check, rewrite once
    const visit = (await getVisit(id))!;
    const ctx = { firstName: visit.patient.name.split(" ")[0], visitDate: visit.visitDate, setting: visit.setting, audience: visit.audience };
    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt(visit.language, visit.grade, visit.audience) },
      { role: "user", content: factsMessage(facts, ctx) },
    ];
    const settings = { language: visit.language, grade: visit.grade };
    const evaluate = (raw: unknown) => {
      const { sections, dropped } = validateSections(raw, facts);
      const checked = runChecks({ sections, dropped, ...settings }, facts, visit.note);
      return { sections, dropped, ...checked };
    };

    let attempt;
    let attempts = 1;
    const key = summaryKey(visit.language, visit.grade, visit.audience);
    if (await allow()) {
      const first = await writeOnce(messages, "Write the patient summary", calls);
      attempt = evaluate(first.raw);
      const problems = blockingIssues(attempt.issues);
      if (problems.length && (await allow())) {
        await updateVisit(id, (v) => {
          v.draft.progress = `Fixing ${problems.length} problem${problems.length === 1 ? "" : "s"} the checks found`;
          v.calls.push(...calls.splice(0));
        });
        const retry = [...messages, { role: "assistant" as const, content: first.content }, { role: "user" as const, content: rewriteMessage(problems, visit.grade) }];
        const second = await writeOnce(retry, "Rewrite to fix the checks", calls);
        const next = evaluate(second.raw);
        attempts = 2;
        if (blockingIssues(next.issues).length <= problems.length) attempt = next;
      }
    } else if (recorded?.summaries[key]) {
      attempt = evaluate(recorded.summaries[key]);
      calls.push(recordedCall("Write the patient summary", summaryRequest(messages), recorded.summaries[key], undefined, demo));
    } else if (limited) {
      throw limitError();
    } else {
      attempt = evaluate(templateSummary(facts, visit.language, visit.audience));
      const call = demoCall("Write the patient summary", summaryRequest(messages), { note: "Built from the facts by plain templates in demo mode." });
      calls.push(call);
    }

    const draft: Draft = {
      language: visit.language,
      grade: visit.grade,
      audience: visit.audience,
      sections: attempt.sections,
      dropped: attempt.dropped,
      checks: attempt.checks,
      issues: attempt.issues,
      readability: attempt.readability,
      attempts,
      safety: safetyLines(visit.language, getClinic(), needsCrisisLine(visit.note)),
    };
    return await updateVisit(id, (v) => {
      v.draft = { status: "done", startedAt: v.draft.startedAt, finishedAt: new Date().toISOString(), result: draft };
      v.approved = undefined;
      v.calls.push(...calls.splice(0));
    });
  } catch (err) {
    return await updateVisit(id, (v) => {
      v.draft = { ...v.draft, status: "error", finishedAt: new Date().toISOString(), progress: undefined, error: toAppError(err) };
      v.calls.push(...calls.splice(0));
      if (err instanceof SullyError && !v.calls.some((c) => c.id === err.call.id)) v.calls.push(err.call);
    });
  }
}

async function writeOnce(messages: ChatMessage[], label: string, calls: ApiCall[]) {
  try {
    const r = await callWriter(messages, label);
    calls.push(r.call);
    return r;
  } catch (err) {
    if (err instanceof SullyError) calls.push(err.call);
    throw err;
  }
}

function recordedCall(label: string, body: unknown, response: unknown, path: string | undefined, demo: boolean): ApiCall {
  const call = demoCall(`${label}${demo ? "" : " (recorded)"}`, body, response, path);
  call.note = demo ? "Demo mode: this request was not sent. The response is a recorded live run." : "Today's live limit is used up, so this is a recorded live run. The request was not sent.";
  return call;
}

function limitError() {
  return new Error("Today's live limit for this demo is used up. Try a sample visit, which replays a recorded run, or come back tomorrow.");
}

/** Re-checks a summary after the clinician edits it (plain code, free). */
export function recheck(visit: Visit, sections: Draft["sections"]): Draft {
  const prev = visit.draft.result!;
  const facts = visit.facts?.facts ?? [];
  const checked = runChecks({ sections, dropped: prev.dropped, language: prev.language, grade: prev.grade }, facts, visit.note);
  return { ...prev, sections, ...checked };
}
