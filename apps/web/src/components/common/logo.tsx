import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import useProjectStore from "@/store/project";
import { BrandLogo } from "./brand-logo";

type LogoProps = {
  className?: string;
};

export function Logo({ className = "" }: LogoProps) {
  const { t } = useTranslation();
  const { setProject } = useProjectStore();

  return (
    <Link
      onClick={() => {
        setProject(undefined);
      }}
      to="/dashboard"
      className={`w-auto ${className}`}
    >
      <BrandLogo alt={t("common:appName")} />
    </Link>
  );
}
