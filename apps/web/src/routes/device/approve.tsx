import {
  createFileRoute,
  Link,
  useNavigate,
  useSearch,
} from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod/v4";
import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { AuthPage } from "@/components/auth/auth-page";
import {
  DeviceApproval,
  type DeviceDecision,
} from "@/components/auth/device/device-approval";
import { normalizeDeviceCode } from "@/components/auth/device-code";
import { useSettledSession } from "@/components/auth/use-settled-session";
import PageTitle from "@/components/page-title";
import { Button } from "@/components/ui/button";

const approveSearchSchema = z.object({
  user_code: z.string().optional(),
});

export const Route = createFileRoute("/device/approve")({
  component: DeviceApprovePage,
  validateSearch: approveSearchSchema,
});

function DeviceApprovePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const search = useSearch({ from: "/device/approve" });
  const { session, isLoading: isSessionPending } = useSettledSession();
  const [result, setResult] = useState<DeviceDecision | null>(null);
  const userCode = normalizeDeviceCode(search.user_code);
  const pageTitle = <PageTitle title={t("auth:device.approve.pageTitle")} />;

  if (result) {
    return (
      <>
        {pageTitle}
        <AuthPage
          title={
            result === "approve"
              ? t("auth:device.approved.title")
              : t("auth:device.denied.title")
          }
          description={
            <span role="status">
              {result === "approve"
                ? t("auth:device.approved.description")
                : t("auth:device.denied.description")}
            </span>
          }
        />
      </>
    );
  }

  if (isSessionPending) {
    return (
      <>
        {pageTitle}
        <AuthPage title={t("auth:device.approve.title")}>
          <AuthFormSkeleton />
        </AuthPage>
      </>
    );
  }

  if (!userCode) {
    return (
      <>
        {pageTitle}
        <AuthPage
          title={t("auth:device.missing.title")}
          description={t("auth:device.missing.description")}
        >
          <Button size="lg" className="w-full" render={<Link to="/device" />}>
            {t("auth:device.missing.enterCode")}
          </Button>
        </AuthPage>
      </>
    );
  }

  if (!session?.user) {
    return (
      <>
        {pageTitle}
        <AuthPage
          title={t("auth:device.signIn.title")}
          description={t("auth:device.signIn.description")}
        >
          <Button
            size="lg"
            className="w-full"
            onClick={() =>
              void navigate({
                to: "/auth/sign-in",
                search: {
                  redirect: `/device/approve?user_code=${encodeURIComponent(userCode)}`,
                },
              })
            }
          >
            {t("auth:device.signIn.submit")}
          </Button>
        </AuthPage>
      </>
    );
  }

  return (
    <>
      {pageTitle}
      <DeviceApproval
        userCode={userCode}
        user={session.user}
        onDecided={setResult}
      />
    </>
  );
}
