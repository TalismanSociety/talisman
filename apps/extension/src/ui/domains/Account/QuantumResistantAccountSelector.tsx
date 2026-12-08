import { BITTENSOR_PQ_CURVES, type BittensorPqMode } from "@talismn/crypto"
import { cn } from "@ui/util/cn"
import { type FC, type ReactNode, useId, useMemo } from "react"
import { useTranslation } from "react-i18next"

import {
  type AccountKind,
  getQuantumResistantKind,
  type QuantumResistantScheme,
} from "./accountKinds"

const SCHEMES = [...new Set(BITTENSOR_PQ_CURVES.map(({ scheme }) => scheme))]
const MODES = [...new Set(BITTENSOR_PQ_CURVES.map(({ mode }) => mode))]
const RECOMMENDED_SCHEME: QuantumResistantScheme = "ML-DSA-65"

type Option<Id> = { id: Id; title: string; description: string; tag?: ReactNode }

const RadioCard: FC<{
  name: string
  title: string
  description: string
  tag?: ReactNode
  selected: boolean
  onSelect: () => void
}> = ({ name, title, description, tag, selected, onSelect }) => (
  <label
    className={cn(
      "flex w-full cursor-pointer items-start gap-6 rounded-sm border bg-field p-6 text-left hover:bg-grey-800",
      selected ? "border-grey-700" : "border-transparent",
      "has-[:focus-visible]:border-body"
    )}
  >
    <input
      type="radio"
      name={name}
      checked={selected}
      onChange={onSelect}
      className={cn(
        "mt-1 size-[0.8em] shrink-0 appearance-none rounded-full bg-body-disabled",
        "checked:border-[0.15em] checked:border-body-disabled checked:bg-primary"
      )}
    />
    <span className="flex flex-col gap-1">
      <span className="flex items-center gap-4 text-body text-sm">
        {title}
        {tag}
      </span>
      <span className="text-body-secondary text-xs">{description}</span>
    </span>
  </label>
)

const RadioCardGroup = <Id extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string
  options: Option<Id>[]
  value: Id | undefined
  onChange: (id: Id) => void
}) => {
  const name = useId()
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-4 text-body-secondary text-sm">{legend}</legend>
      {options.map((option) => (
        <RadioCard
          key={option.id}
          name={name}
          title={option.title}
          description={option.description}
          tag={option.tag}
          selected={value === option.id}
          onSelect={() => onChange(option.id)}
        />
      ))}
    </fieldset>
  )
}

export const QuantumResistantAccountSelector: FC<{
  value: AccountKind
  onChange: (kind: AccountKind) => void
}> = ({ value, onChange }) => {
  const { t } = useTranslation()
  const selected = value.quantumResistant

  const schemeOptions = useMemo(() => {
    const descriptions: Record<QuantumResistantScheme, string> = {
      "ML-DSA-65": t("Follows a published US standard. Middle security rating of the three."),
      "Falcon-512": t(
        "Lowest security rating of the three. Not a final standard. Fees are slightly lower."
      ),
      "Falcon-1024": t("Highest security rating of the three. Not a final standard."),
    }
    return SCHEMES.map(
      (scheme): Option<QuantumResistantScheme> => ({
        id: scheme,
        title: scheme,
        description: descriptions[scheme],
        tag: scheme === RECOMMENDED_SCHEME && (
          <span className="rounded-[0.75rem] bg-green/10 px-4 py-1 text-green text-xs">
            {t("Recommended")}
          </span>
        ),
      })
    )
  }, [t])

  const modeOptions = useMemo(() => {
    const texts: Record<BittensorPqMode, { title: string; description: string }> = {
      fixed: { title: t("Standard"), description: t("One key, no setup.") },
      rotating: {
        title: t("Rotating"),
        description: t(
          "A new key after every transaction. Before it can receive funds, another of your accounts pays a one-time registration deposit, locked for good."
        ),
      },
    }
    return MODES.map((mode): Option<BittensorPqMode> => ({ id: mode, ...texts[mode] }))
  }, [t])

  if (!selected) return null

  return (
    <div className="flex flex-col gap-8">
      <RadioCardGroup
        legend={t("Signature scheme")}
        options={schemeOptions}
        value={selected.scheme}
        onChange={(scheme) => onChange(getQuantumResistantKind(scheme, selected.mode))}
      />
      <RadioCardGroup
        legend={t("Key type")}
        options={modeOptions}
        value={selected.mode}
        onChange={(mode) => onChange(getQuantumResistantKind(selected.scheme, mode))}
      />
    </div>
  )
}
