import { defineFlow } from "../defineFlow"

export const bittensorRegistration = defineFlow("bittensor_registration", {
  subject: "registering a rotating quantum-resistant account on Bittensor",
  steps: ["form"],
  entries: ["portfolio", "receive"],
  extras: { submitted: { signer: "required" } },
  settlement: "transaction",
})
