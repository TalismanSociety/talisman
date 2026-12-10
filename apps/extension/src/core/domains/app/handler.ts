import { DEBUG, TALISMAN_WEB_APP_DOMAIN, TEST } from "@common/constants"
import { log } from "@common/log"
import { assert, getErrorMessage, sleep } from "@talismn/util"
import { BehaviorSubject, map } from "rxjs"
import { genericSubscription } from "../../handlers/subscriptions"
import { ExtensionHandler } from "../../libs/Handler"
import { requestStore } from "../../libs/requests/store"
import { windowManager } from "../../libs/WindowManager"
import type { MessageTypes, RequestTypes, ResponseType } from "../../types"
import type { Port } from "../../types/base"
import { reportError } from "../analytics/errorReporting"
import { keyringStore } from "../keyring/store"
import { addException, getException, removeAllExceptions, removeException } from "./protector"
import { decryptPassword, encryptPassword, isUsablePrfOutput } from "./quickUnlockCrypto"
import { isCompleteEnrollment } from "./store.quickUnlock"
import type {
  AuthenticateResult,
  ChangePasswordStatusUpdate,
  ChangePasswordStatusUpdateType,
  LoggedinType,
  QuickUnlockAuthenticateRequest,
  QuickUnlockAuthenticateResult,
  QuickUnlockCredentialInfo,
  QuickUnlockEnrollRequest,
  RequestLogin,
  RequestOnboardCreatePassword,
  RequestRoute,
  SendFundsOpenRequest,
} from "./types"
import { ChangePasswordStatusUpdateStatus } from "./types"
import { verifyWalletPassword } from "./walletPassword"

let passwordOperations: Promise<unknown> = Promise.resolve()

const oneAtATime = <T>(operation: () => Promise<T>): Promise<T> => {
  const result = passwordOperations.then(operation)
  passwordOperations = result.catch(() => {})
  return result
}

export default class AppHandler extends ExtensionHandler {
  private async createPassword({
    pass,
    passConfirm,
  }: RequestOnboardCreatePassword): Promise<boolean> {
    if (!(DEBUG || TEST)) await sleep(1000)
    assert(pass, "Password cannot be empty")
    assert(passConfirm, "Password confirm cannot be empty")

    assert(pass === passConfirm, "Passwords do not match")
    assert(!(await this.stores.app.getIsOnboarded()), "The wallet already has a password")

    const accounts = await keyringStore.getAccounts()
    assert(!accounts.length, "Accounts already exist")

    // Before any accounts are created, we want to add talisman.xyz as an authorised site with connectAllSubstrate
    this.stores.sites.set({
      [TALISMAN_WEB_APP_DOMAIN]: {
        addresses: [],
        connectAllSubstrate: true,
        id: TALISMAN_WEB_APP_DOMAIN,
        origin: "Talisman",
        url: `https://${TALISMAN_WEB_APP_DOMAIN}`,
      },
    })

    const savedSalt = await this.stores.password.get("salt")
    const { password: hashedPw, salt } = savedSalt
      ? { password: await this.stores.password.getHashedPassword(pass), salt: savedSalt }
      : await this.stores.password.hashNewPassword(pass)
    assert(hashedPw, "Password creation failed")

    assert(
      (await keyringStore.checkPassword(hashedPw)) !== "mismatched",
      "The keyring has another password"
    )
    await this.stores.password.saveSettings({ isTrimmed: false, isHashed: true, salt })
    await keyringStore.initialisePassword(hashedPw)
    await this.stores.password.setPassword(hashedPw, "onboarding")

    return true
  }

  private async authenticate({ pass }: RequestLogin): Promise<AuthenticateResult> {
    if (!(DEBUG || TEST)) await sleep(1000)
    if (this.stores.password.isLoggedIn.value === "TRUE") return "unlocked"

    try {
      const hashedPw = await this.stores.password.transformPassword(pass)
      const verdict = await verifyWalletPassword(hashedPw)
      if (verdict.result !== "accepted") return verdict.result

      await this.stores.password.setPassword(hashedPw, {
        method: "password",
        passwordCheck: verdict.check,
      })
      this.startAutoLockTimer()

      return "unlocked"
    } catch (cause) {
      log.error("Unlock failed", { cause })
      reportError(cause)
      await this.stores.password
        .clearPassword("error")
        .catch((cleanupCause) => log.error("Unlock cleanup failed", { cause: cleanupCause }))
      return "error"
    }
  }

  private startAutoLockTimer() {
    this.stores.settings
      .get()
      .then(({ autoLockMinutes }) => this.stores.password.resetAutolockTimer(autoLockMinutes))
  }

  private authStatus(): LoggedinType {
    return this.stores.password.isLoggedIn.value
  }

  private async lock(): Promise<LoggedinType> {
    await this.stores.password.clearPassword("manual")
    return this.authStatus()
  }

