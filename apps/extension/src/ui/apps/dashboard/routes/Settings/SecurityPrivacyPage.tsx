import { IS_FIREFOX } from "@common/constants"
import {
  ActivityIcon,
  AlertCircleIcon,
  ChevronRightIcon,
  ClockIcon,
  CoinsIcon,
  GlobeIcon,
  InfoIcon,
  LockIcon,
  ShieldOkIcon,
  ShieldZapIcon,
} from "@talismn/icons"
import { DashboardLayout } from "@ui/apps/dashboard/layout"
import { CtaButton } from "@ui/components/CtaButton"
import { HeaderBlock } from "@ui/components/HeaderBlock"
import { Setting } from "@ui/components/Setting"
import { Spacer } from "@ui/components/Spacer"
import { Toggle } from "@ui/components/Toggle"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { useMnemonicsAllBackedUp } from "@ui/hooks/useMnemonicsAllBackedUp"
import { useFeatureFlag } from "@ui/state/remoteConfig"
import { useSetting } from "@ui/state/settings"
import { Trans, useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { QuickUnlockSetting } from "./QuickUnlockSetting"

const Content = () => {
  const { t } = useTranslation()
  const [useAnalyticsTracking, setUseAnalyticsTracking] = useSetting("useAnalyticsTracking")
  const [useErrorTracking, setUseErrorTracking] = useSetting("useErrorTracking")
  const [autoRiskScan, setAutoRiskScan] = useSetting("autoRiskScan")
  const [autoDappScan, setAutoDappScan] = useSetting("autoDappScan")
  const [autoTokenScan, setAutoTokenScan] = useSetting("autoTokenScan")
  const navigate = useNavigate()

  const withRiskAnalysis = useFeatureFlag("RISK_ANALYSIS_V2")
  const withDappScan = useFeatureFlag("BLOCKAID_DAPP_SCAN_V2")
  const withTokenScan = useFeatureFlag("BLOCKAID_TOKEN_SCAN")

  const allBackedUp = useMnemonicsAllBackedUp()

  return (
    <>
      <HeaderBlock
        title={t("Security and Privacy")}
        text={t("Control security and privacy preferences")}
      />
      <Spacer large />
      <div className="flex flex-col gap-4">
        <CtaButton
          iconLeft={LockIcon}
          iconRight={ChevronRightIcon}
          title={t("Change password")}
          data-testid="change-password-button"
          subtitle={
            allBackedUp
              ? t("Change your Talisman password")
              : t("Please back up your recovery phrase before you change your password.")
          }
          to={`/settings/security-privacy-settings/change-password`}
          disabled={!allBackedUp}
        />
        <CtaButton
          iconLeft={ClockIcon}
          iconRight={ChevronRightIcon}
          title={t("Auto-lock timer")}
          subtitle={t("Set a timer to automatically lock your Talisman wallet")}
          to={`/settings/security-privacy-settings/autolock`}
        />
        <CtaButton
          iconLeft={ShieldOkIcon}
          iconRight={ChevronRightIcon}
          title={t("Trusted sites")}
          subtitle={t("Sites you chose to open despite a malicious site warning")}
          to={`/settings/security-privacy-settings/trusted-sites`}
        />
        <QuickUnlockSetting />
        {withRiskAnalysis && (
          <Setting
            iconLeft={ShieldZapIcon}
            title={
              <span className="inline-flex items-center gap-[0.3em]">
                <span>{t("Auto risk scan")}</span>
                <Tooltip>
                  <TooltipTrigger className="inline-block">
                    <InfoIcon />
                  </TooltipTrigger>
                  <TooltipContent>
                    {t(
                      "This service is only available for some Ethereum networks and Solana, please visit Blockaid website for more information."
                    )}
                  </TooltipContent>
                </Tooltip>
              </span>
            }
            subtitle={
              <Trans t={t}>
                Automatically assess risks of transactions via{" "}
                <a
                  className="text-grey-200 hover:text-body"
                  href="https://blockaid.io"
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Blockaid
                </a>
              </Trans>
            }
          >
            <Toggle checked={autoRiskScan} onChange={(e) => setAutoRiskScan(e.target.checked)} />
          </Setting>
        )}
        {withDappScan && (
          <Setting
            iconLeft={GlobeIcon}
            title={t("Malicious site protection")}
            subtitle={
              <Trans t={t}>
                Block sites identified as malicious by{" "}
                <a
                  className="text-grey-200 hover:text-body"
                  href="https://blockaid.io"
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Blockaid
                </a>
              </Trans>
            }
          >
            <Toggle checked={autoDappScan} onChange={(e) => setAutoDappScan(e.target.checked)} />
          </Setting>
        )}
        {withTokenScan && (
          <Setting
            iconLeft={CoinsIcon}
            title={
              <span className="inline-flex items-center gap-[0.3em]">
                <span>{t("Token risk scan")}</span>
                <Tooltip>
                  <TooltipTrigger className="inline-block">
                    <InfoIcon />
                  </TooltipTrigger>
                  <TooltipContent>
                    {t(
                      "This service is only available for tokens on Solana and major Ethereum networks."
                    )}
                  </TooltipContent>
                </Tooltip>
              </span>
            }
            subtitle={
              <Trans t={t}>
                Assess token risks via{" "}
                <a
                  className="text-grey-200 hover:text-body"
                  href="https://blockaid.io"
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Blockaid
                </a>
              </Trans>
            }
          >
            <Toggle checked={autoTokenScan} onChange={(e) => setAutoTokenScan(e.target.checked)} />
          </Setting>
        )}
        {!IS_FIREFOX && (
          <>
            <Setting
              iconLeft={AlertCircleIcon}
              title={t("Error reporting")}
              subtitle={
                <Trans t={t}>
                  Send anonymised error reports to Talisman (via{" "}
                  <a
                    className="text-grey-200 hover:text-body"
                    href="https://posthog.com"
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    PostHog
                  </a>
                  )
                </Trans>
              }
            >
              <Toggle
                checked={useErrorTracking}
                onChange={(e) => setUseErrorTracking(e.target.checked)}
              />
            </Setting>
            <Setting
              iconLeft={ActivityIcon}
              title={t("Analytics")}
              subtitle={
                <Trans t={t}>
                  Opt in to collection of anonymised usage data.{" "}
                  <button
                    type="button"
                    className="text-grey-200 hover:text-body"
                    onClick={() => navigate("/settings/analytics")}
                  >
                    Learn More
                  </button>
                </Trans>
              }
            >
              <Toggle
                checked={useAnalyticsTracking}
                onChange={(e) => setUseAnalyticsTracking(e.target.checked)}
              />
            </Setting>
          </>
        )}
      </div>
    </>
  )
}

export const SecurityPrivacyPage = () => (
  <DashboardLayout sidebar="settings">
    <Content />
  </DashboardLayout>
)
