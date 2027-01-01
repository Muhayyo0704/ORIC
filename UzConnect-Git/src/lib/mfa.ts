import { supabase } from "@/integrations/supabase/client";

/** True when the account has two-step protection on and this session has not passed it yet. */
export async function needsSecondStep(): Promise<boolean> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return false;
  return data.nextLevel === "aal2" && data.currentLevel !== "aal2";
}

export async function verifySecondStep(code: string): Promise<void> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw new Error(error.message);
  const factor = data.totp[0];
  if (!factor) throw new Error("no-factor");
  const result = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (result.error) throw new Error(result.error.message);
}