  private async changePassword(
    id: string,
    port: Port,
    { currentPw, newPw, newPwConfirm }: RequestTypes["pri(app.changePassword)"]
  ) {
    const progressObservable = new BehaviorSubject<ChangePasswordStatusUpdate>({
      status: ChangePasswordStatusUpdateStatus.VALIDATING,
    })

    const updateProgress = (val: ChangePasswordStatusUpdateType, message?: string) =>
      progressObservable.next({ status: val, message })

    genericSubscription<"pri(app.changePassword.subscribe)">(id, port, progressObservable)
    try {
      // only allow users who have confirmed backing up their recovery phrase to change PW
      const mnemonics = await keyringStore.getMnemonics()
      const mnemonicsUnconfirmed = mnemonics.some((m) => !m.confirmed)
      assert(
        !mnemonicsUnconfirmed,
        "Please backup all recovery phrases before attempting to change your password."
      )

      // check given PW
      await this.stores.password.checkPassword(currentPw)

      // test if the two inputs of the new password are the same
      assert(newPw === newPwConfirm, "New password and new password confirmation must match")

      updateProgress(ChangePasswordStatusUpdateStatus.PREPARING)
      const isHashedAlready = await this.stores.password.get("isHashed")

      const { password: hashedNewPw, salt: newSalt } = isHashedAlready
        ? { password: await this.stores.password.getHashedPassword(newPw), salt: undefined }
        : await this.stores.password.hashNewPassword(newPw)

      const transformedPw = await this.stores.password.transformPassword(currentPw)

      updateProgress(ChangePasswordStatusUpdateStatus.KEYPAIRS)
      await keyringStore.changePassword(transformedPw, hashedNewPw, {
        isTrimmed: false,
        isHashed: true,
        ...(newSalt && { salt: newSalt }),
      })

      updateProgress(ChangePasswordStatusUpdateStatus.AUTH)
      await this.stores.password
        .setPassword(hashedNewPw, "password_change")
        .catch(async (cause) => {
          await this.stores.password.clearPassword("error")
          throw cause
        })

      // invalidate quick unlock enrollment since password changed
      await this.stores.quickUnlock.unenroll()

      updateProgress(ChangePasswordStatusUpdateStatus.DONE)

      return true
    } catch (error) {
      updateProgress(ChangePasswordStatusUpdateStatus.ERROR, getErrorMessage(error))
      return false
    }
  }

  private async checkPassword({ password }: RequestTypes["pri(app.checkPassword)"]) {
    await this.stores.password.checkPassword(password)
    return true
  }

  private async dashboardOpen({ route }: RequestRoute): Promise<boolean> {
    if (!(await this.stores.app.getIsOnboarded())) return this.onboardOpen()
    windowManager.openDashboard({ route })
    return true
  }

  private async openSendFunds({
    entry,
    from,
    tokenId,
    tokenIds,
    to,
  }: SendFundsOpenRequest): Promise<boolean> {
    const params = new URLSearchParams({ entry })
    if (from) params.append("from", from)
    if (tokenId) params.append("tokenId", tokenId)
    for (const id of tokenIds ?? []) params.append("tokenIds", id)
    if (to) params.append("to", to)
    await windowManager.popupOpen(`#/send?${params.toString()}`)

    return true
  }

  private onboardOpen(): boolean {
    windowManager.openOnboarding()
    return true
  }

  private popupOpen(argument?: string): boolean {
    windowManager.popupOpen(argument)
    return true
  }

  private promptLogin(): Promise<boolean> {
    return windowManager.promptLogin()
  }

  // --- quick unlock ---

  private async quickUnlockEnroll(request: QuickUnlockEnrollRequest): Promise<boolean> {
    assert(
      this.stores.password.isLoggedIn.value === "TRUE",
      "Must be logged in to enable quick unlock"
    )

    const password = await this.stores.password.getPassword()
    assert(password, "No password in session")

    // the transformed password is encrypted here and never leaves the background
    const { encryptedPassword, iv } = await encryptPassword(password, request.prfOutput)

    await this.stores.quickUnlock.enroll({
      credentialId: request.credentialId,
      prfSalt: request.prfSalt,
      encryptedPassword,
      iv,
    })
    return true
  }

  private async quickUnlockUnenroll(): Promise<boolean> {
    assert(
      this.stores.password.isLoggedIn.value === "TRUE",
      "Must be logged in to disable quick unlock"
    )

    await this.stores.quickUnlock.unenroll()
    return true
  }

  /** Only the public part of the enrollment - the ciphertext never leaves the background */
  private async quickUnlockGetCredentialInfo(): Promise<QuickUnlockCredentialInfo | null> {
    const enrollment = await this.stores.quickUnlock.get()
    if (!isCompleteEnrollment(enrollment)) return null

    const { credentialId, prfSalt } = enrollment
    return { credentialId, prfSalt }
  }

