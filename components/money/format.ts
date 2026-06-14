// Money formatting helpers shared across the Money module.

/** Cents → "$1,250" (no decimals when whole) / "$1,250.50". */
export function formatMoney(cents: number, currency = "USD"): string {
  const amount = cents / 100;
  const whole = Number.isInteger(amount);
  try {
    return amount.toLocaleString("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    });
  } catch {
    // Unknown currency code → fall back to a prefixed plain number.
    return `${currency} ${amount.toLocaleString("en-US", {
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  }
}

/** Compact cents for hero count-up labels (uses dollars as the unit). */
export function dollars(cents: number): number {
  return cents / 100;
}

/** Currency symbol/prefix for the StatBubble hero (which renders the number itself). */
export function currencyPrefix(currency = "USD"): string {
  try {
    const parts = (0).toLocaleString("en-US", { style: "currency", currency }).replace(/[\d.,\s]/g, "");
    return parts || "$";
  } catch {
    return `${currency} `;
  }
}

/** Age in whole days from an ISO date to now (negative → future). */
export function ageDays(iso: string | null): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - Date.parse(iso)) / (24 * 3600 * 1000));
}
