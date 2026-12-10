import { PHISHING_PAGE_REDIRECT, TALISMAN_WEBSITE_URL } from "@common/constants"
import type { PhishingSource } from "@core/domains/app/protector/phishingSource"
import type { PhishingException } from "@core/domains/app/store.phishingExceptions"
import { AlertTriangleIcon, ChevronLeftIcon, GlobeIcon, XIcon } from "@talismn/icons"
import { useQuery } from "@tanstack/react-query"
import { api } from "@ui/api"
import { track } from "@ui/api/track"
import { Button } from "@ui/components/Button"
import { notify } from "@ui/components/Notifications"
import { useVirtualScreen } from "@ui/hooks/analytics/screens"
import { TalismanWhiteLogo } from "@ui/theme/logos"
import { cn } from "@ui/util/cn"
import {
  type FC,
  type ReactNode,
  type SVGProps,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { Trans, useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

type PhishingPageProps = {
  url: string
}

/** The flagged URL in a warning route, decoded once so an encoded `/` in it stays encoded. */
export const toPhishingPageUrl = (pathname: string): string | null => {
  const prefix = `${PHISHING_PAGE_REDIRECT}/`
  if (!pathname.startsWith(prefix)) return null
  const segment = pathname.slice(prefix.length)
  if (!segment || segment.includes("/")) return null
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

const isWebUrl = (url: string) =>
  URL.canParse(url) && ["http:", "https:"].includes(new URL(url).protocol)

const HEADER_BUTTON =
  "absolute top-10 rounded-xs text-[1.5rem] text-body-secondary outline-body hover:text-body focus-visible:text-body focus-visible:outline-1"

const CloseLink: FC = () => {
  const { t } = useTranslation()
  return (
    <a
      href={TALISMAN_WEBSITE_URL}
      aria-label={t("Get me out of here")}
      className={cn(HEADER_BUTTON, "right-12")}
    >
      <XIcon />
    </a>
  )
}

const IconBadge: FC<{ icon: FC<SVGProps<SVGSVGElement>> }> = ({ icon: Icon }) => (
  <div className="flex size-24 shrink-0 items-center justify-center rounded-full bg-alert-warn/20 text-[2rem] text-alert-warn">
    <Icon />
  </div>
)

const CardStep: FC<{ isActive: boolean; children: ReactNode }> = ({ isActive, children }) => (
  <div
    inert={!isActive}
    className={cn(
      "relative col-start-1 row-start-1 flex flex-col items-center justify-between gap-12 px-12 pt-20 pb-16",
      !isActive && "invisible"
    )}
  >
    {children}
  </div>
)

type TrustOptionProps = {
  name: string
  title: string
  description: string
  checked: boolean
  disabled: boolean
  onSelect: () => void
}

const TrustOption: FC<TrustOptionProps> = ({
  name,
  title,
  description,
  checked,
  disabled,
  onSelect,
}) => (
  <label
    className={cn(
      "flex cursor-pointer gap-6 rounded border p-7 text-left has-disabled:cursor-default",
      "has-focus-visible:ring-1 has-focus-visible:ring-body",
      checked ? "border-body" : "border-grey-700 hover:border-grey-600"
    )}
  >
    <input
      type="radio"
      name={name}
      checked={checked}
      disabled={disabled}
      onChange={onSelect}
      className="sr-only"
    />
    <span
      className={cn(
        "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border",
        checked ? "border-body" : "border-body-disabled"
      )}
    >
      {checked && <span className="size-4 rounded-full bg-body" />}
    </span>
    <span className="flex flex-col gap-1.5">
      <span className="text-body text-sm">{title}</span>
      <span className="text-body-inactive text-xs">{description}</span>
    </span>
  </label>
)

type TrustStepProps = {
  exception: PhishingException
  isActive: boolean
  isSubmitting: boolean
  remember: boolean
  onRememberChange: (remember: boolean) => void
  onBack: () => void
  onTrust: () => void
}

const TrustStep: FC<TrustStepProps> = ({
  exception,
  isActive,
  isSubmitting,
  remember,
  onRememberChange,
  onBack,
  onTrust,
}) => {
  const { t } = useTranslation()
  const headingId = useId()
  const radioName = useId()
  const options = useRef<HTMLDivElement>(null)
  const isPage = "url" in exception

  useEffect(() => {
    if (isActive) options.current?.querySelector<HTMLInputElement>("input:checked")?.focus()
  }, [isActive])

  useEffect(() => {
    if (!isActive) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onBack()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [isActive, onBack])

  return (
    <CardStep isActive={isActive}>
      <button
        type="button"
        aria-label={t("Back")}
        disabled={isSubmitting}
        onClick={onBack}
        className={cn(HEADER_BUTTON, "left-12")}
      >
        <ChevronLeftIcon />
      </button>
      <CloseLink />
      <div className="flex w-full flex-col items-center gap-8">
        <IconBadge icon={GlobeIcon} />
        <h1 id={headingId} className="m-0 font-normal text-alert-warn text-lg">
          {isPage ? t("Trust this page?") : t("Trust this site?")}
        </h1>
        {isPage && <p className="break-all text-body-secondary text-xs">{exception.url}</p>}
        <div
          ref={options}
          role="radiogroup"
          aria-labelledby={headingId}
          className="flex w-full flex-col gap-4"
        >
          <TrustOption
            name={radioName}
            title={t("Just this session")}
            description={t("Warning comes back after you restart your browser")}
            checked={!remember}
            disabled={isSubmitting}
            onSelect={() => onRememberChange(false)}
          />
          <TrustOption
            name={radioName}
            title={isPage ? t("Always trust this page") : t("Always trust this site")}
            description={t("Adds it to trusted sites · remove it any time in Settings")}
            checked={remember}
            disabled={isSubmitting}
            onSelect={() => onRememberChange(true)}
          />
        </div>
      </div>
      <Button className="w-full shrink-0" primary processing={isSubmitting} onClick={onTrust}>
        {t("Continue to site")}
      </Button>
    </CardStep>
  )
}

type WarningStepProps = {
  displayUrl: string
  isBlockaid: boolean
  canTrust: boolean
  isActive: boolean
  onTrustClick: () => void
}

const WarningStep: FC<WarningStepProps> = ({
  displayUrl,
  isBlockaid,
  canTrust,
  isActive,
  onTrustClick,
}) => {
  const { t } = useTranslation()
  const trustLink = useRef<HTMLButtonElement>(null)
  const wasHidden = useRef(false)

  useEffect(() => {
    if (!isActive) wasHidden.current = true
    else if (wasHidden.current) trustLink.current?.focus()
  }, [isActive])

  return (
    <CardStep isActive={isActive}>
      <CloseLink />
      <div className="flex w-full flex-col items-center gap-8">
        <IconBadge icon={AlertTriangleIcon} />
        <div className="flex flex-col items-center gap-6">
          <h1 className="m-0 pb-3 font-normal text-alert-warn text-lg">{t("Warning")}</h1>
          <div className="text-base text-body">
            <Trans values={{ displayUrl }} t={t}>
              <span className="break-all">{"{{displayUrl}}"}</span> has been reported as a{" "}
              <span className="block text-alert-warn">malicious site</span>
            </Trans>
          </div>
          <div className="max-w-[24rem] text-body-inactive text-xs">
            {isBlockaid ? (
              t("Blockaid has flagged this website as malicious.")
            ) : (
              <Trans t={t}>
                This URL has been reported as a known phishing site on a community maintained list.
              </Trans>
            )}
          </div>
        </div>
      </div>
      <div className="flex w-full shrink-0 flex-col items-center gap-10">
        <a href={TALISMAN_WEBSITE_URL} className="w-full">
          <Button className="w-full" primary>
            {t("Get me out of here")}
          </Button>
        </a>
        <button
          ref={trustLink}
          type="button"
          disabled={!canTrust}
          onClick={onTrustClick}
          className="text-base text-body-secondary hover:text-body focus-visible:text-body disabled:text-body-disabled"
        >
          {t("I trust this site")}
        </button>
      </div>
    </CardStep>
  )
}

export const PhishingPage: FC<PhishingPageProps> = ({ url }) => {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const source: PhishingSource = searchParams.get("source") === "blockaid" ? "blockaid" : "lists"
  const isBlockaid = source === "blockaid"
  const { data: exception, refetch } = useQuery({
    queryKey: ["phishingException", url, source],
    queryFn: () => api.getPhishingException(url, source),
    staleTime: Number.POSITIVE_INFINITY,
  })
  const [shownScope, setShownScope] = useState<PhishingException | null>(null)
  const [remember, setRemember] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  useVirtualScreen(
    shownScope ? "/phishing-page-detected/:url/trust" : "/phishing-page-detected/:url"
  )

  const isNoLongerFlagged = exception === null && isWebUrl(url)

  const openTrust = useCallback(() => {
    if (isNoLongerFlagged) return window.location.replace(url)
    if (!exception) return
    setRemember(false)
    setShownScope(exception)
  }, [exception, isNoLongerFlagged, url])

  const trustScope = shownScope ?? exception

  const backToWarning = useCallback(() => {
    if (!isSubmitting) setShownScope(null)
  }, [isSubmitting])

  const allowSite = useCallback(async () => {
    if (!shownScope || isSubmitting) return
    setIsSubmitting(true)
    try {
      if (!(await api.allowPhishingSite(url, source, remember, shownScope))) {
        const { data: scope } = await refetch()
        if (scope === null && isWebUrl(url)) return window.location.replace(url)
        setShownScope(null)
        setIsSubmitting(false)
        notify({
          type: "warn",
          title: t("The warning changed"),
          subtitle: t("Review it before trusting again."),
        })
        return
      }
      track("phishing_site_trusted", {
        protection_source: source,
        remembered: remember,
      })
      window.location.replace(url)
    } catch (err) {
      setIsSubmitting(false)
      notify({ type: "error", title: t("Failed to trust this site"), cause: err })
    }
  }, [url, source, shownScope, remember, isSubmitting, refetch, t])

  const displayUrl = useMemo(() => {
    if (exception && "url" in exception) return exception.url
    try {
      return new URL(url).origin
    } catch {
      return url
    }
  }, [url, exception])

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-28 bg-black-tertiary px-8 pt-8 pb-44">
      <TalismanWhiteLogo className="h-16 w-4/12 shrink-0" />
      <section className="grid min-h-[25rem] w-[34rem] max-w-full rounded-lg bg-black-primary text-center">
        <WarningStep
          displayUrl={displayUrl}
          isBlockaid={isBlockaid}
          canTrust={!!exception || isNoLongerFlagged}
          isActive={!shownScope}
          onTrustClick={openTrust}
        />
        {trustScope && (
          <TrustStep
            exception={trustScope}
            isActive={!!shownScope}
            isSubmitting={isSubmitting}
            remember={remember}
            onRememberChange={setRemember}
            onBack={backToWarning}
            onTrust={allowSite}
          />
        )}
      </section>
    </div>
  )
}
