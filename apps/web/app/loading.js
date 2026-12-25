export default function AppLoading() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-8">
      <div className="flex flex-col items-center gap-3 text-muted-foreground">
        <div className="h-8 w-8 rounded-full border-2 border-border border-t-primary animate-spin" />
        <span className="text-xs font-mono tracking-wide">Loading...</span>
      </div>
    </div>
  );
}
