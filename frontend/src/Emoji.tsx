/** Emoji de adorno: lo dibuja el sistema (en iPhone y Mac, el de Apple) y el lector de pantalla se lo salta, porque el texto va al lado. */
export function Emoji({children}:{children:string}){return <span className="emoji" aria-hidden="true">{children}</span>}
