import { DEBUG } from "@common/constants"
import { getDerivationPathForCurve } from "@core/domains/accounts/helpers"
import { yupResolver } from "@hookform/resolvers/yup"
import { isAddressEqual, type KeypairCurve } from "@talismn/crypto"
import { getErrorMessage, isTruthy } from "@talismn/util"
import { api } from "@ui/api"
import { Button } from "@ui/components/Button"
import { FormFieldContainer } from "@ui/components/FormFieldContainer"
import { FormFieldInputText } from "@ui/components/FormFieldInputText"
import { FormFieldTextarea } from "@ui/components/FormFieldTextarea"
import { HeaderBlock } from "@ui/components/HeaderBlock"
import { notify, notifyUpdate } from "@ui/components/Notifications"
import { Spacer } from "@ui/components/Spacer"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { AccountIcon } from "@ui/domains/Account/AccountIcon"
import {
  AccountKindSelector,
  type AccountKindTileId,
} from "@ui/domains/Account/AccountKindSelector"
import {
  ACCOUNT_KIND_CURVES,
  type AccountKind,
  getAccountKindFromCurve,
  isQuantumResistantKind,
  useAccountKindText,
} from "@ui/domains/Account/accountKinds"
import { QuantumResistantAccountSelector } from "@ui/domains/Account/QuantumResistantAccountSelector"
import { flows } from "@ui/hooks/analytics/flows"
import { useAccounts } from "@ui/state/accounts"
import { cn } from "@ui/util/cn"
import { type FC, useCallback, useEffect, useMemo, useState } from "react"
import { type UseFormSetValue, useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"
import * as yup from "yup"

import { BackToAddAccountButton } from "../BackToAddAccountButton"
import { type AccountAddDerivationMode, useAccountAddMnemonic } from "./context"
import { DerivationModeDropdown } from "./DerivationModeDropdown"

const cleanupMnemonic = (input = "") =>
  input
    .trim()
    .toLowerCase()
    .split(/[\s\r\n]+/g) //split on whitespace or carriage return
    .filter(isTruthy) //remove empty strings
    .join(" ")

const countWords = (mnemonic = "") => cleanupMnemonic(mnemonic).split(" ").filter(isTruthy).length

const IMPORTABLE_KINDS: readonly AccountKindTileId[] = [
  "ethereum",
  "substrate",
  "solana",
  "quantum-resistant",
]

type FormData = {
  name: string
  curve: KeypairCurve
  mnemonic: string
  mode: AccountAddDerivationMode
  derivationPath: string
}

export const AccountAddMnemonicForm = () => {
  const { t } = useTranslation()

  const { data, updateData, onSuccess } = useAccountAddMnemonic()
  const navigate = useNavigate()

  const allAccounts = useAccounts()
  const accountAddresses = useMemo(() => allAccounts.map((a) => a.address), [allAccounts])

  const schema = useMemo(
    () =>
      yup
        .object({
          name: yup.string().trim().required(" "),
          curve: yup.mixed<KeypairCurve>().oneOf(ACCOUNT_KIND_CURVES).defined(),
          mode: yup
            .mixed<AccountAddDerivationMode>((v): v is AccountAddDerivationMode =>
              ["first", "custom", "multi"].includes(v)
            )
            .defined(),
          derivationPath: yup.string().defined().trim(),
          mnemonic: yup
            .string()
            .trim()
            .required(" ")
            .transform(cleanupMnemonic)
            .test("is-valid-mnemonic", t("Invalid recovery phrase"), async (val) =>
              api.validateMnemonic(val as string)
            ),
        })
        .required()
        .test("account-exists", t("Account exists"), async (val, ctx) => {
          const { mnemonic, curve, derivationPath, mode } = val as FormData
          const kind = getAccountKindFromCurve(curve)
          if (!kind || !mnemonic) return false
          if (mode === "multi") return true

          if (kind.recoveryPhraseWords && countWords(mnemonic) !== kind.recoveryPhraseWords)
            return ctx.createError({
              path: "mnemonic",
              message: t("Quantum-resistant accounts need a 24-word recovery phrase"),
            })

          let address: string
          try {
            address = await api.addressLookup({ type: "mnemonic", mnemonic, curve, derivationPath })
          } catch {
            return ctx.createError({
              path: "derivationPath",
              // `///` is the polkadot-js password syntax, which @talismn/crypto rejects
              message:
                kind.platform === "polkadot" && derivationPath.includes("///")
                  ? t("Passwords (///) aren't supported in derivation paths")
                  : t("Invalid derivation path"),
            })
          }

          if (accountAddresses.some((a) => isAddressEqual(a, address))) {
            return ctx.createError({
              path: mode === "custom" ? "derivationPath" : "mnemonic",
              message: t("Account already exists"),
            })
          }

          return true
        }),
    [accountAddresses, t]
  )

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isValid, isSubmitting },
  } = useForm<FormData>({
    defaultValues: data as FormData,
    mode: "onChange",
    resolver: yupResolver(schema),
  })

  const { curve, mnemonic, mode, derivationPath } = watch()
  const kind = getAccountKindFromCurve(curve)
  const text = useAccountKindText(kind)

  const words = useMemo(() => countWords(mnemonic), [mnemonic])

  const [target, setTarget] = useState<{ address: string; curve: KeypairCurve }>()
  const targetAddress = target?.address

  // biome-ignore lint/correctness/useExhaustiveDependencies: legacy
  useEffect(() => {
    const refreshTargetAddress = async () => {
      try {
        if (!curve) return setTarget(undefined)

        const address = await api.addressLookup({
          type: "mnemonic",
          mnemonic: cleanupMnemonic(mnemonic),
          derivationPath,
          curve,
        })
        setTarget({ address, curve })
      } catch {
        setTarget(undefined)
      }
    }

    refreshTargetAddress()
  }, [derivationPath, isValid, mnemonic, curve])

  const submit = useCallback(
    async ({ curve, name, mnemonic, mode, derivationPath }: FormData) => {
      updateData({ name, mnemonic, mode, derivationPath, curve })

      if (mode === "multi") navigate("multiple")
      else {
        flows.add_account.submitted()
        const notificationId = notify(
          {
            type: "processing",
            title: t("Importing account"),
            subtitle: t("Please wait"),
          },
          { autoClose: false }
        )
        try {
          const [address] = await api.accountAddDerive([
            {
              type: "new-mnemonic",
              mnemonic,
              mnemonicName: `${name} Recovery Phrase`,
              confirmed: true,
              curve,
              derivationPath,
              name,
            },
          ])

          flows.add_account.completed()
          onSuccess(address)
          notifyUpdate(notificationId, {
            type: "success",
            title: t("Account imported"),
            subtitle: name,
          })
        } catch (err) {
          flows.add_account.failed(err)
          notifyUpdate(notificationId, {
            type: "error",
            title: t("Error importing account"),
            subtitle: getErrorMessage(err, t("Unknown error")),
            cause: err,
          })
        }
      }
    },
    [updateData, navigate, t, onSuccess]
  )

  const handleKindChange = useCallback(
    (kind: AccountKind) => {
      setValue("curve", kind.curve, { shouldValidate: true })
      if (!kind.hasDerivationPath) setValue("mode", "first", { shouldValidate: true })
      setValue("derivationPath", getDerivationPathForCurve(kind.curve), { shouldValidate: true })
    },
    [setValue]
  )

  const handleModeChange = useCallback(
    (mode: AccountAddDerivationMode) => {
      setValue("mode", mode, { shouldValidate: true })
      if (mode === "first" && kind)
        setValue("derivationPath", getDerivationPathForCurve(kind.curve), { shouldValidate: true })
    },
    [setValue, kind]
  )

  useEffect(() => {
    return () => {
      setValue("mnemonic", "")
    }
  }, [setValue])

  return (
    <div className="flex w-full flex-col gap-8">
      <HeaderBlock
        title={t("Import via Recovery Phrase")}
        text={t("What type of account would you like to import?")}
      />

      <AccountKindSelector
        kinds={IMPORTABLE_KINDS}
        defaultValue={kind}
        onChange={handleKindChange}
      />

      {text.restriction && <p className="text-body-secondary text-sm">{text.restriction}</p>}

      {kind && isQuantumResistantKind(kind) && (
        <QuantumResistantAccountSelector value={kind} onChange={handleKindChange} />
      )}

      <form onSubmit={handleSubmit(submit)}>
        <div className={cn(!kind && "invisible")}>
          <FormFieldContainer error={errors.name?.message}>
            <FormFieldInputText
              {...register("name")}
              placeholder={t("Choose a name")}
              spellCheck={false}
              autoComplete="off"
              data-lpignore
              after={
                targetAddress ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div className="size-16">
                        <AccountIcon
                          address={targetAddress}
                          bittensorOnly={isQuantumResistantKind(
                            getAccountKindFromCurve(target?.curve)
                          )}
                          className="text-xl"
                        />
                      </div>
                    </TooltipTrigger>
                    <TooltipContent>{targetAddress}</TooltipContent>
                  </Tooltip>
                ) : null
              }
            />
          </FormFieldContainer>
          {targetAddress && text.addressHint && (
            <p className="-mt-4 mb-4 text-body-secondary text-xs">{text.addressHint}</p>
          )}
          <FormFieldTextarea
            {...register("mnemonic")}
            placeholder={
              kind?.recoveryPhraseWords === 24
                ? t("Enter your 24 word recovery phrase")
                : t("Enter your 12 or 24 word recovery phrase")
            }
            rows={5}
            data-lpignore
            spellCheck={false}
          />
          <div className="mt-2 flex w-full items-center justify-between gap-4 overflow-hidden text-xs">
            <div className="shrink-0 text-grey-600">{t("Word count: {{words}}", { words })}</div>
            <DevMnemonicButton setValue={setValue} />
            <div
              className="grow truncate text-right text-alert-warn"
              data-testid="mnemonic-error-message"
            >
              {errors.mnemonic?.message}
            </div>
          </div>
          <Spacer small />
          {kind?.hasDerivationPath !== false && (
            <>
              <DerivationModeDropdown value={mode} onChange={handleModeChange} />
              <FormFieldContainer
                className={cn("mt-2", mode !== "custom" && "invisible")}
                error={errors.derivationPath?.message}
              >
                <FormFieldInputText
                  {...register("derivationPath")}
                  placeholder={kind?.platform === "ethereum" ? "m/44'/60'/0'/0/0" : "//0"}
                  spellCheck={false}
                  autoComplete="off"
                  className="font-mono"
                  data-lpignore
                />
              </FormFieldContainer>
              <Spacer small />
            </>
          )}
        </div>
        <div className="mt-1 flex w-full justify-between">
          <BackToAddAccountButton methodType="import" />
          <Button
            className="w-[15rem]"
            type="submit"
            primary
            disabled={!isValid}
            processing={isSubmitting}
            data-testid="account-add-mnemonic-import-button"
          >
            {t("Import")}
          </Button>
        </div>
      </form>
    </div>
  )
}

const DevMnemonicButton: FC<{ setValue: UseFormSetValue<FormData> }> = ({ setValue }) => {
  if (!DEBUG) return null

  return (
    <button
      type="button"
      onClick={() => {
        setValue("mnemonic", "test test test test test test test test test test test junk", {
          shouldValidate: true,
        })
      }}
    >
      Set dev mnemonic
    </button>
  )
}
