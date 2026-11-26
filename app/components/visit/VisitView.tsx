"use client";

import { Check, ExternalLink, LoaderCircle, PenLine, Play, RotateCcw, ShieldCheck, Trash2, TriangleAlert, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, DemoBadge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { ErrorNotice } from "@/components/ui/ErrorNotice";
import { Select } from "@/components/ui/Field";
import { JsonTree } from "@/components/ui/JsonTree";
import { blockingIssues } from "@/lib/checks";
import { api, asAppError, postJson } from "@/lib/client";
import { formatDate, formatDay, LANGUAGE_LABELS, STATUS_LABELS, visitStatus } from "@/lib/format";
import { findQuote } from "@/lib/quote";
import { sectionTitle } from "@/lib/safety";
import type { AppError, Fact, Issue, Visit } from "@/lib/types";
import { ApiCallsPanel } from "./ApiCallsPanel";

type VisitResponse = { visit: Visit };
const TEXT_TO_JSON_PRICE = 0.05;

const KIND_LABELS: Record<Fact["kind"], string> = {
  reason: "Reason",
  finding: "Finding",
  medicine: "Medicine",
  test: "Test",
  referral: "Referral",
  follow_up: "Follow-up",
  home_care: "Home care",
  warning: "Warning sign",
};

/** One visit for staff. `readOnly` (the admin, or a former provider's visit) shows results without changing anything. */
export function VisitView({ initialVisit, readOnly, formerProvider }: { initialVisit: Visit; readOnly: boolean; formerProvider: boolean }) {
  const router = useRouter();
  const [visit, setVisit] = useState(initialVisit);
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<"note" | "facts">("note");
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [ack, setAck] = useState(false);
  const [language, setLanguage] = useState<string>(initialVisit.language);
  const [grade, setGrade] = useState<string>(String(initialVisit.grade));
  const [audience, setAudience] = useState<string>(initialVisit.audience);

  const running = visit.draft.status === "running";
  const draft = visit.draft.result;
  const status = visitStatus(visit);
  const facts = useMemo(() => visit.facts?.facts ?? [], [visit.facts]);
  const factById = useMemo(() => new Map(facts.map((f) => [f.id, f])), [facts]);
  const problems = draft ? blockingIssues(draft.issues) : [];
  const settingsChanged = draft ? language !== draft.language || Number(grade) !== draft.grade || audience !== draft.audience : false;

  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      try {
        setVisit((await api<VisitResponse>(`/api/visits/${visit.id}`)).visit);
      } catch {
        // keep the last known state
      }
    }, 2000);
    return () => clearInterval(t);
  }, [running, visit.id]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(asAppError(err));
    } finally {
      setBusy(false);
    }
  }

  const write = () =>
    act(async () => {
      setEditing(false);
      setVisit((await postJson<VisitResponse>(`/api/visits/${visit.id}/write`, { language, grade: Number(grade), audience })).visit);
    });
  const saveEdits = () =>
    act(async () => {
      const body = { edits: Object.entries(edits).map(([id, text]) => ({ id, text })), remove: [...removed] };
      setVisit((await api<VisitResponse>(`/api/visits/${visit.id}/summary`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).visit);
      setEditing(false);
      setEdits({});
      setRemoved(new Set());
      setAck(false);
    });
  const approve = () => act(async () => setVisit((await postJson<VisitResponse>(`/api/visits/${visit.id}/approve`, { acknowledge: ack })).visit));
  const unapprove = () => act(async () => setVisit((await api<VisitResponse>(`/api/visits/${visit.id}/approve`, { method: "DELETE" })).visit));
  const remove = () =>
    act(async () => {
      if (!window.confirm("Delete this visit and its summary? This cannot be undone.")) return;
      await api(`/api/visits/${visit.id}`, { method: "DELETE" });
      router.push("/");
      router.refresh();
    });

  const firstName = visit.patient.name.split(" ")[0];
  const calls = visit.calls.filter((c) => !c.demo);
  const okCalls = calls.filter((c) => c.ok);
  const tokens = calls.reduce((n, c) => n + (c.usage ? c.usage.promptTokens + c.usage.completionTokens : 0), 0);
  const spent =
    okCalls.filter((c) => c.path.includes("text-to-json")).length * TEXT_TO_JSON_PRICE +
    okCalls.reduce((n, c) => n + (c.usage ? (c.usage.promptTokens * 1.5 + c.usage.completionTokens * 4.6) / 1_000_000 : 0), 0);
  const issuesFor = (sentenceId: string) => (draft?.issues ?? []).filter((i) => i.sentenceId === sentenceId);

  return (
    <div className="flex flex-col">
      <section className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-6 pt-10 pb-10">
        <p className="text-[14px] text-graphite">
          {visit.setting} · {formatDay(visit.visitDate)}
        </p>
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <h1 className="font-serif text-[40px] leading-[1.1] tracking-[-0.03em] md:text-[48px]">
            {firstName}&apos;s visit <span className="text-sky">summary</span>
          </h1>
          <div className="flex flex-wrap gap-2">
            {visit.approved ? (
              <Link href={`/copy/${visit.id}`} target="_blank" className={buttonClass("primary", "sm")}>
                <ExternalLink aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                Patient copy
              </Link>
            ) : null}
            {readOnly ? null : (
              <Button variant="secondary" size="sm" onClick={remove} disabled={busy || running}>
                <Trash2 aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                Delete
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="outline">{STATUS_LABELS[status]}</Badge>
          <Badge tone="outline">
            {LANGUAGE_LABELS[visit.language]} · grade {visit.grade}
          </Badge>
          {visit.audience === "caregiver" ? <Badge tone="outline">For a parent or caregiver</Badge> : null}
          {visit.patient.dob ? <Badge tone="outline">DOB {formatDay(visit.patient.dob)}</Badge> : null}
          <Badge tone="outline">
            {visit.provider.name}, {visit.provider.credentials}
          </Badge>
          {formerProvider ? <Badge>Former provider</Badge> : null}
          {readOnly ? <Badge tone="outline">Read only</Badge> : null}
          {visit.demo ? <DemoBadge /> : null}
        </div>
      </section>

      <section className="bg-cream">
        <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-6 py-10">
          {!readOnly ? (
            <div className="flex flex-col gap-4 rounded-[16px] border border-fog bg-paper p-6 lg:flex-row lg:items-end">
              <div className="grid flex-1 gap-4 sm:grid-cols-3">
                <label className="flex flex-col gap-1.5 text-[14px] font-medium">
                  Language
                  <Select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={running}>
                    <option value="en">English</option>
                    <option value="es">Spanish</option>
                  </Select>
                </label>
                <label className="flex flex-col gap-1.5 text-[14px] font-medium">
                  Reading level
                  <Select value={grade} onChange={(e) => setGrade(e.target.value)} disabled={running}>
                    <option value="5">Grade 5</option>
                    <option value="6">Grade 6 (recommended)</option>
                    <option value="8">Grade 8</option>
                  </Select>
                </label>
                <label className="flex flex-col gap-1.5 text-[14px] font-medium">
                  Written for
                  <Select value={audience} onChange={(e) => setAudience(e.target.value)} disabled={running}>
                    <option value="patient">The patient</option>
                    <option value="caregiver">A parent or caregiver</option>
                  </Select>
                </label>
              </div>
              <div className="flex flex-col gap-1 lg:items-end">
                <Button onClick={write} disabled={busy || running}>
                  {draft ? <RotateCcw aria-hidden className="h-4 w-4" strokeWidth={1.5} /> : <Play aria-hidden className="h-4 w-4" strokeWidth={1.5} />}
                  {draft ? (settingsChanged ? "Write with these settings" : "Write again") : "Write summary"}
                </Button>
                <span className="text-[12px] text-graphite">
                  {visit.demo
                    ? "Demo mode: nothing is sent."
                    : visit.facts && visit.facts.textHash
                      ? "Facts already read: about $0.01 (M1 only)."
                      : "About $0.06: one Text to JSON request and one or two M1 calls."}
                </span>
              </div>
            </div>
          ) : null}

          {running ? (
            <div role="status" className="flex items-center gap-3 rounded-[16px] border border-fog bg-paper p-6">
              <LoaderCircle aria-hidden className="h-5 w-5 animate-spin" strokeWidth={1.5} />
              <div className="flex flex-col">
                <span className="font-medium">{visit.draft.progress ?? "Working"}...</span>
                <span className="text-[14px] text-graphite">Text to JSON reads the note, Sully M1 writes the summary, then the app checks it. Usually 10 to 30 seconds.</span>
              </div>
            </div>
          ) : null}
          {visit.draft.status === "error" && visit.draft.error ? <ErrorNotice error={visit.draft.error} /> : null}
          {error ? <ErrorNotice error={error} /> : null}

          {draft ? <ChecksCard visit={visit} problems={problems} /> : null}

          <div className="grid items-start gap-6 lg:grid-cols-[1.15fr_1fr]">
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-6 rounded-[16px] border border-fog bg-paper p-6 md:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-[24px] font-medium tracking-[-0.02em]">Patient summary</h2>
                  {draft && !readOnly && !running ? (
                    editing ? (
                      <div className="flex gap-2">
                        <Button size="sm" onClick={saveEdits} disabled={busy}>
                          <Check aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                          Save and re-check
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => (setEditing(false), setEdits({}), setRemoved(new Set()))}>
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                        <PenLine aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                        Edit
                      </Button>
                    )
                  ) : null}
                </div>
                {!draft ? (
                  <p className="text-graphite">{running ? "The summary is being written." : "Write the summary to see it here."}</p>
                ) : (
                  <>
                    {draft.sections.every((s) => !s.sentences.length) ? (
                      <p className="rounded-[16px] border border-ink p-4 text-[15px]">
                        {visit.demo
                          ? "Demo mode only replays the sample visits. Add your Sully keys to .env.local to summarize your own notes."
                          : "No facts were found in this note, so there is nothing to summarize. Check that the note has a plan."}
                      </p>
                    ) : null}
                    {draft.sections
                      .filter((s) => s.sentences.length)
                      .map((s) => (
                        <section key={s.key} className="flex flex-col gap-2 border-t border-fog pt-4 first:border-t-0 first:pt-0">
                          <h3 className="text-[14px] font-semibold tracking-[0.02em] uppercase">{sectionTitle(draft.language, s.key, draft.audience)}</h3>
                          <ul className="flex flex-col gap-2">
                            {s.sentences.map((x) => {
                              const own = issuesFor(x.id);
                              const gone = removed.has(x.id);
                              return (
                                <li key={x.id} className={`flex gap-2 text-[16px] leading-relaxed ${gone ? "opacity-40" : ""}`}>
                                  <span aria-hidden className="mt-[12px] h-1 w-1 shrink-0 rounded-full bg-graphite" />
                                  <div className="flex flex-1 flex-col gap-1">
                                    {editing ? (
                                      <div className="flex items-start gap-2">
                                        <textarea
                                          aria-label={`Edit sentence ${x.id}`}
                                          className="min-h-[44px] w-full rounded-[4px] border border-fog p-2 text-[15px] focus:border-ink focus:outline-none"
                                          value={edits[x.id] ?? x.text}
                                          disabled={gone}
                                          onChange={(e) => setEdits({ ...edits, [x.id]: e.target.value })}
                                        />
                                        <button
                                          type="button"
                                          className="rounded-full p-2 hover:bg-cream"
                                          aria-label={gone ? "Keep sentence" : "Remove sentence"}
                                          onClick={() => {
                                            const next = new Set(removed);
                                            if (gone) next.delete(x.id);
                                            else next.add(x.id);
                                            setRemoved(next);
                                          }}
                                        >
                                          {gone ? <Undo2 aria-hidden className="h-4 w-4" strokeWidth={1.5} /> : <X aria-hidden className="h-4 w-4" strokeWidth={1.5} />}
                                        </button>
                                      </div>
                                    ) : (
                                      <span>
                                        {x.text}{" "}
                                        {own.length ? <TriangleAlert aria-label={own.map((i) => i.text).join(" ")} className="inline h-4 w-4 align-[-2px]" strokeWidth={1.5} /> : null}
                                        {x.edited ? (
                                          <Badge tone="fog" className="mr-1 align-baseline">
                                            Edited
                                          </Badge>
                                        ) : null}
                                      </span>
                                    )}
                                    <span className="flex flex-wrap gap-1">
                                      {x.facts.map((id) => (
                                        <FactChip key={id} fact={factById.get(id)} id={id} active={selected === id} onClick={() => (setSelected(id), setRightTab("note"))} />
                                      ))}
                                    </span>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </section>
                      ))}
                    <section className="flex flex-col gap-2 rounded-[16px] bg-cream p-4">
                      <h3 className="flex items-center gap-2 text-[14px] font-semibold tracking-[0.02em] uppercase">
                        <ShieldCheck aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                        Fixed app text
                      </h3>
                      {draft.safety.map((line) => (
                        <p key={line} className="text-[15px]">
                          {line}
                        </p>
                      ))}
                      <p className="text-[12px] text-graphite">Always printed on the patient copy. Never written by the model.</p>
                    </section>
                    {draft.dropped.length ? (
                      <details className="rounded-[16px] bg-cream p-4 text-[14px]">
                        <summary className="cursor-pointer font-medium">
                          {draft.dropped.length} {draft.dropped.length === 1 ? "sentence" : "sentences"} removed: not tied to any fact in the note
                        </summary>
                        <ul className="mt-3 flex flex-col gap-2">
                          {draft.dropped.map((d, i) => (
                            <li key={i}>{d.text}</li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </>
                )}
              </div>

              {draft && !readOnly ? <ApproveCard visit={visit} problems={problems} ack={ack} setAck={setAck} busy={busy || running || editing} onApprove={approve} onUnapprove={unapprove} /> : null}
              {draft && readOnly && visit.approved ? (
                <p className="text-[14px] text-graphite">
                  Approved by {visit.approved.by} on {formatDate(visit.approved.at)}.
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-4 rounded-[16px] border border-fog bg-paper p-6 lg:sticky lg:top-6 lg:max-h-[calc(100vh-48px)] lg:overflow-hidden md:p-8">
              <div role="tablist" aria-label="Source" className="flex w-fit gap-1 rounded-full border border-fog p-1">
                {(["note", "facts"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={rightTab === t}
                    onClick={() => setRightTab(t)}
                    className={`rounded-full px-4 py-1.5 text-[14px] ${rightTab === t ? "bg-ink font-medium text-paper" : "hover:bg-cream"}`}
                  >
                    {t === "note" ? "Visit note" : `Facts · ${facts.length}`}
                  </button>
                ))}
              </div>
              {rightTab === "note" ? <NotePane note={visit.note} fact={selected ? factById.get(selected) : undefined} onClear={() => setSelected(null)} /> : <FactsPane visit={visit} onPick={(id) => (setSelected(id), setRightTab("note"))} />}
            </div>
          </div>

          <ApiCallsPanel calls={visit.calls} />
          {calls.length ? (
            <p className="text-[14px] text-graphite">
              {calls.filter((c) => c.path.includes("text-to-json")).length} Text to JSON requests · {calls.filter((c) => c.path.includes("chat")).length} M1 calls
              {tokens ? ` · ${tokens.toLocaleString()} M1 tokens` : ""} · about ${spent.toFixed(3)} at list prices
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function FactChip({ fact, id, active, onClick }: { fact?: Fact; id: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={fact ? `${fact.label}${fact.quote ? `: "${fact.quote}"` : ""}` : id}
      aria-label={`Show ${id} in the note${fact ? `: ${fact.label}` : ""}`}
      className={`inline-flex max-w-[260px] items-center gap-1 truncate rounded-[30px] border px-2 py-0.5 font-mono text-[11px] whitespace-nowrap hover:border-ink ${active ? "border-ink bg-sky/40" : "border-fog bg-cream"}`}
    >
      <span className="font-semibold">{id}</span>
      {fact ? <span className="truncate">· {fact.label}</span> : null}
    </button>
  );
}

function NotePane({ note, fact, onClear }: { note: string; fact?: Fact; onClear: () => void }) {
  const markRef = useRef<HTMLElement>(null);
  const at = fact ? findQuote(note, fact.quote) : null;
  useEffect(() => {
    markRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [fact?.id]);
  return (
    <div className="flex min-h-0 flex-col gap-3">
      {fact ? (
        <div className="flex items-start gap-2 rounded-[16px] bg-cream p-3 text-[14px]">
          <span className="flex-1">
            <span className="font-mono font-semibold">{fact.id}</span> {fact.label}. {at ? "Highlighted below." : fact.quote ? `Not found word for word: "${fact.quote}"` : "No quote."}
          </span>
          <button type="button" onClick={onClear} aria-label="Clear highlight" className="rounded-full p-1 hover:bg-paper">
            <X aria-hidden className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      ) : (
        <p className="text-[14px] text-graphite">Click a fact chip under any sentence to see where it comes from.</p>
      )}
      <pre className="min-h-0 overflow-y-auto font-sans text-[15px] leading-relaxed whitespace-pre-wrap">
        {at ? (
          <>
            {note.slice(0, at.start)}
            <mark ref={markRef} className="rounded-[4px] bg-sky/60 px-0.5 text-ink">
              {note.slice(at.start, at.end)}
            </mark>
            {note.slice(at.end)}
          </>
        ) : (
          note
        )}
      </pre>
    </div>
  );
}

function FactsPane({ visit, onPick }: { visit: Visit; onPick: (id: string) => void }) {
  const facts = visit.facts?.facts ?? [];
  if (!facts.length) return <p className="text-[14px] text-graphite">{visit.facts ? "No facts were found in this note." : "Write the summary to pull out the facts."}</p>;
  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
      <p className="text-[14px] text-graphite">What Sully Text to JSON pulled out of the note. The summary may only state these.</p>
      <ul className="flex flex-col gap-2">
        {facts.map((f) => (
          <li key={f.id}>
            <button type="button" onClick={() => onPick(f.id)} className="flex w-full items-start gap-3 rounded-[16px] border border-fog p-3 text-left hover:border-ink">
              <span className="font-mono text-[12px] font-semibold">{f.id}</span>
              <span className="flex flex-1 flex-col gap-1">
                <span className="text-[15px]">{f.label}</span>
                <span className="flex flex-wrap gap-1">
                  <Badge tone="outline">{KIND_LABELS[f.kind]}</Badge>
                  {f.found ? <Badge tone="outline">Quote found in note</Badge> : <Badge tone="sky">Quote not found word for word</Badge>}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <details className="text-[14px]">
        <summary className="cursor-pointer font-medium">JSON</summary>
        <div className="mt-2">
          <JsonTree value={facts} />
        </div>
      </details>
    </div>
  );
}

function ChecksCard({ visit, problems }: { visit: Visit; problems: Issue[] }) {
  const draft = visit.draft.result!;
  return (
    <div className={`flex flex-col gap-4 rounded-[16px] border bg-paper p-6 md:p-8 ${problems.length ? "border-ink" : "border-fog"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[24px] font-medium tracking-[-0.02em]">{problems.length ? `${problems.length} thing${problems.length === 1 ? "" : "s"} to check` : "All checks passed"}</h2>
        <span className="text-[14px] text-graphite">{draft.attempts === 2 ? "M1 rewrote the summary once to fix what the first checks found." : "Passed on the first draft."}</span>
      </div>
      <ul className="grid gap-2 md:grid-cols-2">
        {draft.checks.map((c) => (
          <li key={c.id} className="flex items-start gap-2 text-[15px]">
            {c.pass ? <Check aria-label="Passed" className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} /> : <TriangleAlert aria-label="Needs a look" className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />}
            <span>
              <span className="font-medium">{c.label}</span> <span className="text-graphite">· {c.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      {problems.length ? (
        <ul className="flex flex-col gap-1 border-t border-fog pt-4 text-[14px]">
          {problems.map((p, i) => (
            <li key={i}>• {p.text}</li>
          ))}
        </ul>
      ) : null}
      <p className="text-[12px] text-graphite">Checks are plain code: they compare the summary with the facts and the note, and measure the reading level by formula (medicine names left out). They do not replace your review.</p>
    </div>
  );
}

function ApproveCard({
  visit,
  problems,
  ack,
  setAck,
  busy,
  onApprove,
  onUnapprove,
}: {
  visit: Visit;
  problems: Issue[];
  ack: boolean;
  setAck: (v: boolean) => void;
  busy: boolean;
  onApprove: () => void;
  onUnapprove: () => void;
}) {
  if (visit.approved) {
    return (
      <div className="flex flex-col gap-3 rounded-[16px] border border-fog bg-paper p-6 md:flex-row md:items-center">
        <Check aria-hidden className="h-5 w-5" strokeWidth={1.5} />
        <p className="flex-1 text-[15px]">
          Approved by {visit.approved.by} on {formatDate(visit.approved.at)}
          {visit.approved.acknowledgedIssues ? `, with ${visit.approved.acknowledgedIssues} flagged item${visit.approved.acknowledgedIssues === 1 ? "" : "s"} accepted` : ""}. Print or copy it from the patient copy.
        </p>
        <Button size="sm" variant="secondary" onClick={onUnapprove} disabled={busy}>
          Take back approval
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 rounded-[16px] border border-fog bg-paper p-6">
      <h2 className="text-[18px] font-medium">Approve for the patient</h2>
      <p className="text-[14px] text-graphite">Read the summary against the note. Nothing reaches the patient until you approve it, and the app never sends it on its own.</p>
      {problems.length ? (
        <label className="flex items-start gap-2 text-[14px]">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" />I read the {problems.length} flagged item{problems.length === 1 ? "" : "s"} and the summary is right as written.
        </label>
      ) : null}
      <div>
        <Button onClick={onApprove} disabled={busy || (problems.length > 0 && !ack)}>
          <Check aria-hidden className="h-4 w-4" strokeWidth={1.5} />
          Approve summary
        </Button>
      </div>
    </div>
  );
}
