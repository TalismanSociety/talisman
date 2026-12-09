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
import { type FC, useCallback, useMemo } from "react"
import { Trans, useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

type PhishingPageProps = {
  url: string
}

type TrustModalProps = {
  exception: PhishingException
  isOpen: boolean
  onClose: () => void
  onTrust: (remember: boolean) => void
}

const TrustModal: FC<TrustModalProps> = ({ exception, isOpen, onClose, onTrust }) => {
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
            components={{ Highlight: <span className="break-all text-body"></span> }}
            defaults="Talisman will stop warning you about <Highlight>{{target}}</Highlight>."
            values={{ target }}
          />
        </p>
        <p className="mt-4 text-body-secondary">
          {t(
            "Add it to your trusted sites to keep trusting it after you restart your browser. You can remove it at any time in Settings."
          )}
        </p>
        <div className="mt-12 grid grid-cols-2 gap-8">
          <Button onClick={() => onTrust(false)}>{t("Only this session")}</Button>
          <Button onClick={() => onTrust(true)}>{t("Add to trusted sites")}</Button>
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
  const { isOpen: isTrustOpen, open: openTrust, close: closeTrust } = useOpenClose()

  const allowSite = useCallback(
    async (remember: boolean) => {
      if (!exception) return
      try {
        if (!(await api.allowPhishingSite(url, remember, exception))) {
          closeTrust()
          await refetch()
          return
        }
        track("phishing_site_trusted", {
          protection_source: isBlockaid ? "blockaid" : "lists",
          remembered: remember,
        })
        window.location.replace(url)
      } catch (err) {
        notify({ type: "error", title: t("Failed to trust this site"), cause: err })
      }
    },
    [url, isBlockaid, exception, refetch, closeTrust, t]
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
              <div className="w-full">
                <a href={TALISMAN_WEB_APP_URL}>
                  <Button className="mb-6 w-full" primary>
                    {t("Get me out of here")}
                  </Button>
                </a>
                <button
                  type="button"
                  className="cursor-pointer text-grey-600 text-sm leading-8 hover:text-body-secondary disabled:cursor-default"
                  onClick={openTrust}
                  disabled={!exception}
                >
                  {t("I trust this site")}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      {exception && (
        <TrustModal
          exception={exception}
          isOpen={isTrustOpen}
          onClose={closeTrust}
          onTrust={allowSite}
        />
      )}
    </div>
  )
}
