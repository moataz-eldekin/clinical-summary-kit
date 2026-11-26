import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { isDemoMode, MAX_NOTE_CHARS } from "@/lib/config";
import { errorResponse, parseAudience, parseGrade, parseLanguage, readJsonBody } from "@/lib/http";
import { loadSample } from "@/lib/samples";
import { getProvider, saveVisit } from "@/lib/store";
import type { Visit } from "@/lib/types";

const day = (v: unknown) => {
  const s = String(v ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
};
/**
 * POST /api/visits: add a visit (providers only).
 *   {sample: "<slug>"}  loads a sample visit from test-data/visits/
 *   {patientName, dob?, sex?, visitDate, setting, language, grade, audience, note}
 */
export async function POST(request: Request) {
  const user = await requireApiUser("provider");
  if (user instanceof NextResponse) return user;
  const provider = await getProvider(user.id);
  if (!provider) return errorResponse({ title: "Not allowed", message: "Only providers can add visits." }, 403);
  const body = await readJsonBody(request);
  if (!body) return errorResponse({ title: "Check the form", message: "Send the visit as JSON." });

  let fields: Pick<Visit, "patient" | "visitDate" | "setting" | "language" | "grade" | "audience" | "note" | "sample">;
  if (typeof body.sample === "string") {
    const loaded = await loadSample(body.sample);
    if (!loaded) return errorResponse({ title: "Not found", message: "That sample visit does not exist." }, 404);
    const v = loaded.visit;
    fields = { patient: v.patient, visitDate: v.visitDate, setting: v.setting, language: v.language, grade: v.grade, audience: v.audience, note: loaded.note, sample: v.slug };
  } else {
    const name = String(body.patientName ?? "").trim().slice(0, 120);
    const note = String(body.note ?? "").replace(/\r\n/g, "\n").trim();
    const visitDate = day(body.visitDate);
    const language = parseLanguage(body.language);
    const grade = parseGrade(body.grade);
    const audience = parseAudience(body.audience);
    if (!name) return errorResponse({ title: "Check the form", message: "Add the patient's name." });
    if (!visitDate) return errorResponse({ title: "Check the form", message: "Add the visit date." });
    if (note.length < 40) return errorResponse({ title: "Check the form", message: "Paste the visit note (at least a few lines)." });
    if (note.length > MAX_NOTE_CHARS) return errorResponse({ title: "Note too long", message: `Notes can be up to ${MAX_NOTE_CHARS.toLocaleString()} characters.` });
    if (!language || !grade || !audience) return errorResponse({ title: "Check the form", message: "Choose the language, reading level and who the summary is for." });
    fields = {
      patient: { name, dob: day(body.dob), sex: String(body.sex ?? "").trim().slice(0, 20) || undefined },
      visitDate,
      setting: String(body.setting ?? "").trim().slice(0, 60) || "Clinic visit",
      language,
      grade,
      audience,
      note,
    };
  }
  const now = new Date().toISOString();
  const visit: Visit = {
    id: randomUUID(),
    createdAt: now,
    updatedAt: now,
    demo: isDemoMode(),
    provider: { id: provider.id, name: provider.name, credentials: provider.credentials, specialty: provider.specialty },
    ...fields,
    draft: { status: "idle" },
    calls: [],
  };
  await saveVisit(visit);
  return NextResponse.json({ id: visit.id }, { status: 201 });
}
