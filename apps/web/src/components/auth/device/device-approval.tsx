import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { AuthPage } from "@/components/auth/auth-page";
import { formatDeviceCode } from "@/components/auth/device-code";
import { Button } from "@/components/ui/button";
import { useGetDeviceRequest } from "@/hooks/queries/device/use-get-device-request";
import { authClient } from "@/lib/auth-client";
import { toast } from "@/lib/toast";
import { deviceAppName } from "./device-app-name";

export type DeviceDecision = "approve" | "deny";

type DeviceApprovalProps = {
  userCode: string;
  user: { id: string; email: string };
  onDecided: (decision: DeviceDecision) => void;
};

export function DeviceApproval({
  userCode,
  user,
  onDecided,
}: DeviceApprovalProps) {
  const { t } = useTranslation();
  const request = useGetDeviceRequest(userCode, user.id);
  const [pending, setPending] = useState<DeviceDecision | null>(null);

  if (request.isPending) {
    return (
      <AuthPage title={t("auth:device.approve.title")}>
        <AuthFormSkeleton />
      </AuthPage>
    );
  }

  if (request.isError) {
    return (
      <AuthPage
        title={t("auth:device.approve.title")}
        description={
          <span role="alert">{t("auth:device.approve.loadFailed")}</span>
        }
      >
        <Button
          size="lg"
          className="w-full"
          loading={request.isFetching}
          onClick={() => void request.refetch()}
        >
          {t("common:error.tryAgain")}
        </Button>
      </AuthPage>
    );
  }

  if (!request.data) {
    return (
      <AuthPage
        title={t("auth:device.unavailable.title")}
        description={
          <span role="alert">{t("auth:device.unavailable.description")}</span>
        }
      >
        <Button size="lg" className="w-full" render={<Link to="/device" />}>
          {t("auth:device.missing.enterCode")}
        </Button>
      </AuthPage>
    );
  }

  const decide = async (decision: DeviceDecision) => {
    setPending(decision);
    try {
      const response =
        decision === "approve"
          ? await authClient.device.approve({ userCode })
          : await authClient.device.deny({ userCode });
      if (response.error) {
        toast.error(
          response.error.error_description ?? t("auth:device.approve.failed"),
        );
        setPending(null);
        return;
      }
      onDecided(decision);
    } catch {
      toast.error(t("auth:device.approve.failed"));
      setPending(null);
    }
  };

  return (
    <AuthPage
      title={t("auth:device.approve.title")}
      description={t("auth:device.approve.description", {
        app: deviceAppName(request.data.clientId, t),
        email: user.email,
      })}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-2 rounded-xl border border-border px-4 py-5 dark:bg-input/16">
          <p className="text-muted-foreground text-xs">
            {t("auth:device.approve.matchCode")}
          </p>
          <p className="font-mono text-[22px] text-foreground leading-7 tracking-[0.12em]">
            {formatDeviceCode(userCode)}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            size="lg"
            loading={pending === "deny"}
            disabled={pending !== null}
            onClick={() => void decide("deny")}
          >
            {t("auth:device.approve.deny")}
          </Button>
          <Button
            size="lg"
            loading={pending === "approve"}
            disabled={pending !== null}
            onClick={() => void decide("approve")}
          >
            {t("auth:device.approve.approve")}
          </Button>
        </div>
      </div>
    </AuthPage>
  );
}
