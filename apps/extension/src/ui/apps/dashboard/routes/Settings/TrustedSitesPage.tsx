import type { PhishingException } from "@core/domains/app/store.phishingExceptions"
import { TrashIcon } from "@talismn/icons"
import { api } from "@ui/api"
import { track } from "@ui/api/track"
import { DashboardLayout } from "@ui/apps/dashboard/layout"
import { Button } from "@ui/components/Button"
import { HeaderBlock } from "@ui/components/HeaderBlock"
import { IconButton } from "@ui/components/IconButton"
import { Modal } from "@ui/components/Modal"
import { ModalDialog } from "@ui/components/ModalDialog"
import { notify } from "@ui/components/Notifications"
import { SearchInput } from "@ui/components/SearchInput"
import { Spacer } from "@ui/components/Spacer"
import { useOpenClose } from "@ui/hooks/useOpenClose"
import { usePhishingExceptions } from "@ui/state/phishingExceptions"
import { type FC, useCallback, useMemo, useState } from "react"
import { Trans, useTranslation } from "react-i18next"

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

type Removal = { site: TrustedSite } | { all: true }

type ConfirmRemoveModalProps = {
  removal: Removal | null
  isOpen: boolean
  onCancel: () => void
  onConfirm: () => void
}

const ConfirmRemoveModal: FC<ConfirmRemoveModalProps> = ({
  removal,
  isOpen,
  onCancel,
  onConfirm,
}) => {
  const { t } = useTranslation()
  const site = removal && "site" in removal ? removal.site : null

  return (
    <Modal analyticsId="trusted_site_remove" isOpen={isOpen} onDismiss={onCancel}>
      <ModalDialog
        className="h-auto"
        title={site ? t("Remove trusted site") : t("Remove all trusted sites")}
        onCloseClick={onCancel}
      >
        <div className="text-body-secondary text-sm">
          <p>
            {site ? (
              <Trans
                t={t}
                defaults="Confirm to remove <Highlight>{{site}}</Highlight> from your trusted sites."
                components={{ Highlight: <span className="break-all text-body" /> }}
                values={{ site: site.label }}
              />
            ) : (
              t("Confirm to remove every site from your trusted sites.")
            )}
          </p>
          <p className="mt-4">
            {site
              ? t("Talisman will warn you about it again.")
              : t("Talisman will warn you about them again.")}
          </p>
          <div className="mt-8 grid grid-cols-2 gap-8">
            <Button onClick={onCancel}>{t("Cancel")}</Button>
            <Button primary disabled={!isOpen} onClick={onConfirm}>
              {site ? t("Remove") : t("Remove all")}
            </Button>
          </div>
        </div>
      </ModalDialog>
    </Modal>
  )
}

const remove = async (removal: Removal) => {
  if ("site" in removal) {
    await api.removePhishingException(removal.site.exception)
    track("phishing_site_untrusted")
  } else {
    await api.removeAllPhishingExceptions()
    track("phishing_sites_all_untrusted")
  }
}

const Content = () => {
  const { t } = useTranslation()
  const [search, setSearch] = useState("")
  const { total, matches } = useTrustedSites(search)
  const [removal, setRemoval] = useState<Removal | null>(null)
  const [isRemovingAll, setIsRemovingAll] = useState(false)
  const { isOpen: isConfirmOpen, open: openConfirm, close: closeConfirm } = useOpenClose()

  const askToRemove = useCallback(
    (removal: Removal) => {
      setRemoval(removal)
      openConfirm()
    },
    [openConfirm]
  )

  const confirmRemoval = useCallback(async () => {
    if (!removal || !isConfirmOpen) return
    closeConfirm()
    const isAll = !("site" in removal)
    if (isAll) setIsRemovingAll(true)
    try {
      await remove(removal)
    } catch (err) {
      notify({
        type: "error",
        title:
          "site" in removal ? t("Failed to remove this site") : t("Failed to remove all sites"),
        cause: err,
      })
    } finally {
      if (isAll) setIsRemovingAll(false)
    }
  }, [removal, isConfirmOpen, closeConfirm, t])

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
          <div className="flex justify-end py-4">
            <button
              type="button"
              className="text-grey-500 text-xs enabled:hover:text-body disabled:text-body-disabled"
              disabled={isRemovingAll}
              onClick={() => askToRemove({ all: true })}
            >
              {t("Remove all")}
            </button>
          </div>
        </>
      )}
      <div className="flex flex-col gap-4">
        {matches.map((site) => (
          <div
            key={site.label}
            className="flex items-center justify-between gap-8 rounded bg-grey-850 px-8 py-6"
          >
            <span className="break-all text-body">{site.label}</span>
            <IconButton
              aria-label={t("Remove {{site}}", { site: site.label })}
              onClick={() => askToRemove({ site })}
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
      <ConfirmRemoveModal
        removal={removal}
        isOpen={isConfirmOpen}
        onCancel={closeConfirm}
        onConfirm={confirmRemoval}
      />
    </>
  )
}

export const TrustedSitesPage = () => (
  <DashboardLayout sidebar="settings">
    <Content />
  </DashboardLayout>
)
