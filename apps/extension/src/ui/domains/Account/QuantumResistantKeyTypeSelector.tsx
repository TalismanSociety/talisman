import { cn } from "@ui/util/cn"
import { type FC, useId } from "react"
import { useTranslation } from "react-i18next"

import { type AccountKind, getAccountKind } from "./accountKinds"

type KeyTypeId = "quantum-resistant" | "quantum-resistant-rotating"

const KeyTypeOption: FC<{
  name: string
  title: string
  description: string
  selected: boolean
  onSelect: () => void
}> = ({ name, title, description, selected, onSelect }) => (
  <label
    className={cn(
      "flex w-full cursor-pointer items-start gap-6 rounded-sm border bg-field p-6 text-left focus-within:border-grey-700 hover:bg-grey-800",
      selected ? "border-body" : "border-transparent"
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
      <span className="text-body text-sm">{title}</span>
      <span className="text-body-secondary text-xs">{description}</span>
    </span>
  </label>
)

export const QuantumResistantKeyTypeSelector: FC<{
  value: AccountKind
  onChange: (kind: AccountKind) => void
}> = ({ value, onChange }) => {
  const { t } = useTranslation()
  const name = useId()

  const options: { id: KeyTypeId; title: string; description: string }[] = [
    { id: "quantum-resistant", title: t("Standard"), description: t("One key, no setup.") },
    {
      id: "quantum-resistant-rotating",
      title: t("Rotating"),
      description: t(
        "A new key after every transaction. Before it can receive funds, another of your accounts pays a one-time registration deposit, locked for good."
      ),
    },
  ]

  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-4 text-body-secondary text-sm">{t("Key type")}</legend>
      {options.map((option) => (
        <KeyTypeOption
          key={option.id}
          name={name}
          title={option.title}
          description={option.description}
          selected={value.id === option.id}
          onSelect={() => onChange(getAccountKind(option.id))}
        />
      ))}
    </fieldset>
  )
}
