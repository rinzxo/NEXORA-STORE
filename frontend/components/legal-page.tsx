import Link from "next/link";
import { ArrowLeft, FileText, ShieldCheck } from "lucide-react";
import { StorefrontNav } from "@/components/storefront-nav";

type LegalSection = {
  id: string;
  title: string;
  body?: string;
  items?: readonly string[];
  orderedItems?: readonly string[];
};

type LegalPageProps = {
  title: string;
  description: string;
  updatedAt: string;
  sections: readonly LegalSection[];
  documentType: "privacy" | "terms";
};

export function LegalPage({
  title,
  description,
  updatedAt,
  sections,
  documentType,
}: LegalPageProps) {
  const HeroIcon = documentType === "privacy" ? ShieldCheck : FileText;
  const relatedHref = documentType === "privacy" ? "/terms-of-service" : "/privacy-policy";
  const relatedLabel = documentType === "privacy" ? "Syarat & Ketentuan" : "Kebijakan Privasi";

  return (
    <main className="storefront-mobile-shell min-h-screen bg-[linear-gradient(180deg,#f8fbff_0%,#ffffff_28%,#f5f9ff_100%)] text-slate-950">
      <StorefrontNav cartCount={0} />

      <section className="px-4 pb-10 pt-8 sm:px-6 lg:px-8 lg:pb-12">
        <div className="mx-auto max-w-4xl">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full border border-red-100 bg-white px-4 py-2 text-sm font-bold text-red-700 shadow-[0_10px_24px_rgba(220,38,38,0.06)] transition hover:border-red-200 hover:bg-red-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Beranda
          </Link>

          <div className="mt-6 rounded-[30px] border border-red-100 bg-white/94 p-6 shadow-[0_22px_60px_rgba(15,23,42,0.08)] sm:p-8">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full bg-red-50 px-3 py-1.5 text-xs font-black uppercase tracking-[0.18em] text-red-700">
                  <HeroIcon className="h-4 w-4" />
                  Dokumen Legal
                </div>
                <h1 className="mt-4 text-3xl font-black tracking-tight text-slate-950 sm:text-5xl">
                  {title}
                </h1>
                <p className="mt-4 max-w-3xl text-sm font-medium leading-7 text-slate-600 sm:text-base">
                  {description}
                </p>
              </div>
              <div className="legal-updated-card shrink-0 rounded-[22px] px-4 py-3 text-sm font-bold">
                Terakhir diperbarui
                <span className="legal-updated-date mt-1 block text-lg font-black">{updatedAt}</span>
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
            <aside className="h-fit rounded-[24px] border border-slate-200 bg-white p-4 shadow-[0_14px_36px_rgba(15,23,42,0.06)] lg:sticky lg:top-28">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-400">Isi halaman</p>
              <nav className="mt-3 space-y-1">
                {sections.map((section) => (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    className="block rounded-2xl px-3 py-2 text-sm font-bold text-slate-600 transition hover:bg-red-50 hover:text-red-700"
                  >
                    {section.title}
                  </a>
                ))}
              </nav>
              <Link
                href={relatedHref}
                className="mt-4 inline-flex w-full items-center justify-center rounded-full bg-slate-950 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-red-700"
              >
                {relatedLabel}
              </Link>
            </aside>

            <article className="space-y-4">
              {sections.map((section) => (
                <section
                  key={section.id}
                  id={section.id}
                  className="scroll-mt-28 rounded-[24px] border border-slate-200 bg-white p-5 shadow-[0_14px_36px_rgba(15,23,42,0.06)] sm:p-6"
                >
                  <h2 className="text-xl font-black tracking-tight text-slate-950">{section.title}</h2>
                  {section.body ? (
                    <p className="mt-3 text-sm font-medium leading-7 text-slate-600">{section.body}</p>
                  ) : null}
                  {section.items ? (
                    <ul className="mt-4 space-y-3 text-sm font-medium leading-7 text-slate-600">
                      {section.items.map((item) => (
                        <li key={item} className="flex gap-3">
                          <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-red-500" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {section.orderedItems ? (
                    <ol className="mt-4 space-y-3 text-sm font-medium leading-7 text-slate-600">
                      {section.orderedItems.map((item, index) => (
                        <li key={item} className="flex gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-50 text-xs font-black text-red-700">
                            {index + 1}
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                </section>
              ))}
            </article>
          </div>
        </div>
      </section>
    </main>
  );
}
