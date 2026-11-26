import { after, NextResponse } from "next/server";
import { requireVisitAccess } from "@/lib/auth";
import { errorResponse, parseAudience, parseGrade, parseLanguage, readJsonBody } from "@/lib/http";
import { claimRun, runSummary } from "@/lib/pipeline";
import { getVisit, updateVisit } from "@/lib/store";

export const maxDuration = 120;

/**
 * POST /api/visits/[id]/write: pull out the facts (Text to JSON, once per note),
 * write the summary (M1) and check it. Optional {language, grade, audience}
 * changes the settings first. Returns at once; the page polls GET /api/visits/[id].
 * Owner only. A second request while one is running gets 409.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/visits/[id]/write">) {
  const access = await requireVisitAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  const body = (await readJsonBody(request)) ?? {};
  const language = parseLanguage(body.language);
  const grade = parseGrade(body.grade);
  const audience = parseAudience(body.audience);
  if (!(await claimRun(access.visit.id))) return errorResponse({ title: "Already running", message: "This summary is already being written." }, 409);
  if (language || grade || audience) {
    await updateVisit(access.visit.id, (v) => {
      if (language) v.language = language;
      if (grade) v.grade = grade;
      if (audience) v.audience = audience;
    });
  }
  after(() => runSummary(access.visit.id));
  return NextResponse.json({ visit: await getVisit(access.visit.id) });
}
