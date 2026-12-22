import { cn } from "@/lib/cn";

type BrandLogoProps = {
  alt?: string;
  className?: string;
};

export function BrandLogo({ alt = "", className }: BrandLogoProps) {
  const styles = cn("h-8 w-auto min-w-0 object-contain object-left", className);
  return (
    <>
      <img
        src="/logo-dark.svg"
        width={356}
        height={364}
        alt={alt}
        draggable={false}
        className={cn(styles, "dark:hidden")}
      />
      <img
        src="/logo-light.svg"
        width={1790}
        height={360}
        alt={alt}
        draggable={false}
        className={cn(styles, "hidden dark:block")}
      />
    </>
  );
}
