import { createElement, Fragment } from "react"
import { vi } from "vitest"

import { mockedApi } from "./api"

// prevent chaindata-provider from trying to connect to the network
vi.mock("../../../../packages/chaindata-provider/src/state/net")

vi.mock("bcryptjs", async () => {
  const actual = await vi.importActual<typeof import("bcryptjs")>("bcryptjs")
  return {
    ...actual,
    genSalt: vi.fn((rounds: number) => `salt-${rounds}`),
    hash: vi.fn((password: string, salt: string) => `${password}.${salt}`),
    compare: vi.fn(
      (password: string, hash: string) => password === hash.slice(0, hash.lastIndexOf("."))
    ),
  }
})

// the vault KDF (PBKDF2, 900k iterations) costs ~0.5s per call; decrypt reads the iterations from the vault
vi.mock("@metamask/browser-passworder", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@metamask/browser-passworder")>()
  return {
    ...actual,
    encrypt: ((password, data) =>
      actual.encrypt(password, data, undefined, undefined, {
        algorithm: "PBKDF2",
        params: { iterations: 1000 },
      })) satisfies typeof actual.encrypt,
  }
})

vi.mock("@ui/api", () => ({ api: mockedApi }))

vi.mock("react-i18next", () => ({
  // this mock makes sure any components using the translate hook can use it without a warning being shown
  useTranslation: () => {
    return {
      // biome-ignore lint/suspicious/noExplicitAny: i18n interpolation options are dynamic
      t: (str: string, options: any) =>
        str.replace(/\{\{(.*?)\}\}/g, (substring, ...args) => {
          return args?.[0] && options?.[args[0]] ? options[args[0]] : substring
        }),
      i18n: {
        changeLanguage: () => new Promise(() => {}),
      },
    }
  },
  // biome-ignore lint/suspicious/noExplicitAny: Trans props vary with the translation
  Trans: ({ children, defaults }: any) => createElement(Fragment, null, children ?? defaults),
  initReactI18next: {
    type: "3rdParty",
    init: () => {},
  },
}))

vi.mock("@core/domains/app/remote-config/fetchRemoteConfig", () => ({
  fetchRemoteConfig: vi.fn(() =>
    Promise.resolve({
      featureFlags: {
        BUY_CRYPTO: true, // nav buttons + button in fund wallet component
        LINK_STAKING: true,
      },
    })
  ),
}))
