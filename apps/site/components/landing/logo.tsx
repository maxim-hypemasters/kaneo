import Image from "next/image";

export function Logo() {
  return (
    <span className="inline-flex items-center">
      <Image
        src="/logo-dark.svg"
        alt="HypeHub"
        className="h-8 w-auto dark:hidden"
        width={356}
        height={364}
      />
      <Image
        src="/logo-light.svg"
        alt="HypeHub"
        className="hidden h-7 w-auto dark:block"
        width={1790}
        height={360}
      />
    </span>
  );
}
