import Link from "next/link";
import { notFound } from "next/navigation";
import { GraduationCap, ArrowRight, ShieldCheck } from "@phosphor-icons/react/dist/ssr";
import { ApiClient } from "@/lib/api";

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const res = await ApiClient.getStorefront(slug);
  if (!res.success) {
    return { title: "Institution Not Found" };
  }
  const name = res.tenant.name;
  return {
    title: `${name} | Online Courses & Certifications`,
    description: `Official course catalog and online academy for ${name}. Explore verified courses, self-paced syllabus, and instant certification.`
  };
}

export default async function StorefrontLayout({ children, params }) {
  const { slug } = await params;
  const storefrontRes = await ApiClient.getStorefront(slug);
  if (!storefrontRes.success) {
    notFound();
  }
  const tenant = storefrontRes.tenant;

  return (
    <div className="min-h-[100dvh] bg-background text-foreground flex flex-col font-sans selection:bg-primary selection:text-primary-foreground">
      {/* Top Banner / Announcement */}
      <div className="bg-muted/60 border-b border-border px-4 py-2 text-xs text-center text-muted-foreground flex items-center justify-center gap-2">
        <span className="flex h-2 w-2 rounded-full bg-emerald-500" />
        <span>Open Enrollment: <strong className="text-foreground">Get lifetime access with verifiable completion certificates</strong></span>
      </div>

      {/* Main Navigation */}
      <header className="sticky top-0 z-50 backdrop-blur-md bg-background/85 border-b border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">
          <Link href={`/`} className="flex items-center gap-2.5 sm:gap-3 group min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-primary flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform shrink-0">
              <GraduationCap size={22} weight="bold" className="text-primary-foreground" />
            </div>
            <div className="min-w-0">
              <span className="font-heading font-bold text-sm sm:text-base tracking-tight text-foreground block leading-tight truncate">
                {tenant.name}
              </span>
              <span className="text-[11px] font-medium text-emerald-600 tracking-wider uppercase block truncate">
                Official Academy
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-muted-foreground">
            <Link href="#courses" className="hover:text-foreground transition-colors">Courses</Link>
            <Link href="#curriculum" className="hover:text-foreground transition-colors">Curriculum</Link>
            <Link href="#reviews" className="hover:text-foreground transition-colors">Reviews</Link>
            <Link href="#faq" className="hover:text-foreground transition-colors">FAQ</Link>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <Link
              href="/login"
              className="hidden sm:inline-flex text-xs font-semibold px-4 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              Student Portal
            </Link>
            <Link
              href="#courses"
              className="text-xs font-semibold px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground active:scale-95 transition-all flex items-center gap-1.5 whitespace-nowrap"
            >
              Explore Courses
              <ArrowRight size={14} weight="bold" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main Page Body */}
      <main className="flex-1">
        {children}
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-card/40 py-12 px-4 sm:px-6 lg:px-8 text-muted-foreground text-xs">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <GraduationCap size={20} className="text-primary" />
            <span className="text-foreground font-semibold">{tenant.name}</span>
            <span>· Verified EducationOS Storefront</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <span className="flex items-center gap-1.5 text-foreground">
              <ShieldCheck size={16} className="text-emerald-600" />
              256-bit Encrypted Checkout
            </span>
            <span>30-Day Refund Guarantee</span>
            <span>Self-Paced Learning</span>
          </div>

          <p className="text-muted-foreground">
            © {new Date().getFullYear()} {tenant.name}. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
