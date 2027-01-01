import { cn } from "@/lib/utils";

export function Logo({ className, withText = true }: { className?: string; withText?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <img
        src="/favicon.png"
        alt=""
        width={32}
        height={32}
        className="size-8 shrink-0 rounded-md object-cover"
      />
      {withText ? <span>UzConnect Git</span> : null}
    </span>
  );
}
