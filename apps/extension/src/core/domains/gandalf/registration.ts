import { log } from "@common/log"
import { Subject } from "rxjs"

import { type ProofOfWorkSolve, registerInstall } from "./client"
import { gandalfStore } from "./store"

export type GandalfCredentials = { installId: string; privateKeyHex: string }

export type Registration = { proofOfWork: ProofOfWorkSolve; replacesLostInstall: boolean }

export const registrations$ = new Subject<Registration>()

export async function ensureRegistered(): Promise<GandalfCredentials> {
  const { installId, privateKeyHex } = await gandalfStore.get()

  if (installId && privateKeyHex) return { installId, privateKeyHex }

  log.debug("Gandalf: no install credentials found, registering…")
  return register(null)
}

export async function replaceLostRegistration(lostInstallId: string): Promise<GandalfCredentials> {
  log.warn("Gandalf: the server no longer knows this install, registering again…")
  return register(lostInstallId)
}

async function register(lostInstallId: string | null): Promise<GandalfCredentials> {
  const { installId, privateKeyHex, proofOfWork } = await registerInstall()
  registrations$.next({ proofOfWork, replacesLostInstall: lostInstallId !== null })

  // credentials may have appeared while the proof-of-work was solving (e.g. e2e fixtures
  // seeding pre-registered ones) - keep them, ours were never used to sign anything
  const existing = await gandalfStore.get()
  if (existing.installId && existing.privateKeyHex && existing.installId !== lostInstallId)
    return { installId: existing.installId, privateKeyHex: existing.privateKeyHex }

  await gandalfStore.set({ installId, privateKeyHex })

  log.debug("Gandalf: registered with installId", installId)
  return { installId, privateKeyHex }
}
