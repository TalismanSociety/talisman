import { StorageProvider } from "../../libs/Store"

/** A site the user chose to open despite a phishing warning: a whole host, or one URL on it. */
export type PhishingException = { host: string } | { url: string }

export type PhishingExceptions = { hosts: string[]; urls: string[] }

export const EMPTY_PHISHING_EXCEPTIONS: PhishingExceptions = { hosts: [], urls: [] }

/** Keeps the well-formed entries of a stored value, so a hand-edited backup cannot break phishing checks. */
export const toPhishingExceptions = (stored: unknown): PhishingExceptions => {
  const { hosts, urls } = (stored ?? {}) as Partial<Record<keyof PhishingExceptions, unknown>>
  return {
    hosts: Array.isArray(hosts)
      ? hosts.filter((host): host is string => typeof host === "string" && host !== "")
      : [],
    urls: Array.isArray(urls)
      ? urls.filter((url): url is string => typeof url === "string" && URL.canParse(url))
      : [],
  }
}

class PhishingExceptionsStore extends StorageProvider<PhishingExceptions> {
  protected override parse(stored: unknown): PhishingExceptions {
    return toPhishingExceptions(stored)
  }
}

export const phishingExceptionsStore = new PhishingExceptionsStore(
  "phishingExceptions",
  EMPTY_PHISHING_EXCEPTIONS
)

export const withException = (
  { hosts, urls }: PhishingExceptions,
  exception: PhishingException
): PhishingExceptions =>
  "host" in exception
    ? { hosts: hosts.includes(exception.host) ? hosts : [...hosts, exception.host], urls }
    : { hosts, urls: urls.includes(exception.url) ? urls : [...urls, exception.url] }

export const withoutException = (
  { hosts, urls }: PhishingExceptions,
  exception: PhishingException
): PhishingExceptions =>
  "host" in exception
    ? { hosts: hosts.filter((host) => host !== exception.host), urls }
    : { hosts, urls: urls.filter((url) => url !== exception.url) }

export const withoutAllOf = (
  { hosts, urls }: PhishingExceptions,
  removed: PhishingExceptions
): PhishingExceptions => ({
  hosts: hosts.filter((host) => !removed.hosts.includes(host)),
  urls: urls.filter((url) => !removed.urls.includes(url)),
})

export const isSameException = (a: PhishingException, b: PhishingException): boolean =>
  "host" in a ? "host" in b && a.host === b.host : "url" in b && a.url === b.url
