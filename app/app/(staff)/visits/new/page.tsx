import { connection } from "next/server";
import { NewVisitForm } from "@/components/visit/NewVisitForm";
import { PageHeading } from "@/components/ui/Card";
import { requirePageUser } from "@/lib/auth";
import { listSamples } from "@/lib/samples";

export default async function NewVisitPage() {
  await connection();
  await requirePageUser("provider");
  const samples = await listSamples();
  return (
    <div className="flex flex-col">
      <section className="mx-auto w-full max-w-[1200px] px-6 pt-10 pb-12">
        <PageHeading before="New visit" highlight="summary">
          Paste the visit note, then choose the language and reading level. You review and approve the summary before the patient gets it.
        </PageHeading>
      </section>
      <section className="bg-cream">
        <div className="mx-auto w-full max-w-[880px] px-6 py-12">
          <NewVisitForm samples={samples} />
        </div>
      </section>
    </div>
  );
}
