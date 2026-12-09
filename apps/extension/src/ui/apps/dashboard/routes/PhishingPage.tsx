import { TALISMAN_WEB_APP_URL } from "@common/constants"
import { isSameException, type PhishingException } from "@core/domains/app/store.phishingExceptions"
import { AlertTriangleIcon } from "@talismn/icons"
import { useQuery } from "@tanstack/react-query"
import { api } from "@ui/api"
import { track } from "@ui/api/track"
import { Button } from "@ui/components/Button"
import { Checkbox } from "@ui/components/Checkbox"
import { notify } from "@ui/components/Notifications"
import { useVirtualScreen } from "@ui/hooks/analytics/screens"
import { TalismanWhiteLogo } from "@ui/theme/logos"
import { type FC, useCallback, useMemo, useState } from "react"
import { Trans, useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

type PhishingPageProps = {
  url: string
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
  const isPageException = !!exception && "url" in exception

  const [rememberedScope, setRememberedScope] = useState<PhishingException | null>(null)
  const remember = !!exception && !!rememberedScope && isSameException(rememberedScope, exception)

  const allowSite = useCallback(async () => {
    if (!exception) return
    try {
      if (!(await api.allowPhishingSite(url, remember, exception))) {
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
  }, [url, isBlockaid, remember, exception, refetch, t])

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
                <div className="mb-4">
                  <Checkbox
                    className="text-grey-600 text-sm"
                    checked={remember}
                    disabled={!exception}
                    onChange={(e) =>
                      setRememberedScope(e.target.checked ? (exception ?? null) : null)
                    }
                  >
                    {isPageException
                      ? t("Don't warn me again for this page")
                      : t("Don't warn me again for this site")}
                  </Checkbox>
                </div>
                <button
                  type="button"
                  className="cursor-pointer text-grey-600 text-sm leading-8 hover:text-body-secondary"
                  onClick={allowSite}
                  disabled={!exception}
                >
                  {t("I trust this site")}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
