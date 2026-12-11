import type { Trees } from "@core/domains/accounts/helpers.catalog"
import type { Account } from "@core/domains/keyring/exports"
import {
  isAccountBittensorPq,
  isAccountNotContact,
  isAccountOfType,
  isAccountOwned,
  isAccountPortfolio,
} from "@core/domains/keyring/exports"
import { bind } from "@react-rxjs/core"
import { normalizeAddress } from "@talismn/crypto"
import { api } from "@ui/api"
import { distinctUntilChanged, map, Observable, shareReplay } from "rxjs"

import { debugObservable } from "./util/debugObservable"

export const accounts$ = new Observable<Account[]>((subscriber) => {
  const unsubscribe = api.accountsSubscribe((accounts) => {
    subscriber.next(accounts)
  })
  return () => unsubscribe()
}).pipe(debugObservable("accounts$"), shareReplay(1))

export const accountsCatalog$ = new Observable<Trees>((subscriber) => {
  const unsubscribe = api.accountsCatalogSubscribe((trees) => {
    subscriber.next(trees)
  })
  return () => unsubscribe()
}).pipe(debugObservable("accountsCatalog$"), shareReplay(1))

export const [useAccountsCatalog] = bind(accountsCatalog$)

export const accountsMap$ = accounts$.pipe(
  map((accounts) =>
    Object.fromEntries(accounts.map((account) => [normalizeAddress(account.address), account]))
  ),
  shareReplay({ bufferSize: 1, refCount: true })
)

export const [useAccountsMap] = bind(accountsMap$)

const [useAccountByAddress, _getAccountByAddress$] = bind((address: string | null | undefined) =>
  accountsMap$.pipe(
    map((accountsMap) => {
      if (!address) return null
      const normalizedAddress = normalizeAddress(address)
      return accountsMap[normalizedAddress] ?? null
    })
  )
)

const bittensorPqAddresses$ = accounts$.pipe(
  map(
    (accounts) =>
      new Set(accounts.filter(isAccountBittensorPq).map((acc) => normalizeAddress(acc.address)))
  ),
  shareReplay({ bufferSize: 1, refCount: true })
)

const hasAddress = (addresses: Set<string>, address: string) => {
  try {
    return addresses.has(normalizeAddress(address))
  } catch {
    return false
  }
}

export const [useIsBittensorPqAccount] = bind((address: string) =>
  bittensorPqAddresses$.pipe(
    map((addresses) => hasAddress(addresses, address)),
    distinctUntilChanged()
  )
)

export type AccountCategory =
  | "all"
  | "watched"
  | "owned"
  | "portfolio"
  | "signet"
  | "all-except-contacts"

export const [useAccounts, getAccountsByCategory$] = bind(
  (category: AccountCategory = "all-except-contacts") =>
    accounts$.pipe(
      map((accounts) => {
        switch (category) {
          case "portfolio":
            return accounts.filter(isAccountPortfolio)
          case "watched":
            return accounts.filter((acc) => isAccountOfType(acc, "watch-only"))
          case "owned":
            return accounts.filter(isAccountOwned)
          case "signet":
            return accounts.filter((acc) => isAccountOfType(acc, "signet"))
          case "all-except-contacts":
            return accounts.filter(isAccountNotContact)
          case "all":
            return accounts
        }
      })
    )
)

export { useAccountByAddress }
