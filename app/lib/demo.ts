/**
 * Demo mode (no Sully keys): nothing is sent.
 * Sample visits replay a recorded live run. Anything else gets facts = none and
 * a summary built from the facts by plain templates, in the same shape.
 */
import type { Audience, Fact, Language, SectionKey } from "./types";

type Raw = { sections: Array<{ key: SectionKey; sentences: Array<{ text: string; facts: string[] }> }> };

const T = {
  en: {
    why: (f: Fact) => `You came in for ${f.label}.`,
    found: (f: Fact) => `We found: ${f.label}.`,
    start: (f: Fact) => `New medicine: ${f.name}${f.dose ? ` ${f.dose}` : ""}${f.frequency ? `, ${f.frequency}` : ""}${f.duration ? `, ${f.duration}` : ""}.`,
    stop: (f: Fact) => `Stop taking ${f.name}.`,
    change: (f: Fact) => `${f.name}: the dose changed${f.previousDose ? ` from ${f.previousDose}` : ""}${f.dose ? ` to ${f.dose}` : ""}${f.frequency ? `, ${f.frequency}` : ""}. Take the new dose now.`,
    continue: (f: Fact) => `Keep taking ${f.name}${f.dose ? ` ${f.dose}` : ""}${f.frequency ? `, ${f.frequency}` : ""}.`,
    test: (f: Fact) => `Test: ${f.label}.`,
    referral: (f: Fact) => `${f.label}.`,
    home: (f: Fact) => `${f.label[0].toUpperCase()}${f.label.slice(1)}.`,
    next: (f: Fact) => `Come back ${f.when}${f.name ? ` to see ${f.name}` : ""}.`,
    warning: (f: Fact) => `${f.label[0].toUpperCase()}${f.label.slice(1)}: ${f.warnAction === "emergency" ? "call 911 or go to the emergency room" : f.warnAction === "urgent" ? "get seen today" : "call us"}.`,
  },
  es: {
    why: (f: Fact) => `Vino por: ${f.label}.`,
    found: (f: Fact) => `Encontramos: ${f.label}.`,
    start: (f: Fact) => `Medicina nueva: ${f.name}${f.dose ? ` ${f.dose}` : ""}${f.frequency ? `, ${f.frequency}` : ""}${f.duration ? `, ${f.duration}` : ""}.`,
    stop: (f: Fact) => `Deje de tomar ${f.name}.`,
    change: (f: Fact) => `${f.name}: la dosis cambió${f.previousDose ? ` de ${f.previousDose}` : ""}${f.dose ? ` a ${f.dose}` : ""}${f.frequency ? `, ${f.frequency}` : ""}. Ahora tome la dosis nueva.`,
    continue: (f: Fact) => `Siga tomando ${f.name}${f.dose ? ` ${f.dose}` : ""}${f.frequency ? `, ${f.frequency}` : ""}.`,
    test: (f: Fact) => `Prueba: ${f.label}.`,
    referral: (f: Fact) => `Referido: ${f.name}${f.when ? `, ${f.when}` : ""}.`,
    home: (f: Fact) => `En casa: ${f.label}.`,
    next: (f: Fact) => `Regrese ${f.when}${f.name ? ` con ${f.name}` : ""}.`,
    warning: (f: Fact) => `${f.label}: ${f.warnAction === "emergency" ? "llame al 911 o vaya a la sala de emergencias" : f.warnAction === "urgent" ? "busque atención hoy" : "llámenos"}.`,
  },
};

/** A summary built from the facts by templates. Not plain language: a stand-in until keys are added. */
export function templateSummary(facts: Fact[], language: Language, audience: Audience): Raw {
  void audience;
  const t = T[language];
  const out: Record<SectionKey, Array<{ text: string; facts: string[] }>> = { why: [], found: [], medicines: [], tests: [], home: [], next: [], warning: [] };
  for (const f of facts) {
    const one = (k: SectionKey, text: string) => out[k].push({ text, facts: [f.id] });
    if (f.kind === "reason") one("why", t.why(f));
    else if (f.kind === "finding") one("found", t.found(f));
    else if (f.kind === "medicine") one("medicines", t[f.action ?? "continue"](f));
    else if (f.kind === "test") one("tests", t.test(f));
    else if (f.kind === "referral") one("tests", t.referral(f));
    else if (f.kind === "home_care") one("home", t.home(f));
    else if (f.kind === "follow_up") one("next", t.next(f));
    else if (f.kind === "warning") one("warning", t.warning(f));
  }
  return { sections: (Object.keys(out) as SectionKey[]).map((key) => ({ key, sentences: out[key] })) };
}
