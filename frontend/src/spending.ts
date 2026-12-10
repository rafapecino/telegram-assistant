// Qué gastos son tabaco y cuáles latas de energética. Lo usan el panel y el asistente, para que los dos cuenten lo mismo.

/** El banco no dice «estanco»: los estancos aparecen como «EXPENDEDURIA 16», «ESTANCO…» o «TABACOS…». */
export const isTobaccoShop = (description: string) => /expendedur|estanc|tabac/i.test(description);

// Una lata cuesta 1,20 € en las alimentaciones: un pago de 1,20 € o 2,40 € (que no sea un Bizum) son una o dos latas.
export const ENERGY_DRINK_PRICE = 1.2;

/** Un gasto tal como llega de la base de datos: el importe puede venir como texto. */
export interface Movement {
  description?: unknown;
  amount?: unknown;
}

/** Latas de un gasto. Las apuntadas a mano llevan «ENERGÉTICA xN» y cuentan N, cueste lo que cueste. */
export function energyDrinkCans(movement: Movement): number {
  const description = String(movement.description ?? ''), amount = Number(movement.amount);
  if (/^ENERG[ÉE]TICA/i.test(description)) {
    const quantity = description.match(/\bx(\d+)\b/i);
    return quantity ? Number(quantity[1]) : Math.round(amount / ENERGY_DRINK_PRICE);
  }
  const cans = Math.round(amount / ENERGY_DRINK_PRICE);
  return !/^BIZUM/i.test(description) && [1, 2].includes(cans) && Math.abs(cans * ENERGY_DRINK_PRICE - amount) < 0.001 ? cans : 0;
}
