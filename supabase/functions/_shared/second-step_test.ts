import { assertEquals } from "jsr:@std/assert@1.0.19";
import { assuranceLevelOf, isSecondStepMissing } from "./second-step.ts";

// Token de prueba: solo importa el cuerpo, la firma no se comprueba aquí.
const tokenWith = (claims: Record<string, unknown>) =>
  `cabecera.${btoa(JSON.stringify(claims)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.firma`;
const verifiedFactor = { factor_type: "totp", status: "verified" };

Deno.test("lee el nivel de garantía del token", () => {
  assertEquals(assuranceLevelOf(tokenWith({ aal: "aal2" })), "aal2");
  assertEquals(assuranceLevelOf(tokenWith({ sub: "x" })), null);
  assertEquals(assuranceLevelOf("no-es-un-token"), null);
});

Deno.test("sin factor verificado no se exige nada", () => {
  assertEquals(isSecondStepMissing({ factors: [] }, tokenWith({ aal: "aal1" })), false);
  assertEquals(isSecondStepMissing({}, tokenWith({ aal: "aal1" })), false);
  // Un alta a medias (sin código confirmado) no bloquea el acceso.
  assertEquals(
    isSecondStepMissing({ factors: [{ factor_type: "totp", status: "unverified" }] }, tokenWith({ aal: "aal1" })),
    false,
  );
});

Deno.test("con factor verificado falta el segundo paso salvo en aal2", () => {
  assertEquals(isSecondStepMissing({ factors: [verifiedFactor] }, tokenWith({ aal: "aal1" })), true);
  assertEquals(isSecondStepMissing({ factors: [verifiedFactor] }, tokenWith({ aal: "aal2" })), false);
});

Deno.test("con factor verificado, un token ilegible cuenta como sin segundo paso", () => {
  assertEquals(isSecondStepMissing({ factors: [verifiedFactor] }, "basura"), true);
});
