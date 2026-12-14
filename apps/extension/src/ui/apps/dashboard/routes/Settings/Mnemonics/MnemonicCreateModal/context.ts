import { generateMnemonic as mnemonicGenerate } from "@talismn/crypto"
import { provideContext } from "@ui/util/provideContext"
import { useCallback, useMemo, useState } from "react"

type BackupCreateResult = { mnemonic: string; confirmed: boolean } | null
type BackupCreateResultCallback = { resolve: (result: BackupCreateResult) => void }
type WordsCount = 12 | 24
type GenerateMnemonicOptions = { wordsCount?: WordsCount }

export enum Stages {
  Acknowledgement = "Acknowledgement",
  Create = "Create",
  Verify = "Verify",
  Complete = "Complete",
}

const useMnemonicCreateProvider = () => {
  // keep data in state here to reuse same values if user closes and reopens modal
  const [wordsCount, setWordsCount] = useState<WordsCount>(12)
  const [isWordsCountFixed, setIsWordsCountFixed] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [mnemonic12] = useState<string>(mnemonicGenerate(12))
  const [mnemonic24] = useState<string>(mnemonicGenerate(24))
  const [stage, setStage] = useState(Stages.Acknowledgement)

  const mnemonic = useMemo(() => {
    switch (wordsCount) {
      case 12:
        return mnemonic12
      case 24:
        return mnemonic24
    }
  }, [mnemonic12, mnemonic24, wordsCount])

  const [callback, setCallback] = useState<BackupCreateResultCallback>()

  const complete = useCallback(() => {
    if (!callback) return
    callback.resolve({ mnemonic, confirmed })
    setCallback(undefined)
  }, [mnemonic, callback, confirmed])

  const cancel = useCallback(() => {
    if (!callback) return
    callback.resolve(null)
    setCallback(undefined)
  }, [callback])

  const generateMnemonic = useCallback((options: GenerateMnemonicOptions = {}) => {
    if (options.wordsCount) setWordsCount(options.wordsCount)
    setIsWordsCountFixed(!!options.wordsCount)
    return new Promise<BackupCreateResult>((resolve) => {
      setCallback({ resolve })
    })
  }, [])

  return {
    mnemonic,
    isOpen: !!callback,
    cancel,
    complete,
    wordsCount,
    isWordsCountFixed,
    setWordsCount,
    generateMnemonic,
    setConfirmed,
    stage,
    setStage,
  }
}

export const [MnemonicCreateModalProvider, useMnemonicCreateModal] =
  provideContext(useMnemonicCreateProvider)
