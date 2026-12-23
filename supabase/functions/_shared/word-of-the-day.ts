// La palabra del día: una palabra curiosa, rara o divertida para aprender. Sale de una lista propia, sin modelo ni
// servicios externos, para que nadie invente definiciones. Los significados y los ejemplos están escritos con palabras
// nuestras (no copiados de ningún diccionario) y cada palabra existe en el español.

export const WORD_INTENT_FORMAT =
  'La palabra del día, una palabra curiosa para aprender ("¿cuál es la palabra del día?"): {"intent": "word_of_day"}.';

export type WordRequest = { kind: "word_of_day" };

export interface WordOfTheDay {
  word: string;
  meaning: string;
  example: string;
}

export const WORDS: readonly WordOfTheDay[] = [
  {
    word: "sobremesa",
    meaning: "Rato de charla tranquila que se alarga en la mesa cuando ya se ha terminado de comer.",
    example: "La comida duró una hora y la sobremesa, tres.",
  },
  {
    word: "querencia",
    meaning: "El lugar donde uno se siente a gusto y vuelve siempre; también, la tendencia a volver a él.",
    example: "El gato tiene querencia por el sillón de la ventana.",
  },
  {
    word: "zascandil",
    meaning: "Persona inquieta que anda de aquí para allá, metiéndose en todo sin hacer nada de provecho.",
    example: "No seas zascandil y siéntate a ayudar.",
  },
  {
    word: "cantamañanas",
    meaning: "Persona informal y poco de fiar, que promete cosas y dice tonterías sin fundamento.",
    example: "No le prestes dinero, que es un cantamañanas.",
  },
  {
    word: "pelmazo",
    meaning: "Persona pesada y lenta que cansa a los demás; también, cosa que resulta aburrida.",
    example: "La conferencia fue un pelmazo de dos horas.",
  },
  {
    word: "papanatas",
    meaning: "Persona simple y crédula que se queda boquiabierta ante cualquier cosa.",
    example: "Se quedó mirando el truco como un papanatas.",
  },
  {
    word: "tiquismiquis",
    meaning: "Reparo o escrúpulo sin importancia; también se dice de quien los pone a todo.",
    example: "Con tantos tiquismiquis, elegir restaurante nos llevó una hora.",
  },
  {
    word: "jolgorio",
    meaning: "Diversión alegre y ruidosa entre varias personas.",
    example: "Se oía el jolgorio de la fiesta desde la calle.",
  },
  {
    word: "guirigay",
    meaning: "Griterío y confusión de gente que habla a la vez; también, lenguaje difícil de entender.",
    example: "Con tanto guirigay no se oía ni el timbre.",
  },
  {
    word: "trapisonda",
    meaning: "Enredo o jaleo; también, riña con ruido y desorden.",
    example: "Se metió en una trapisonda por no leer el contrato.",
  },
  {
    word: "zarandajas",
    meaning: "Cosas de poco valor o sin importancia.",
    example: "Déjate de zarandajas y ve a lo importante.",
  },
  {
    word: "chisgarabís",
    meaning: "Persona de poco juicio y metomentodo, a la que no se toma en serio.",
    example: "Un chisgarabís cualquiera nos dio su opinión sin que se la pidiéramos.",
  },
  {
    word: "cuchipanda",
    meaning: "Comida o juerga entre amigos, con mucha alegría y poca ceremonia.",
    example: "El sábado montamos una cuchipanda en la terraza.",
  },
  {
    word: "soponcio",
    meaning: "Desmayo o disgusto repentino; se usa casi siempre en broma.",
    example: "Casi le da un soponcio al ver la factura.",
  },
  {
    word: "pachanga",
    meaning: "Fiesta alegre y desenfadada; también, partido o juego informal entre amigos.",
    example: "Jugamos una pachanga de fútbol en el parque.",
  },
  {
    word: "bochinche",
    meaning: "Alboroto o jaleo, a menudo con gente protestando.",
    example: "Se armó un bochinche en la cola de la panadería.",
  },
  {
    word: "gazuza",
    meaning: "Hambre muy grande, hablando de forma coloquial.",
    example: "Llegué a casa con una gazuza que me comería el frigorífico.",
  },
  {
    word: "zangolotino",
    meaning: "Joven que se comporta como si fuera un niño.",
    example: "Con treinta años, sigue de zangolotino.",
  },
  {
    word: "cenutrio",
    meaning: "Persona torpe y de pocas luces, dicho con ánimo de broma o de reproche suave.",
    example: "¡Cenutrio, que has cerrado con las llaves dentro!",
  },
  {
    word: "arrebol",
    meaning: "Color rojizo que toman las nubes cuando las ilumina el sol al amanecer o al atardecer.",
    example: "El cielo se llenó de arrebol justo antes de irse el sol.",
  },
  {
    word: "diletante",
    meaning: "Persona aficionada a un arte o una ciencia, que la practica por gusto y sin tomárselo en serio.",
    example: "Pinta como diletante: solo los domingos.",
  },
  {
    word: "carpetovetónico",
    meaning: "Muy apegado a lo tradicional español, hasta el punto de parecer anticuado o tosco.",
    example: "Tenía unas ideas carpetovetónicas sobre cómo debe ser una tortilla.",
  },
  {
    word: "cascarrabias",
    meaning: "Persona que se enfada y protesta por todo.",
    example: "El vecino es un cascarrabias: se queja hasta del sol.",
  },
  {
    word: "dislate",
    meaning: "Disparate: algo dicho o hecho sin sentido.",
    example: "Decir que la Tierra es plana es un dislate.",
  },
  {
    word: "alharaca",
    meaning: "Muestra exagerada de enfado, queja o admiración por algo que no lo merece.",
    example: "Hizo una alharaca por un simple rasguño.",
  },
  {
    word: "jarana",
    meaning: "Juerga o diversión animada, con bulla.",
    example: "Se fueron de jarana y volvieron al amanecer.",
  },
  {
    word: "parabién",
    meaning: "Felicitación que se da a alguien por algo bueno que le ha pasado.",
    example: "Le di el parabién por su ascenso.",
  },
  {
    word: "vericueto",
    meaning: "Camino estrecho y difícil; también, parte enrevesada de un asunto.",
    example: "Se perdió en los vericuetos de la burocracia.",
  },
  {
    word: "bisoño",
    meaning: "Persona nueva y sin experiencia en una actividad.",
    example: "Era el más bisoño del equipo, pero aprendía deprisa.",
  },
  {
    word: "zambomba",
    meaning: "Instrumento popular de Navidad: un cilindro tapado con una piel que suena al frotar una varilla.",
    example: "Los villancicos con zambomba animan cualquier cena.",
  },
  {
    word: "soliviantar",
    meaning: "Inquietar o irritar a alguien, o animar a otros a rebelarse.",
    example: "Sus declaraciones soliviantaron a toda la plantilla.",
  },
  {
    word: "ñoño",
    meaning: "Se dice de quien es excesivamente remilgado, apocado o sensiblero; también, de lo soso.",
    example: "La película era tan ñoña que no pude terminarla.",
  },
  {
    word: "sempiterno",
    meaning: "Que dura para siempre, o que parece no acabarse nunca.",
    example: "Llevaba su sempiterna bufanda roja.",
  },
  {
    word: "cuita",
    meaning: "Pena o preocupación que se cuenta a alguien.",
    example: "Me contó sus cuitas mientras tomábamos un café.",
  },
  {
    word: "bagatela",
    meaning: "Cosa de poco valor o importancia.",
    example: "Pagó una bagatela por el sillón.",
  },
  {
    word: "pasmarote",
    meaning: "Persona que se queda quieta y embobada, sin reaccionar.",
    example: "No te quedes ahí de pasmarote y echa una mano.",
  },
  {
    word: "tarabilla",
    meaning: "Persona que habla mucho, deprisa y sin parar.",
    example: "Es una tarabilla: no te deja meter baza.",
  },
  {
    word: "galimatías",
    meaning: "Lenguaje o texto tan enrevesado que no se entiende.",
    example: "El manual era un galimatías.",
  },
  {
    word: "chiribitas",
    meaning:
      "Chispas o puntitos de luz que se ven ante los ojos tras un golpe o un mareo; «echar chiribitas» es estar muy enfadado.",
    example: "Se levantó tan rápido que vio chiribitas.",
  },
  {
    word: "gazapo",
    meaning: "Error que se escapa al escribir o al hablar; también, la cría del conejo.",
    example: "El periódico corrigió el gazapo al día siguiente.",
  },
  {
    word: "patidifuso",
    meaning: "Tan asombrado que se queda sin saber qué decir.",
    example: "Se quedó patidifuso al ver quién llamaba a la puerta.",
  },
  {
    word: "ojiplático",
    meaning: "Con los ojos muy abiertos por la sorpresa.",
    example: "Me miró ojiplático cuando le dije el precio.",
  },
  {
    word: "pizpireta",
    meaning: "Viva, alegre y con mucho desparpajo; se dice sobre todo de una mujer.",
    example: "Una niña pizpireta contestaba a todo.",
  },
  {
    word: "badulaque",
    meaning: "Persona de poco juicio y de la que no se puede uno fiar.",
    example: "No le hagas caso a ese badulaque.",
  },
  {
    word: "mohín",
    meaning: "Gesto de la cara que expresa disgusto, enfado o burla, muchas veces fingido.",
    example: "Hizo un mohín y se cruzó de brazos.",
  },
  {
    word: "tentempié",
    meaning: "Algo ligero que se come entre horas para aguantar hasta la comida siguiente.",
    example: "Un tentempié a las once y llego fresco a comer.",
  },
  {
    word: "vorágine",
    meaning: "Mezcla agitada de gente, sucesos o sentimientos que arrastra a quien está dentro.",
    example: "Entre el trabajo y la mudanza, vivió una vorágine de semanas.",
  },
  {
    word: "remilgo",
    meaning: "Delicadeza exagerada y afectada al comer, vestir o comportarse.",
    example: "Comió sin remilgos, hasta rebañar el plato.",
  },
  {
    word: "mequetrefe",
    meaning: "Persona entrometida, de poco juicio y que no merece ser tenida en cuenta.",
    example: "Ese mequetrefe se cree que lo sabe todo.",
  },
  {
    word: "pitorreo",
    meaning: "Burla o broma con la que se ríen de alguien o de algo.",
    example: "Se lo tomó a pitorreo y no hizo caso.",
  },
  {
    word: "peripecia",
    meaning: "Situación inesperada que cambia el rumbo de una historia o de un viaje.",
    example: "El viaje estuvo lleno de peripecias.",
  },
  {
    word: "rocambolesco",
    meaning: "Tan exagerado, increíble y lleno de enredos que parece sacado de una novela.",
    example: "Nos contó una historia rocambolesca sobre una maleta perdida.",
  },
  {
    word: "murciélago",
    meaning: "Mamífero volador nocturno. Curiosidad: su nombre lleva las cinco vocales, una sola vez cada una.",
    example: "Al anochecer salen los murciélagos a cazar insectos.",
  },
  {
    word: "esternocleidomastoideo",
    meaning: "Músculo del cuello que permite girar y levantar la cabeza; una de las palabras largas más conocidas.",
    example: "Tanto rato mirando el móvil me ha cargado el esternocleidomastoideo.",
  },
  {
    word: "abalorio",
    meaning: "Cuenta pequeña de vidrio con la que se hacen collares; por extensión, adorno de poco valor.",
    example: "Hizo una pulsera con abalorios de colores.",
  },
  {
    word: "acicalarse",
    meaning: "Arreglarse y componerse con esmero antes de salir.",
    example: "Se acicaló un buen rato antes de la cena.",
  },
  {
    word: "trasnochador",
    meaning: "Persona a la que le gusta acostarse tarde, o que lo hace con frecuencia.",
    example: "Soy muy trasnochador: mis mejores ideas llegan a las dos de la mañana.",
  },
  {
    word: "ajetreo",
    meaning: "Mucha actividad y movimiento, con prisas y poco descanso.",
    example: "Menudo ajetreo hay en la oficina antes de las vacaciones.",
  },
  {
    word: "zumbón",
    meaning: "Persona que gasta bromas y se burla con guasa de los demás.",
    example: "Es muy zumbón, pero nunca con mala intención.",
  },
  {
    word: "gaznápiro",
    meaning: "Persona simple y torpe, que se deja engañar fácilmente.",
    example: "Fui un gaznápiro al creérmelo.",
  },
  {
    word: "tremebundo",
    meaning: "Que da miedo o impresiona por lo terrible o lo enorme que es.",
    example: "Se oyó un trueno tremebundo.",
  },
  {
    word: "abracadabra",
    meaning: "Palabra que se dice al hacer un truco de magia, como si fuera el conjuro que lo consigue.",
    example: "Dijo «abracadabra» y sacó una moneda de mi oreja.",
  },
  {
    word: "verbigracia",
    meaning: "Por ejemplo; se usa para introducir una muestra de lo que se acaba de decir.",
    example: "Hay frutas rojas, verbigracia, la fresa y la cereza.",
  },
  {
    word: "bucólico",
    meaning: "Relativo a la vida tranquila y agradable del campo; se dice de un paisaje o un plan muy apacible.",
    example: "Pasamos una tarde bucólica junto al río.",
  },
];

/** Un día distinto cada vez y todos los días iguales para el panel y para Telegram: no hay azar ni repeticiones seguidas. */
export function wordForDate(date: string): WordOfTheDay {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) throw new Error(`Fecha no válida para la palabra del día: ${date}`);
  const dayNumber = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
  return WORDS[dayNumber % WORDS.length];
}

export function formatWordOfTheDay(entry: WordOfTheDay): string {
  return `La palabra de hoy es «${entry.word}».\n${entry.meaning}\nEjemplo: ${entry.example}`;
}

export function parseWordRequest(): WordRequest {
  return { kind: "word_of_day" };
}
