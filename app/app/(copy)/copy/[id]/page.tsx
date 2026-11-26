import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PrintBar } from "@/components/visit/PrintBar";
import { canView, requirePageUser } from "@/lib/auth";
import { getClinic } from "@/lib/clinic";
import { DISCLAIMER, DOC_TITLE, sectionTitle } from "@/lib/safety";
import { getVisit } from "@/lib/store";

const LOCALE = { en: "en-US", es: "es-US" } as const;

function longDay(day: string, language: "en" | "es"): string {
  const m = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return day;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString(LOCALE[language], { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** The patient copy: plain page, print-ready. Only an approved summary is shown without a draft banner. */
export default async function CopyPage({ params }: PageProps<"/copy/[id]">) {
  await connection();
  const user = await requirePageUser();
  const { id } = await params;
  const visit = await getVisit(id);
  if (!visit || !canView(user, visit) || !visit.draft.result) notFound();
  const d = visit.draft.result;
  const clinic = getClinic();
  const es = d.language === "es";
  const text = [
    DOC_TITLE[d.language],
    `${visit.patient.name} · ${longDay(visit.visitDate, d.language)}`,
    ...d.sections.filter((s) => s.sentences.length).flatMap((s) => ["", sectionTitle(d.language, s.key, d.audience), ...s.sentences.map((x) => `- ${x.text}`)]),
    "",
    ...d.safety,
  ].join("\n");

  return (
    <div lang={d.language} className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-6 py-10 print:max-w-none print:px-0 print:py-0">
      <PrintBar text={text} approved={Boolean(visit.approved)} backHref={`/visits/${visit.id}`} />
      {!visit.approved ? (
        <p className="rounded-[16px] border border-ink p-4 text-[15px] font-medium">Draft: not approved yet. Do not give this to the patient.</p>
      ) : null}
      <header className="flex flex-col gap-2 border-b border-fog pb-6">
        <p className="text-[14px] text-graphite">{clinic.name}</p>
        <h1 className="font-serif text-[40px] leading-[1.1] tracking-[-0.03em]">{DOC_TITLE[d.language]}</h1>
        <p className="text-[18px]">
          {visit.patient.name} · {longDay(visit.visitDate, d.language)}
        </p>
        <p className="text-[14px] text-graphite">
          {es ? "Atendido por" : "Seen by"} {visit.provider.name}, {visit.provider.credentials}
        </p>
      </header>
      {d.sections
        .filter((s) => s.sentences.length)
        .map((s) => (
          <section key={s.key} className="flex flex-col gap-3 break-inside-avoid">
            <h2 className="text-[22px] font-medium tracking-[-0.02em]">{sectionTitle(d.language, s.key, d.audience)}</h2>
            <ul className="flex flex-col gap-2">
              {s.sentences.map((x) => (
                <li key={x.id} className="flex gap-3 text-[19px] leading-relaxed">
                  <span aria-hidden className="mt-[14px] h-1.5 w-1.5 shrink-0 rounded-full bg-ink" />
                  <span>{x.text}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      <section className="flex flex-col gap-2 rounded-[16px] border-2 border-ink p-5 break-inside-avoid">
        {d.safety.map((line) => (
          <p key={line} className="text-[19px] font-medium">
            {line}
          </p>
        ))}
      </section>
      <footer className="flex flex-col gap-1 border-t border-fog pt-4 text-[13px] text-graphite">
        <p>{DISCLAIMER[d.language]}</p>
        {visit.approved ? (
          <p>
            {es ? "Revisado y aprobado por" : "Reviewed and approved by"} {visit.approved.by}.
          </p>
        ) : null}
      </footer>
    </div>
  );
}
