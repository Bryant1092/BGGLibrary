// Spending cap (2026-12-16; owner: never pay more than $1 by the end of a BGG con).
//
// A Google Cloud budget alert only sends an email; it doesn't stop anything. This turns billing
// off when the month's cost reaches CAP_USD: the project drops back to the free Spark plan
// (where it already sits between cons). Nothing is deleted: sign-in, lists and all data keep
// working within Spark's free limits; the server jobs stop until billing is turned on again.
// Google's cost data runs a few hours behind, so the cap is $0.50 to stay under $1.
//
// How it's wired (README → "Spending cap", set up once in the Google Cloud console):
// budget on the billing account -> its notifications go to the Pub/Sub topic "billing-cap" ->
// capBilling (index.js) -> Cloud Billing API removes the project's billing account. The job's
// service account needs the "Project Billing Manager" role on the project.
//
// Pure parts here, tested with `node --test functions/test`.

const CAP_USD = 0.5;
const TOPIC = 'billing-cap';

/**
 * Whether a budget notification (the Pub/Sub message's JSON) has reached the cap.
 * Budget messages carry costAmount: the cost so far in the budget's period (the month).
 */
function capReached(message, cap = CAP_USD) {
  const cost = Number(message?.costAmount);
  return Number.isFinite(cost) && cost >= cap;
}

/**
 * Turns billing off for the project, if it's on. `request` is an authorized HTTP client's
 * request function (google-auth-library). dryRun: only reports what it would do.
 * Returns 'already-off' | 'dry-run' | 'turned-off'.
 */
async function turnBillingOff({ projectId, request, dryRun = false }) {
  const url = `https://cloudbilling.googleapis.com/v1/projects/${projectId}/billingInfo`;
  const info = await request({ url });
  if (!info?.data?.billingEnabled) return 'already-off';
  if (dryRun) return 'dry-run';
  await request({ url, method: 'PUT', data: { billingAccountName: '' } });
  return 'turned-off';
}

module.exports = { CAP_USD, TOPIC, capReached, turnBillingOff };
