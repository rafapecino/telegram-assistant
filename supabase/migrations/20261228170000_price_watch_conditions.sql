-- La vigilancia de precios guarda por separado la mejor oferta nueva y la mejor de segunda mano, cada una con su
-- enlace directo a la tienda. best_* sigue siendo la más barata de las dos y es la que decide los avisos.
alter table public.price_watches
  add column new_price numeric(10, 2),
  add column new_source text,
  add column new_title text,
  add column new_link text,
  add column used_price numeric(10, 2),
  add column used_source text,
  add column used_title text,
  add column used_link text;
