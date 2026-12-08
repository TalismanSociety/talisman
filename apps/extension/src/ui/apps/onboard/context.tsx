import { settingsStore } from "@core/domains/app/store.settings"
import type { KeyringStorage } from "@talismn/keyring"
import { api } from "@ui/api"
import { flows, useFlow } from "@ui/hooks/analytics/flows"
import { useAppState, useIsOnboarded } from "@ui/state/app"
import { provideContext } from "@ui/util/provideContext"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"

export type OnboardingWizardData = {
  password?: string
  passwordConfirm?: string
  allowTracking?: boolean
}

const DEFAULT_DATA: OnboardingWizardData = {}

const useAppOnboardProvider = () => {
  // data used for account creation
  const [data, setData] = useState<OnboardingWizardData>(DEFAULT_DATA)
  const [stage, setStage] = useState<number>(0)
  const [passwordExists, setPasswordExists] = useState(false)
  const [onboarded, updateOnboarded] = useAppState("onboarded")
  const navigate = useNavigate()

  useFlow(flows.onboarding, { active: onboarded !== "TRUE", entry: "install" })

  const updateData = useCallback((fields: Partial<OnboardingWizardData>) => {
    setData((prev) => ({ ...prev, ...fields }))
  }, [])

  const readPasswordExists = useCallback(async () => {
    const { keyring } = await chrome.storage.local.get("keyring")
    setPasswordExists(!!(keyring as KeyringStorage | undefined)?.passwordCheck)
  }, [])

  const createPassword = useCallback(
    async (password: string, passwordConfirm: string) => {
      if (!password || !passwordConfirm) throw new Error("Password is not set")

      try {
        const result = await api.onboardCreatePassword(password, passwordConfirm)
        if (!result) throw new Error("Failed to set password")
        return result
      } catch (error) {
        await readPasswordExists()
        throw error
      }
    },
    [readPasswordExists]
  )

  const reset = useCallback(() => {
    setData(DEFAULT_DATA)
  }, [])

  const setOnboarded = useCallback(() => {
    flows.onboarding.completed()
    updateOnboarded("TRUE")
    navigate("/success")
  }, [navigate, updateOnboarded])

  const completeOnboarding = useCallback(
    () => (location.href = "dashboard.html#/portfolio?onboarded"),
    []
  )

  // update
  useEffect(() => {
    // toggle both error and analytics tracking based on user input
    // both these features have a subscription on the settings store, so nothing else is necessary
    // don't coerce, value is undefined until user makes a choice
    if (data.allowTracking !== undefined)
      settingsStore.set({
        useErrorTracking: data.allowTracking,
        useAnalyticsTracking: data.allowTracking,
      })
  }, [data.allowTracking])

  // handle case where user has navigated back, and a password already exists in the store
  // biome-ignore lint/correctness/useExhaustiveDependencies: legacy
  useEffect(() => {
    readPasswordExists()
  }, [stage])

  useEffect(() => {
    return () => {
      setData(DEFAULT_DATA)
    }
  }, [])

  return {
    setOnboarded,
    completeOnboarding,
    createPassword,
    passwordExists,
    reset,
    data,
    updateData,
    stage,
    setStage,
  }
}

const [AppOnboardProvider, useAppOnboardContext] = provideContext(useAppOnboardProvider)

const Provider = ({ children }: { children?: ReactNode }) => {
  const isOnboarded = useIsOnboarded()
  const [checked, setChecked] = useState(false)
  // if user is already onboarded when he opens onboarding page, redirect to dashboard page
  // only check once, the last page of the workflow will take care of the redirect
  useEffect(() => {
    if (checked) return

    if (isOnboarded) window.location.href = "dashboard.html#/portfolio"

    setChecked(true)
  }, [checked, isOnboarded])

  return <AppOnboardProvider>{children}</AppOnboardProvider>
}

export const useOnboard = useAppOnboardContext

export default Provider
