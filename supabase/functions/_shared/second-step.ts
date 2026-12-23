// Verificación en dos pasos (TOTP de Supabase Auth). El panel solo la exige a quien ya tiene un factor verificado,
// así que activarla es una decisión del usuario y no deja a nadie fuera antes de tiempo.

type FactorLike = { status?: string; factor_type?: string };

/** Nivel de garantía (`aal1` con la contraseña, `aal2` tras el código) que lleva escrito el token de acceso. */
export function assuranceLevelOf(accessToken: string): string | null {
  try {
    const payload = accessToken.split(".")[1];
    const decoded = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return typeof decoded.aal === "string" ? decoded.aal : null;
  } catch {
    // Un token ilegible no puede demostrar que se pasó el segundo paso.
    return null;
  }
}

/** La firma del token ya la ha validado `auth.getUser`; aquí solo se mira si falta el código. */
export function isSecondStepMissing(user: { factors?: FactorLike[] | null }, accessToken: string): boolean {
  const hasVerifiedFactor = (user.factors ?? []).some((factor) =>
    factor.factor_type === "totp" && factor.status === "verified"
  );
  return hasVerifiedFactor && assuranceLevelOf(accessToken) !== "aal2";
}
