import { log } from "@common/log"
import { getDerivationPathForCurve } from "@core/domains/accounts/helpers"
import type { RequestAddAccountDerive } from "@core/domains/accounts/types"
import { yupResolver } from "@hookform/resolvers/yup"
import { isValidDerivationPath, type KeypairCurve } from "@talismn/crypto"
import { ArrowRightIcon } from "@talismn/icons"
import { getErrorMessage } from "@talismn/util"
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@ui/api"
import {
  MnemonicCreateModal,
  MnemonicCreateModalProvider,
  useMnemonicCreateModal,
} from "@ui/apps/dashboard/routes/Settings/Mnemonics/MnemonicCreateModal"
import { Accordion, AccordionIcon } from "@ui/components/Accordion"
import { Button } from "@ui/components/Button"
import { Checkbox } from "@ui/components/Checkbox"
import { FormFieldContainer } from "@ui/components/FormFieldContainer"
import { FormFieldInputText } from "@ui/components/FormFieldInputText"
import { HeaderBlock } from "@ui/components/HeaderBlock"
import { notify, notifyUpdate } from "@ui/components/Notifications"
import { Spacer } from "@ui/components/Spacer"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { AccountIcon } from "@ui/domains/Account/AccountIcon"
import { AccountKindSelector } from "@ui/domains/Account/AccountKindSelector"
import {
  ACCOUNT_KIND_CURVES,
  type AccountKind,
  getAccountKindFromCurve,
  getAccountKindFromSearchParams,
  isQuantumResistantKind,
  useAccountKindText,
} from "@ui/domains/Account/accountKinds"
import { QuantumResistantAccountSelector } from "@ui/domains/Account/QuantumResistantAccountSelector"
import { flows } from "@ui/hooks/analytics/flows"
import { useDebouncedValue } from "@ui/hooks/useDebouncedValue"
import { useOpenClose } from "@ui/hooks/useOpenClose"
import { useAccounts } from "@ui/state/accounts"
import { useMnemonics } from "@ui/state/mnemonics"
import { cn } from "@ui/util/cn"
import { type FC, type PropsWithChildren, useCallback, useEffect, useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"
import * as yup from "yup"
import { BackToAddAccountButton } from "../BackToAddAccountButton"
import { useAddAccountStep } from "../flow"
import type { AccountAddPageProps } from "../types"
import { AccountAddMnemonicDropdown } from "./AccountAddMnemonicDropdown"

const useNextAvailableDerivationPath = (
  mnemonicId: string | null,
  kind: AccountKind | undefined
) => {
  return useQuery({
    queryKey: ["useNextAvailableDerivationPath", mnemonicId, kind?.curve],
    queryFn: () => {
      if (!kind) return null
      if (!mnemonicId || !kind.hasDerivationPath) return getDerivationPathForCurve(kind.curve)
      return api.getNextDerivationPath(mnemonicId, kind.curve)
    },
    refetchInterval: false,
    retry: false,
  })
}

// The full-form resolver (mode: "onChange") re-runs the derivation-path test on every
// keystroke of ANY field — including the account name. The result is deterministic per
// (curve, path), so cache the derive instead of re-running it each time.
const validDerivationPathCache = new Map<string, Promise<boolean>>()
const isValidDerivationPathCached = (derivationPath: string, curve: KeypairCurve) => {
  const key = `${curve}::${derivationPath}`
  let result = validDerivationPathCache.get(key)
  if (!result) {
    result = isValidDerivationPath(derivationPath, curve)
    validDerivationPathCache.set(key, result)
    // bound the cache; drops oldest first, a typing session only needs the newest entries
    if (validDerivationPathCache.size > 500)
      validDerivationPathCache.delete(validDerivationPathCache.keys().next().value as string)
  }
  return result
}

// shared by the display lookup (useLookupAddress) and the schema's account-already-exists
// check, so both hit the same react-query cache entry: one background derive per unique
// (mnemonicId, curve, path) instead of one per resolver run + one per render
const lookupAddressQueryOptions = (
  mnemonicId: string | null,
  curve: KeypairCurve | undefined,
  derivationPath: string | null | undefined
) =>
  queryOptions({
    queryKey: ["useLookupAddress", mnemonicId, curve, derivationPath],
    queryFn: async () => {
      // empty string is valid
      if (!mnemonicId || !curve || typeof derivationPath !== "string") return null
      if (!(await isValidDerivationPathCached(derivationPath, curve))) return null
      return api.addressLookup({ type: "mnemonicId", mnemonicId, curve, derivationPath })
    },
    // deterministic result for a given key: never refetch
    staleTime: Infinity,
    refetchInterval: false,
    retry: false,
  })

const useLookupAddress = (
  mnemonicId: string | null,
  curve: KeypairCurve | undefined,
  derivationPath: string | null | undefined
) => {
  return useQuery({
    ...lookupAddressQueryOptions(mnemonicId, curve, derivationPath),
    enabled: !!mnemonicId && curve && typeof derivationPath === "string",
  })
}

const AdvancedSettings: FC<PropsWithChildren> = ({ children }) => {
  const { t } = useTranslation()
  const { toggle, isOpen } = useOpenClose()

  return (
    <div className="h-60">
      <div className="text-right">
        <button
          type="button"
          className="inline-flex items-center gap-0.5 whitespace-nowrap text-body-disabled hover:text-body-secondary"
          onClick={toggle}
        >
          <div>{t("Advanced")}</div>
          <AccordionIcon isOpen={isOpen} />
        </button>
      </div>
      {/* enlarge the area or it would hide focus ring on the inputs */}
      <Accordion isOpen={isOpen} className={cn(isOpen && "-m-1 p-1")}>
        {children}
      </Accordion>
    </div>
  )
}

const AccountAddDerivedFormInner: FC<AccountAddPageProps> = ({ onSuccess }) => {
  const { t } = useTranslation()
  // get type paramter from url
  const [params] = useSearchParams()
  const urlKind = useMemo(() => getAccountKindFromSearchParams(params), [params])

  const mnemonics = useMnemonics()
  const allAccounts = useAccounts()
  const accountNames = useMemo(() => allAccounts.map((a) => a.name), [allAccounts])
  const queryClient = useQueryClient()

  const schema = useMemo(
    () =>
      yup
        .object({
          name: yup.string().required(" ").notOneOf(accountNames, t("Name already in use")),
          curve: yup.mixed<KeypairCurve>().oneOf(ACCOUNT_KIND_CURVES).defined(),
          derivationPath: yup.string().defined(""),
          isCustomDerivationPath: yup.boolean(),
          mnemonicId: yup.string().defined().nullable(),
        })
        .required()
        .test("validateDerivationPath", t("Invalid derivation path"), async (val, ctx) => {
          const { isCustomDerivationPath, derivationPath, mnemonicId, curve } = val as FormData
          const kind = getAccountKindFromCurve(curve)
          if (!kind) return true

          if (!kind.hasDerivationPath) {
            if (!mnemonicId) return true
            try {
              const address = await queryClient.fetchQuery(
                lookupAddressQueryOptions(mnemonicId, curve, derivationPath)
              )
              if (allAccounts.some((a) => a.address === address))
                return ctx.createError({
                  path: "mnemonicId",
                  message: t(
                    "This recovery phrase already has an account with this scheme and key type."
                  ),
                })
              return true
            } catch (err) {
              return ctx.createError({
                path: "mnemonicId",
                message: getErrorMessage(err, t("Unable to check this recovery phrase")),
              })
            }
          }

          if (!isCustomDerivationPath) return true

          // the polkadot-js password syntax, which @talismn/crypto rejects
          if (kind.platform === "polkadot" && derivationPath.includes("///"))
            return ctx.createError({
              path: "derivationPath",
              message: t("Passwords (///) aren't supported in derivation paths"),
            })

          if (!(await isValidDerivationPathCached(derivationPath, curve)))
            return ctx.createError({
              path: "derivationPath",
              message: t("Invalid derivation path"),
            })

          if (mnemonicId) {
            // shares its cache entry with the display lookup below
            const address = await queryClient.fetchQuery(
              lookupAddressQueryOptions(mnemonicId, curve, derivationPath)
            )
            if (allAccounts.some((a) => a.address === address))
              return ctx.createError({
                path: "derivationPath",
                message: t("Account already exists"),
              })
          }
          return true
        }),
    [accountNames, t, allAccounts, queryClient]
  )

  type FormData = yup.InferType<typeof schema>

  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    watch,
    formState: { errors, isValid, isSubmitting },
  } = useForm<FormData>({
    mode: "onChange",
    resolver: yupResolver(schema),
    defaultValues: {
      curve: urlKind?.curve,
      mnemonicId: urlKind?.recoveryPhraseWords ? null : (mnemonics[0]?.id ?? null),
      derivationPath: "",
    },
  })

  const { generateMnemonic } = useMnemonicCreateModal()
  const [isNewPhraseStep, setIsNewPhraseStep] = useState(false)
  useAddAccountStep(isNewPhraseStep ? "new_phrase" : null)

  const submit = useCallback(
    async ({ name, curve, mnemonicId, derivationPath }: FormData) => {
      const wordsCount = getAccountKindFromCurve(curve)?.recoveryPhraseWords ?? undefined

      if (mnemonicId === null) setIsNewPhraseStep(true)
      const mnemonicOptions = mnemonicId === null ? await generateMnemonic({ wordsCount }) : null
      if (mnemonicId === null && mnemonicOptions === null) {
        setIsNewPhraseStep(false)
        return // user cancelled the wizard
      }

      const option: RequestAddAccountDerive[number] = mnemonicOptions
        ? {
            type: "new-mnemonic",
            curve,
            mnemonic: mnemonicOptions.mnemonic,
            confirmed: mnemonicOptions.confirmed,
            derivationPath,
            name,
            mnemonicName: `${name} Recovery Phrase`,
          }
        : {
            type: "existing-mnemonic",
            mnemonicId: mnemonicId!,
            curve,
            derivationPath,
            name,
          }

      flows.add_account.submitted()
      const notificationId = notify(
        {
          type: "processing",
          title: t("Creating account"),
          subtitle: t("Please wait"),
        },
        { autoClose: false }
      )

      try {
        const [address] = await api.accountAddDerive([option])

        flows.add_account.completed()
        onSuccess(address)

        notifyUpdate(notificationId, {
          type: "success",
          title: t("Account created"),
          subtitle: name,
        })
      } catch (err) {
        flows.add_account.failed(err)
        setIsNewPhraseStep(false)
        log.error("Failed to create account", err)
        notifyUpdate(notificationId, {
          type: "error",
          title: t("Error creating account"),
          subtitle: getErrorMessage(err, t("Unknown error")),
          cause: err,
        })
      }
    },
    [generateMnemonic, onSuccess, t]
  )

  const handleKindChange = useCallback(
    (kind: AccountKind) => {
      setValue("curve", kind.curve, { shouldValidate: true })
      if (kind.recoveryPhraseWords) setValue("mnemonicId", null, { shouldValidate: true })
      if (!kind.hasDerivationPath) setValue("isCustomDerivationPath", false)
      setFocus("name")
    },
    [setFocus, setValue]
  )

  const handleQuantumResistantChange = useCallback(
    (kind: AccountKind) => setValue("curve", kind.curve, { shouldValidate: true }),
    [setValue]
  )

  const handleMnemonicChange = useCallback(
    (mnemonicId: string | null) => {
      setValue("mnemonicId", mnemonicId, { shouldValidate: true })
    },
    [setValue]
  )

  const { curve, mnemonicId, isCustomDerivationPath, derivationPath } = watch()
  const kind = getAccountKindFromCurve(curve)
  const text = useAccountKindText(kind)

  const { data: nextDerivationPath } = useNextAvailableDerivationPath(mnemonicId, kind)
  // debounced so the address preview doesn't trigger a background derive on every keystroke
  const lookupDerivationPath = useDebouncedValue(
    isCustomDerivationPath ? derivationPath : nextDerivationPath,
    200
  )
  const { data: address } = useLookupAddress(mnemonicId, curve, lookupDerivationPath)

  useEffect(() => {
    // prefill custom derivation path with next available one
    if (nextDerivationPath === undefined || nextDerivationPath === null) return
    if (!isCustomDerivationPath)
      setValue("derivationPath", nextDerivationPath, { shouldValidate: true })
  }, [isCustomDerivationPath, nextDerivationPath, setValue])

  useEffect(() => {
    if (urlKind) handleKindChange(urlKind)
  }, [urlKind, handleKindChange])

  return (
    <form onSubmit={handleSubmit(submit)}>
      <HeaderBlock
        title={text.createTitle}
        text={text.restriction ?? (!urlKind && t("What type of account would you like to create?"))}
      />
      <Spacer small />
      <div className="flex flex-col gap-16">
        {!urlKind && <AccountKindSelector onChange={handleKindChange} />}

        <div
          className={cn(
            "flex flex-col gap-8 transition-opacity",
            kind ? "opacity-100" : "opacity-0"
          )}
        >
          {kind && isQuantumResistantKind(kind) && (
            <QuantumResistantAccountSelector value={kind} onChange={handleQuantumResistantChange} />
          )}
          {!!mnemonics.length && (
            <div className="flex flex-col gap-2">
              <AccountAddMnemonicDropdown
                value={mnemonicId}
                newPhraseWords={kind?.recoveryPhraseWords ?? null}
                onChange={handleMnemonicChange}
              />
              {errors.mnemonicId?.message && (
                <div className="text-alert-warn text-xs">{errors.mnemonicId.message}</div>
              )}
            </div>
          )}
          <FormFieldContainer label={t("Account name")} error={errors.name?.message}>
            <FormFieldInputText
              {...register("name")}
              placeholder={t("Choose a name")}
              spellCheck={false}
              autoComplete="off"
              data-lpignore
              after={
                address ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div className="size-16">
                        <AccountIcon
                          address={address}
                          bittensorOnly={isQuantumResistantKind(kind)}
                          className="text-xl"
                        />
                      </div>
                    </TooltipTrigger>
                    <TooltipContent>{address}</TooltipContent>
                  </Tooltip>
                ) : null
              }
            />
          </FormFieldContainer>

          {kind?.hasDerivationPath && (
            <AdvancedSettings>
              <Checkbox
                {...register("isCustomDerivationPath")}
                className="text-body-secondary hover:text-body-secondary"
              >
                {t("Custom derivation path")}
              </Checkbox>
              <FormFieldContainer
                className={cn(
                  !isCustomDerivationPath && "block cursor-not-allowed select-none opacity-50"
                )}
                error={errors.derivationPath?.message}
              >
                <FormFieldInputText
                  {...register("derivationPath")}
                  placeholder={curve === "ethereum" ? "m/44'/60'/0'/0/0" : "//0"}
                  spellCheck={false}
                  disabled={!isCustomDerivationPath}
                  autoComplete="off"
                  className="font-mono disabled:cursor-not-allowed disabled:select-none"
                  data-lpignore
                />
              </FormFieldContainer>
            </AdvancedSettings>
          )}
        </div>

        <div className="flex w-full items-center justify-between">
          <BackToAddAccountButton />
          <Button
            icon={ArrowRightIcon}
            type="submit"
            primary
            disabled={!isValid}
            processing={isSubmitting}
            data-testid="account-add-new-account-button"
          >
            {t("Create")}
          </Button>
        </div>
      </div>
    </form>
  )
}

export const AccountAddDerivedForm: FC<AccountAddPageProps> = ({ onSuccess }) => {
  return (
    <MnemonicCreateModalProvider>
      <AccountAddDerivedFormInner onSuccess={onSuccess} />
      <MnemonicCreateModal />
    </MnemonicCreateModalProvider>
  )
}
