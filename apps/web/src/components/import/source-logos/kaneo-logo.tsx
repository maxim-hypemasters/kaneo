import { BrandLogo } from "@/components/common/brand-logo";
import type { SourceLogoProps } from "@/components/import/source-logos/source-logo-size";
import { cn } from "@/lib/cn";

export function KaneoLogo({ size }: SourceLogoProps) {
  return (
    <BrandLogo
      className={cn(
        "shrink-0 dark:object-cover",
        size === "sm" ? "size-[22px]" : "size-7",
      )}
    />
  );
}
