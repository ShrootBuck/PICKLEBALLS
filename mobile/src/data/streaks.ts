import { parseMoneyInput, parseUnitsInput } from "../../../lib/streak-policy";

// The API stores both units and money in hundredths. A decimal keypad may
// supply a comma even though the web form uses a period.
export function readAmount(value: string, money = false) {
  const input = value.trim().replace(/^(\d+),(\d{1,2})$/, "$1.$2");
  const amount = money ? parseMoneyInput(input) : parseUnitsInput(input);
  if (amount === undefined)
    throw new Error(
      money
        ? "Enter a dollar amount like 5 or 5.50."
        : "Enter an amount like 10 or 1.5.",
    );
  return amount;
}
