/** Public marketing copy for endowment surfaces. */
export const ENDOWMENT_BLURB =
  "A proposed shared pool that would gift popular projects each month. It is not open yet.";

export const ENDOWMENT_HOW_STEPS = [
  {
    title: "Donate",
    body: "Not open yet. No gifts are accepted.",
  },
  {
    title: "Demand",
    body: "Watches surface the most-wanted work.",
  },
  {
    title: "Gift",
    body: "The pool contributes monthly. Listed here.",
  },
] as const;

/**
 * The endowment is not open yet, so /endowment shows no balances and no Donate
 * button. Set to true only when it opens.
 */
export const ENDOWMENT_OPEN = false;
