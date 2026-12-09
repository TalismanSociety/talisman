import type { PhishingException } from "@core/domains/app/store.phishingExceptions"
import { TrashIcon } from "@talismn/icons"
import { api } from "@ui/api"
import { track } from "@ui/api/track"
import { DashboardLayout } from "@ui/apps/dashboard/layout"
import { HeaderBlock } from "@ui/components/HeaderBlock"
import { IconButton } from "@ui/components/IconButton"
import { notify } from "@ui/components/Notifications"
import { SearchInput } from "@ui/components/SearchInput"
import { Spacer } from "@ui/components/Spacer"
import { usePhishingExceptions } from "@ui/state/phishingExceptions"
import { useCallback, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

type TrustedSite = { label: string; exception: PhishingException }

const useTrustedSites = (search: string): { total: number; matches: TrustedSite[] } => {
  const { hosts, urls } = usePhishingExceptions()

  return useMemo(() => {
    const sites: TrustedSite[] = [
      ...hosts.map((host) => ({ label: host, exception: { host } })),
      ...urls.map((url) => ({ label: url, exception: { url } })),
    ]
    const query = search.trim().toLowerCase()
    const matches = sites
      .filter(({ label }) => label.toLowerCase().includes(query))
      .sort((a, b) => a.label.localeCompare(b.label))
    return { total: sites.length, matches }
  }, [hosts, urls, search])
}

const Content = () => {
  const { t } = useTranslation()
  const [search, setSearch] = useState("")
  const { total, matches } = useTrustedSites(search)

  const removeSite = useCallback(
    async (exception: PhishingException) => {
      try {
        await api.removePhishingException(exception)
        track("phishing_site_untrusted")
      } catch (err) {
        notify({ type: "error", title: t("Failed to remove this site"), cause: err })
      }
    },
    [t]
  )

  return (
    <>
      <HeaderBlock
        title={t("Trusted sites")}
        text={t(
          "Talisman skips phishing warnings for these entries. Remove an entry to see phishing warnings for it again."
        )}
      />
      <Spacer large />
      {!!total && (
        <>
          <SearchInput onChange={setSearch} placeholder={t("Search sites")} />
          <Spacer small />
        </>
      )}
      <div className="flex flex-col gap-4">
        {matches.map(({ label, exception }) => (
          <div
            key={label}
            className="flex items-center justify-between gap-8 rounded bg-grey-850 px-8 py-6"
          >
            <span className="break-all text-body">{label}</span>
            <IconButton
              aria-label={t("Remove {{site}}", { site: label })}
              onClick={() => removeSite(exception)}
            >
              <TrashIcon />
            </IconButton>
          </div>
        ))}
        {!matches.length && (
          <div className="w-full rounded bg-grey-850 p-8 text-body-secondary">
            {total
              ? t("No sites match your search.")
              : t(
                  "No trusted sites yet. Sites you choose not to be warned about again appear here."
                )}
          </div>
        )}
      </div>
    </>
  )
}

export const TrustedSitesPage = () => (
  <DashboardLayout sidebar="settings">
    <Content />
  </DashboardLayout>
)
