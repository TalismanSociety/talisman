import { classifyError, type ErrorCategory } from "@common/analytics/errorCategory"
import type { UNLOCK_METHODS } from "@common/analytics/properties"
import type { AuthenticateResult } from "@core/domains/app/types"
import { HeadsetIcon, LockIcon } from "@talismn/icons"
import { getErrorMessage } from "@talismn/util"
import { useForm } from "@tanstack/react-form"
import { api } from "@ui/api"
import { track } from "@ui/api/track"
import { Button } from "@ui/components/Button"
import { CapsLockWarningIcon } from "@ui/components/CapsLockWarningIcon"
import { FormFieldInputText } from "@ui/components/FormFieldInputText"
import { useErrorShown } from "@ui/hooks/analytics/errorShown"
import { useVirtualScreen } from "@ui/hooks/analytics/screens"
import { cn } from "@ui/util/cn"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { PopupContent, PopupFooter, PopupLayout } from "../Layout/PopupLayout"

export const reportUnlockFailed = (
  method: (typeof UNLOCK_METHODS)[number],
  category: ErrorCategory
) =>
  track("app_unlock_failed", {
    method,
    reason: category === "wrong_password" || category === "user_rejected" ? "rejected" : "error",
    error_category: category,
  })

export const reportKeyringMismatch = () =>
  track("app_unlock_failed", {
    method: "password",
    reason: "keyring_mismatch",
    error_category: "wrong_password",
  })

export const closeIfOpenedToLogin = () => {
  const qs = new URLSearchParams(window.location.search)
  if (qs.get("closeAfterLogin") === "true") window.close()
}

const LockedAccountsIcon = () => (
  <div className="inline-flex size-28 items-center justify-center rounded-full bg-alert-warn/10 text-alert-warn">
    <LockIcon className="text-[3rem]" />
  </div>
)

type PasswordError = { message: string; category: ErrorCategory }

export const KeyringMismatchPasswordScreen = ({ onShowOptions }: { onShowOptions: () => void }) => {
  const { t } = useTranslation()
  useVirtualScreen("/login/keyring-mismatch")
  const [error, setError] = useState<PasswordError>()
  const inputRef = useRef<HTMLInputElement>(null)

  const errorFor = (result: Exclude<AuthenticateResult, "unlocked">): PasswordError =>
    result === "keyring_mismatch"
      ? {
          message: t("That password opens Talisman, not your accounts. Try a different one."),
          category: "wrong_password",
        }
      : { message: t("That password doesn't open your accounts."), category: "wrong_password" }

  const form = useForm({
    defaultValues: { password: "" },
    onSubmit: async ({ value }) => {
      setError(undefined)
      try {
        const result = await api.authenticate(value.password)
        if (result === "unlocked") return closeIfOpenedToLogin()

        if (result === "keyring_mismatch") reportKeyringMismatch()
        else reportUnlockFailed("password", "wrong_password")
        setError(errorFor(result))
      } catch (err) {
        const category = classifyError(err)
        reportUnlockFailed("password", category)
        setError({ message: getErrorMessage(err, t("Unknown error")), category })
      }
      inputRef.current?.select()
    },
  })

  useEffect(() => {
    inputRef.current?.focus()
    return () => form.reset()
  }, [form])

  useErrorShown({
    shown: error?.message,
    surface: "field",
    category: error?.category ?? "wrong_password",
    field: "password",
  })

  return (
    <PopupLayout>
      <PopupContent className="pt-24 text-center">
        <LockedAccountsIcon />
        <h1 className="mt-10 font-surtExpanded text-lg">
          {t("This password doesn't open your accounts")}
        </h1>
        <p className="mt-6 text-body-secondary text-sm">
          {t(
            "This password unlocks Talisman. If you've changed your password before, try the one you chose then. If it opens your accounts, you'll use it to unlock Talisman from now on, and the password you just entered will stop working."
          )}
        </p>
        {error && <div className="mt-8 text-alert-warn text-sm">{error.message}</div>}
      </PopupContent>
      <PopupFooter>
        <form
          className="flex flex-col items-center gap-6"
          onSubmit={(e) => {
            e.preventDefault()
            form.handleSubmit()
          }}
        >
          <form.Field name="password">
            {(field) => (
              <FormFieldInputText
                ref={inputRef}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                type="password"
                placeholder={t("Enter another password")}
                spellCheck={false}
                autoComplete="off"
                data-lpignore
                containerProps={{ className: "bg-white/10" }}
                className="placeholder:text-grey-500"
                after={<CapsLockWarningIcon />}
              />
            )}
          </form.Field>
          <form.Subscribe selector={(state) => [!!state.values.password, state.isSubmitting]}>
            {([hasPassword, isSubmitting]) => (
              <Button
                type="submit"
                fullWidth
                primary
                disabled={!hasPassword}
                processing={isSubmitting}
                className={cn(!hasPassword && "bg-white/10")}
              >
                {t("Unlock")}
              </Button>
            )}
          </form.Subscribe>
          <button
            type="button"
            className="mt-2 cursor-pointer text-body-disabled text-sm transition-colors hover:text-white"
            onClick={onShowOptions}
          >
            {t("I don't have this password")}
          </button>
        </form>
      </PopupFooter>
    </PopupLayout>
  )
}

