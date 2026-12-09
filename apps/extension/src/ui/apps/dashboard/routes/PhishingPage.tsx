import { TALISMAN_WEB_APP_URL } from "@common/constants"
import type { PhishingException } from "@core/domains/app/store.phishingExceptions"
import { AlertTriangleIcon } from "@talismn/icons"
import { useQuery } from "@tanstack/react-query"
import { api } from "@ui/api"
import { track } from "@ui/api/track"
import { Button } from "@ui/components/Button"
import { Modal } from "@ui/components/Modal"
import { ModalDialog } from "@ui/components/ModalDialog"
import { notify } from "@ui/components/Notifications"
import { useVirtualScreen } from "@ui/hooks/analytics/screens"
import { useOpenClose } from "@ui/hooks/useOpenClose"
import { TalismanWhiteLogo } from "@ui/theme/logos"
import { type FC, useCallback, useMemo, useState } from "react"
import { Trans, useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

type PhishingPageProps = {
  url: string
}

type TrustModalProps = {
  exception: PhishingException
  isOpen: boolean
  isSubmitting: boolean
  onClose: () => void
  onTrust: (remember: boolean) => void
}

const TrustModal: FC<TrustModalProps> = ({ exception, isOpen, isSubmitting, onClose, onTrust }) => {
  const { t } = useTranslation()
  const isPage = "url" in exception
  const target = isPage ? exception.url : exception.host

  return (
    <Modal analyticsId="phishing_trust" isOpen={isOpen} onDismiss={onClose}>
      <ModalDialog
        className="h-auto"
        title={isPage ? t("Trust this page?") : t("Trust this site?")}
        onCloseClick={onClose}
      >
        <p className="text-body-secondary">
          <Trans
            t={t}
            components={{ Highlight: <span className="break-words text-body"></span> }}
            defaults="Talisman will stop warning you about <Highlight>{{target}}</Highlight>."
            values={{ target }}
          />
        </p>
        <p className="mt-4 text-body-secondary">
          {t(
            "If you add it to your trusted sites, the warning stays off until you remove it in Settings."
          )}
        </p>
        <div className="mt-12 flex flex-col gap-4">
          <Button disabled={isSubmitting} onClick={() => onTrust(false)}>
            {t("Until I restart my browser")}
          </Button>
          <Button disabled={isSubmitting} onClick={() => onTrust(true)}>
            {t("Add to trusted sites")}
          </Button>
        </div>
      </ModalDialog>
    </Modal>
  )
}

export const PhishingPage: FC<PhishingPageProps> = ({ url }) => {
  const { t } = useTranslation()
  useVirtualScreen("/phishing-page-detected/:url")
  const [searchParams] = useSearchParams()
  const isBlockaid = searchParams.get("source") === "blockaid"
  const { data: exception, refetch } = useQuery({
    queryKey: ["phishingException", url],
    queryFn: () => api.getPhishingException(url),
    staleTime: Number.POSITIVE_INFINITY,
  })
  const { isOpen: isTrustOpen, open: openTrustModal, close: closeTrust } = useOpenClose()
  const [shownScope, setShownScope] = useState<PhishingException | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const openTrust = useCallback(() => {
    if (!exception || isTrustOpen) return
    setShownScope(exception)
    openTrustModal()
  }, [exception, isTrustOpen, openTrustModal])

  const dismissTrust = useCallback(() => {
    if (!isSubmitting) closeTrust()
  }, [isSubmitting, closeTrust])

  const allowSite = useCallback(
    async (remember: boolean) => {
      if (!shownScope || !isTrustOpen || isSubmitting) return
      setIsSubmitting(true)
      try {
        if (!(await api.allowPhishingSite(url, remember, shownScope))) {
          closeTrust()
          setIsSubmitting(false)
          notify({
            type: "warn",
            title: t("The warning changed"),
            subtitle: t("Review it before trusting again."),
          })
          await refetch()
          return
        }
        track("phishing_site_trusted", {
          protection_source: isBlockaid ? "blockaid" : "lists",
          remembered: remember,
        })
        window.location.replace(url)
      } catch (err) {
        setIsSubmitting(false)
        notify({ type: "error", title: t("Failed to trust this site"), cause: err })
      }
    },
    [url, isBlockaid, shownScope, isTrustOpen, isSubmitting, refetch, closeTrust, t]
  )

  const displayUrl = useMemo(() => {
    if (exception && "url" in exception) return exception.url
    try {
      return new URL(url).origin
    } catch {
      return url
    }
  }, [url, exception])

  return (
    <div className="max-h-screen bg-black-tertiary">
      <div className="flex h-screen flex-col items-center justify-center">
        <TalismanWhiteLogo className="my-16 h-16 w-4/12" />
        <div className="flex grow items-center">
          <div className="scrollable scrollable-700 flex flex-col overflow-auto">
            <div className="flex max-w-3xl flex-col items-center gap-16 self-center rounded-lg bg-black-primary p-20 text-center text-body-secondary">
              <AlertTriangleIcon className="inline-block text-[4.8125rem] text-alert-warn" />
              <h1 className="m-0 text-alert-warn text-bold text-xl">{t("Warning")}</h1>
              <div className="font-light text-lg text-white">
                <Trans values={{ displayUrl }} t={t}>
                  <span className="block break-all">{"{{displayUrl}}"}</span> has been reported as a{" "}
                  <span className="block text-alert-warn">malicious site</span>
                </Trans>
              </div>
              <div className="leading-10">
                {isBlockaid ? (
                  t("Blockaid has flagged this website as malicious.")
                ) : (
                  <Trans t={t}>
                    This URL has been reported as a known phishing site on a community maintained
                    list.
                  </Trans>
                )}
              </div>
              <div className="flex w-full flex-col gap-4">
                <a href={TALISMAN_WEB_APP_URL}>
                  <Button className="w-full" primary>
                    {t("Get me out of here")}
                  </Button>
                </a>
                <Button className="w-full" onClick={openTrust} disabled={!exception}>
                  {t("I trust this site")}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
      {shownScope && (
        <TrustModal
          exception={shownScope}
          isOpen={isTrustOpen}
          isSubmitting={isSubmitting}
          onClose={dismissTrust}
          onTrust={allowSite}
        />
      )}
    </div>
  )
}
