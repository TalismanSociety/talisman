import { describe, expect, it } from "vitest"

import { shouldOfferRegistration } from "./useBittensorRegistration"

describe("shouldOfferRegistration", () => {
  it.each([
    [["unregistered", "unregistered"], true],
    [["unregistered", "unknown"], true],
    [["registered", "unregistered"], false],
    [["unknown", "unknown"], false],
    [["not-needed", "not-needed"], false],
    [[], false],
  ] as const)("%j → %s", (registrations, expected) => {
    expect(shouldOfferRegistration([...registrations])).toBe(expected)
  })
})