export const KeyringMismatchOptionsScreen = ({
  walletPassword,
  onOpenWithoutKeys,
  onTryAnotherPassword,
  onShowHelpAndSupport,
}: {
  walletPassword: string
  onOpenWithoutKeys: () => void
  onTryAnotherPassword: () => void
  onShowHelpAndSupport: () => void
}) => {
  const { t } = useTranslation()
  useVirtualScreen("/login/keyring-mismatch/options")
  const [isOpening, setIsOpening] = useState(false)
  const [error, setError] = useState<PasswordError>()

  const openAnyway = async () => {
    setIsOpening(true)
    setError(undefined)
    onOpenWithoutKeys()
    try {
      const result = await api.authenticate(walletPassword, { openWithoutKeys: true })
      if (result === "unlocked") return closeIfOpenedToLogin()

      reportUnlockFailed("password", "wrong_password")
      setError({ message: t("Talisman access denied"), category: "wrong_password" })
    } catch (err) {
      const category = classifyError(err)
      reportUnlockFailed("password", category)
      setError({ message: getErrorMessage(err, t("Unknown error")), category })
    } finally {
      setIsOpening(false)
    }
  }

  useErrorShown({
    shown: error?.message,
    surface: "alert",
    category: error?.category ?? "unknown",
  })

  return (
    <PopupLayout>
      <PopupContent className="pt-16">
        <div className="text-center">
          <LockedAccountsIcon />
          <h1 className="mt-8 font-surtExpanded text-lg">
            {t("Accounts you created or imported can't sign")}
          </h1>
        </div>
        <div className="mt-6 flex flex-col gap-4 text-body-secondary text-sm">
          <p>
            {t(
              "They stay locked without their password, and no one can recover it for you. Your funds are still on the blockchain."
            )}
          </p>
          <p>
            {t(
              "You can still open Talisman to view balances and use your Ledger, Polkadot Vault and watched accounts."
            )}
          </p>
          <p>
            {t(
              "To use the locked accounts again, import their recovery phrase or private keys into Talisman in another browser."
            )}
          </p>
          <p className="text-alert-warn">
            {t(
              "Only reinstall Talisman if you have a recovery phrase or private key for every locked account you want to restore. Reinstalling removes all accounts from Talisman in this browser, including Ledger and watched accounts, and erases your contacts and settings."
            )}
          </p>
          {error && <p className="text-alert-warn">{error.message}</p>}
        </div>
      </PopupContent>
      <PopupFooter className="flex flex-col items-center gap-4">
        <Button fullWidth primary processing={isOpening} onClick={openAnyway}>
          {t("Open Talisman anyway")}
        </Button>
        <Button fullWidth disabled={isOpening} onClick={onTryAnotherPassword}>
          {t("Try another password")}
        </Button>
        <button
          type="button"
          className="mt-2 flex cursor-pointer items-center justify-center gap-2 text-body-disabled text-sm transition-colors hover:text-white"
          onClick={onShowHelpAndSupport}
        >
          <HeadsetIcon />
          {t("Help & Support")}
        </button>
      </PopupFooter>
    </PopupLayout>
  )
}
