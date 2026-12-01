import { classifyError, type ErrorCategory } from "@common/analytics/errorCategory"
import type { UNLOCK_METHODS } from "@common/analytics/properties"
import { ChevronLeftIcon, HeadsetIcon, LockIcon } from "@talismn/icons"
import { getErrorMessage } from "@talismn/util"
import { useForm } from "@tanstack/react-form"
import { api } from "@ui/api"
import { track } from "@ui/api/track"
import { Button } from "@ui/components/Button"
import { CapsLockWarningIcon } from "@ui/components/CapsLockWarningIcon"
import { FormFieldInputText } from "@ui/components/FormFieldInputText"
import { IconButton } from "@ui/components/IconButton"
import { type InlineError, useErrorShown } from "@ui/hooks/analytics/errorShown"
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

const INPUT_CONTAINER_PROPS = { className: "bg-white/10" }

export const PasswordMismatchScreen = ({
  onShowRestoreAccounts,
}: {
  onShowRestoreAccounts: () => void
}) => {
  const { t } = useTranslation()
  useVirtualScreen("/login/password-mismatch")
  const [error, setError] = useState<InlineError>()
  const inputRef = useRef<HTMLInputElement>(null)

  const form = useForm({
    defaultValues: { password: "" },
    onSubmit: async ({ value }) => {
      setError(undefined)
      try {
        const result = await api.authenticate(value.password)
        if (result === "unlocked") return closeIfOpenedToLogin()

        if (result === "keyring_mismatch") reportKeyringMismatch()
        else reportUnlockFailed("password", "wrong_password")
        setError({
          message: t("That password doesn't open your accounts. Try a different one."),
          category: "wrong_password",
        })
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
            "You entered your Talisman password correctly, but your accounts are protected by a different one. If you've ever changed or tried to change your password, try the new one you chose then. If it works, it replaces the password you just entered."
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
                containerProps={INPUT_CONTAINER_PROPS}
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
            onClick={onShowRestoreAccounts}
          >
            {t("I don't have another password")}
          </button>
        </form>
      </PopupFooter>
    </PopupLayout>
  )
}

export const RestoreAccountsScreen = ({
  onTryAnotherPassword,
  onShowHelpAndSupport,
}: {
  onTryAnotherPassword: () => void
  onShowHelpAndSupport: () => void
}) => {
  const { t } = useTranslation()
  useVirtualScreen("/login/password-mismatch/restore")

  return (
    <PopupLayout>
      <header className="relative flex h-32 shrink-0 items-center justify-center px-12">
        <IconButton
          className="absolute left-12"
          onClick={onTryAnotherPassword}
          aria-label={t("Back")}
        >
          <ChevronLeftIcon />
        </IconButton>
        <h1 className="font-bold text-base text-white">{t("Restore your accounts")}</h1>
      </header>
      <PopupContent>
        <div className="flex flex-col gap-4 text-body-secondary text-sm">
          <p>
            {t(
              "Without their password, your accounts stay locked. No one can recover or reset it, not even the Talisman team. Your funds are still on the blockchain."
            )}
          </p>
          <p>
            {t(
              "To use them again, import your recovery phrases or private keys into Talisman in another browser profile. Once every account you need is there, you can remove Talisman from this browser and install it again."
            )}
          </p>
          <p className="text-alert-warn">
            {t(
              "Removing Talisman erases all of its data in this browser: every account, including Ledger and watched ones, your contacts and your settings. Only do it if you have a recovery phrase or private key for every account you created or imported. If you don't, keep Talisman installed: the right password can still open your accounts."
            )}
          </p>
        </div>
      </PopupContent>
      <PopupFooter className="flex flex-col items-center gap-4">
        <Button fullWidth primary onClick={onTryAnotherPassword}>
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
