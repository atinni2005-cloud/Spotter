import type { Ctx } from "./supabase.ts";
import { json } from "./cors.ts";

/**
 * Counts one AI request for the signed-in user against their daily limit
 * (see the ai_daily_limit migration). Returns a 429 response when they're over
 * it, or null to carry on.
 *
 * If the database function is missing (the migration hasn't been run yet),
 * the request is allowed and the error is logged, so the app keeps working.
 */
export async function checkDailyLimit(ctx: Ctx): Promise<Response | null> {
  const { data, error } = await ctx.supabase.rpc("use_ai_request");
  if (error) {
    console.error("use_ai_request failed; allowing the request", error);
    return null;
  }
  if (data === false) {
    return json(
      { error: "You've reached today's limit for the AI coach. It resets tomorrow." },
      429,
    );
  }
  return null;
}
