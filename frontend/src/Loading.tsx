/** Hueco con la forma de lo que va a llegar: al cargar, la tarjeta no pega un salto. El texto es para lectores de pantalla. */
export function Loading({text}:{text:string}){
  return <div className="loading" role="status"><span className="sr-only">{text}</span><i/><i/><i/></div>;
}
