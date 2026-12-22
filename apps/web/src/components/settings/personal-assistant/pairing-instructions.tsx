import { DownloadIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CopyValueButton } from "@/components/project/code-hosting/copy-value-button";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsSection } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function PairingInstructions({ code }: { code?: string }) {
  const { t } = useTranslation();
  return (
    <SettingsSection
      title={t("settings:personalAssistant.setup")}
      description={t("settings:personalAssistant.desktopHint")}
      action={
        <Button
          variant="outline"
          size="sm"
          render={<a href="/hypehub-chat.mjs" download="hypehub-chat.mjs" />}
        >
          <DownloadIcon aria-hidden="true" />
          {t("settings:personalAssistant.download")}
        </Button>
      }
    >
      <SettingsCard>
        <ol className="list-decimal space-y-3 py-4 pe-5 ps-9 text-sm">
          <li>{t("settings:personalAssistant.install")}</li>
          <li>
            {t("settings:personalAssistant.run")}
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-1.5">
              <code className="break-all text-xs">node hypehub-chat.mjs</code>
              <CopyValueButton
                value="node hypehub-chat.mjs"
                label={t("settings:personalAssistant.copyCommand")}
              />
            </div>
          </li>
          <li>
            {t("settings:personalAssistant.paste")}
            {code ? (
              <div role="status" className="mt-2 space-y-2">
                <div className="flex gap-2">
                  <Input
                    aria-label={t("settings:personalAssistant.code")}
                    readOnly
                    value={code}
                    type="password"
                    autoComplete="off"
                    onFocus={(event) => event.target.select()}
                  />
                  <CopyValueButton
                    value={code}
                    label={t("settings:personalAssistant.copyCode")}
                  />
                </div>
                <p className="text-muted-foreground text-xs">
                  {t("settings:personalAssistant.expires")}
                </p>
              </div>
            ) : null}
          </li>
        </ol>
      </SettingsCard>
    </SettingsSection>
  );
}