  private async quickUnlockAuthenticate({
    prfOutput,
  }: QuickUnlockAuthenticateRequest): Promise<QuickUnlockAuthenticateResult> {
    // nothing to unlock, and a mismatching prf output here must not log the user out
    if (this.stores.password.isLoggedIn.value === "TRUE") return "success"

    // no throttle here, unlike the password paths: a mismatching prf output unenrolls on the first
    // attempt, so there is no second guess to slow down

    // a prf output that doesn't even decode never came off an authenticator, so it says nothing
    // about the enrollment - fail the attempt instead of destroying it
    if (!isUsablePrfOutput(prfOutput)) return "failed"

    // read outside of the try blocks, a storage failure here must not clear a valid enrollment
    const enrollment = await this.stores.quickUnlock.get()
    // nothing usable is stored, whatever credential the caller holds is orphaned
    if (!isCompleteEnrollment(enrollment)) return "unenrolled"

    let password: string
    try {
      password = await decryptPassword(enrollment.encryptedPassword, enrollment.iv, prfOutput)
    } catch (cause) {
      // the prf output decodes, so decryption is now a pure computation over stored data and a
      // failure means the output doesn't match the enrollment and never will - drop it instead of
      // prompting for it on every login
      log.error("Quick unlock decryption failed, clearing enrollment", { cause })
      await this.stores.quickUnlock.unenroll()
      return "unenrolled"
    }

    try {
      const verdict = await verifyWalletPassword(password)
      if (verdict.result !== "accepted") {
        log.error("Quick unlock password does not open the wallet, clearing enrollment", {
          result: verdict.result,
        })
        await this.stores.quickUnlock.unenroll()
        return "unenrolled"
      }

      await this.stores.password.setPassword(password, {
        method: "quick_unlock",
        passwordCheck: verdict.check,
      })
    } catch (cause) {
      await this.stores.password.clearPassword("error")
      log.error("Quick unlock could not start the session", { cause })
      return "failed"
    }

    this.startAutoLockTimer()

    return "success"
  }

  public async handle<TMessageType extends MessageTypes>(
    id: string,
    type: TMessageType,
    request: RequestTypes[TMessageType],
    port: Port
  ): Promise<ResponseType<TMessageType>> {
    switch (type) {
      // --------------------------------------------------------------------
      // app handlers -------------------------------------------------------
      // --------------------------------------------------------------------
      case "pri(app.onboardCreatePassword)":
        return oneAtATime(() => this.createPassword(request as RequestOnboardCreatePassword))

      case "pri(app.authenticate)":
        return oneAtATime(() => this.authenticate(request as RequestLogin))

      case "pri(app.authStatus.subscribe)":
        return genericSubscription<"pri(app.authStatus.subscribe)">(
          id,
          port,
          this.stores.password.isLoggedIn
        )

      case "pri(app.lock)":
        return this.lock()

      case "pri(app.changePassword)":
      case "pri(app.changePassword.subscribe)":
        return await oneAtATime(() =>
          this.changePassword(id, port, request as RequestTypes["pri(app.changePassword)"])
        )

      case "pri(app.checkPassword)":
        return await this.checkPassword(request as RequestTypes["pri(app.checkPassword)"])

      case "pri(app.dashboardOpen)":
        return await this.dashboardOpen(request as RequestRoute)

      case "pri(app.onboardOpen)":
        return this.onboardOpen()

      case "pri(app.popupOpen)":
        return this.popupOpen(request as string | undefined)

      case "pri(app.promptLogin)":
        return this.promptLogin()

      case "pri(app.sendFunds.open)":
        return this.openSendFunds(request as RequestTypes["pri(app.sendFunds.open)"])

      case "pri(app.phishing.addException)": {
        const { url, source, remember, exception } =
          request as RequestTypes["pri(app.phishing.addException)"]
        return addException(url, source, remember, exception)
      }

      case "pri(app.phishing.getException)": {
        const { url, source } = request as RequestTypes["pri(app.phishing.getException)"]
        return getException(url, source)
      }

      case "pri(app.phishing.removeException)": {
        await removeException(request as RequestTypes["pri(app.phishing.removeException)"])
        return true
      }

      case "pri(app.phishing.removeAllExceptions)":
        await removeAllExceptions()
        return true

      case "pri(app.requests)":
        return requestStore.subscribe(id, port)

      // --------------------------------------------------------------------
      // quick unlock handlers -------------------------------------------------
      // --------------------------------------------------------------------
      case "pri(app.quickUnlock.enroll)":
        return this.quickUnlockEnroll(request as QuickUnlockEnrollRequest)

      case "pri(app.quickUnlock.unenroll)":
        return this.quickUnlockUnenroll()

      case "pri(app.quickUnlock.isEnrolled.subscribe)":
        return genericSubscription<"pri(app.quickUnlock.isEnrolled.subscribe)">(
          id,
          port,
          this.stores.quickUnlock.observable.pipe(
            map((data) => ({ enrolled: isCompleteEnrollment(data) }))
          )
        )

      case "pri(app.quickUnlock.getCredentialInfo)":
        return this.quickUnlockGetCredentialInfo()

      case "pri(app.quickUnlock.authenticate)":
        return oneAtATime(() =>
          this.quickUnlockAuthenticate(request as QuickUnlockAuthenticateRequest)
        )

      default:
        throw new Error(`Unable to handle message of type ${type}`)
    }
  }
}
