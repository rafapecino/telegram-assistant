// Los equipos de Apple ya traen sus emojis. En los demás se usan los 3D de Microsoft (public/emoji), porque los de Apple
// tienen derechos de autor y no se pueden incluir.
const hasAppleEmojis=/Mac|iPhone|iPad/.test(navigator.userAgent);
const imagePath=(emoji:string)=>`/emoji/${[...emoji].map(character=>character.codePointAt(0)!.toString(16)).join('-')}.webp`;

/** Emoji de adorno: el lector de pantalla se lo salta, porque el texto va al lado. */
export function Emoji({children}:{children:string}){
  return <span className="emoji" aria-hidden="true">{hasAppleEmojis?children:<img src={imagePath(children)} alt="" draggable={false}/>}</span>;
}
