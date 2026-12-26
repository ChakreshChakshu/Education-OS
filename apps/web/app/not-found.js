import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-6 py-16">
      <div className="max-w-md w-full rounded-2xl border border-border bg-card p-8 text-center space-y-5 shadow-lg">
        <div className="space-y-2">
          <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground">404</p>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Page not found</h1>
          <p className="text-sm text-muted-foreground">
            The page you requested does not exist or has been moved.
          </p>
        </div>
        <div className="flex items-center justify-center gap-3">
          <Button asChild>
            <Link href="/">Go Home</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/catalog">Browse Catalog</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
