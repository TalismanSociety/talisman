import { vi } from "vitest"

vi.mock("@core/util/isBackgroundPage", () => ({
  isBackgroundPage: vi.fn().mockImplementation(() => true),
}))
